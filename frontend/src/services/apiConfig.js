export const CUSTOM_API_URL_KEY = 'custom_api_url';
export const FALLBACK_API_URL = 'http://localhost:5000/api';

const DEFAULT_HEALTH_TIMEOUT_MS = 3000;

const readBuildEnvApiUrl = () => {
  try {
    return typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_API_URL
      : undefined;
  } catch {
    return undefined;
  }
};

export const getSafeStorage = (storageOverride) => {
  if (storageOverride !== undefined) {
    return storageOverride;
  }
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
};

/**
 * Validates and normalizes an API base URL so all services append routes under `/api`
 * without trailing slashes or duplicate `/api` segments.
 */
export const validateAndNormalizeApiUrl = (rawUrl) => {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { valid: false, error: 'Please enter a backend API URL.' };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return {
      valid: false,
      error: 'Please enter a valid URL (for example, http://localhost:5000/api).',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: 'Only HTTP and HTTPS protocols are supported.',
    };
  }

  if (!parsed.hostname) {
    return { valid: false, error: 'API URL must include a valid host.' };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      error: 'API URL must not include embedded credentials.',
    };
  }

  if (parsed.search || parsed.hash) {
    return {
      valid: false,
      error: 'API base URL must not include query parameters or fragments.',
    };
  }

  const trimmedPath = parsed.pathname.replace(/\/+$/, '');
  const normalizedPath = /\/api$/i.test(trimmedPath)
    ? trimmedPath.replace(/(?:\/api)+$/i, '/api')
    : `${trimmedPath}/api`;

  return {
    valid: true,
    url: `${parsed.origin}${normalizedPath}`,
  };
};

export const getDefaultApiUrl = (envApiUrl = readBuildEnvApiUrl()) => {
  const validated = validateAndNormalizeApiUrl(envApiUrl);
  return validated.valid ? validated.url : FALLBACK_API_URL;
};

/**
 * Reads and validates `custom_api_url` from storage, purging corrupted entries automatically.
 */
export const getStoredCustomApiUrl = (storageOverride) => {
  const storage = getSafeStorage(storageOverride);
  if (!storage) {
    return null;
  }

  let raw = null;
  try {
    raw = storage.getItem(CUSTOM_API_URL_KEY);
  } catch {
    return null;
  }

  if (!raw || !raw.trim()) {
    return null;
  }

  const validated = validateAndNormalizeApiUrl(raw);
  if (!validated.valid) {
    try {
      storage.removeItem(CUSTOM_API_URL_KEY);
    } catch {
      // Ignore storage cleanup errors
    }
    return null;
  }

  return validated.url;
};

/**
 * Resolves effective API base URL in priority order:
 * 1. Valid custom URL in localStorage
 * 2. Build-time VITE_API_URL
 * 3. Localhost fallback
 */
export const getEffectiveApiUrl = ({ storage, envApiUrl } = {}) => {
  const defaultUrl = getDefaultApiUrl(envApiUrl);
  const customUrl = getStoredCustomApiUrl(storage);

  if (customUrl) {
    return { url: customUrl, isCustom: true, defaultUrl };
  }

  return { url: defaultUrl, isCustom: false, defaultUrl };
};

export const persistCustomApiUrl = (rawUrl, { storage } = {}) => {
  const validated = validateAndNormalizeApiUrl(rawUrl);
  if (!validated.valid) {
    return validated;
  }

  const targetStorage = getSafeStorage(storage);
  if (targetStorage) {
    try {
      targetStorage.setItem(CUSTOM_API_URL_KEY, validated.url);
    } catch {
      return {
        valid: false,
        error: 'Unable to save custom API URL to browser storage.',
      };
    }
  }

  return validated;
};

export const clearCustomApiUrl = ({ storage, envApiUrl } = {}) => {
  const targetStorage = getSafeStorage(storage);
  if (targetStorage) {
    try {
      targetStorage.removeItem(CUSTOM_API_URL_KEY);
    } catch {
      // Ignore storage cleanup errors
    }
  }
  return getDefaultApiUrl(envApiUrl);
};

const normalizeDependencyStatus = (raw, allowedValues) => {
  if (typeof raw !== 'string') {
    return 'unknown';
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'offline') {
    return 'disconnected';
  }
  return allowedValues.has(normalized) ? normalized : 'unknown';
};

/**
 * Validates and interprets `/api/health` responses without assuming HTTP 200 means all dependencies are healthy.
 */
export const interpretHealthResponse = (payload) => {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      valid: false,
      error: 'Health endpoint returned an invalid or non-JSON response.',
    };
  }

  const hasExpectedContract =
    payload.success === true &&
    (payload.status === 'ok' || payload.data?.status === 'online');

  if (!hasExpectedContract) {
    return {
      valid: false,
      error: 'Endpoint responded, but its health payload does not match TransitOps.',
    };
  }

  const dbStatus = normalizeDependencyStatus(
    payload.data?.dbStatus ?? payload.db,
    new Set(['connected', 'disconnected'])
  );

  const redisStatus = normalizeDependencyStatus(
    payload.data?.redisStatus ?? payload.redis,
    new Set(['connected', 'disconnected', 'not_configured'])
  );

  let overallState = 'unverified_db';
  if (dbStatus === 'connected') {
    overallState = 'healthy';
  } else if (dbStatus === 'disconnected') {
    overallState = 'degraded';
  }

  return {
    valid: true,
    online: true,
    overallState,
    dbStatus,
    redisStatus,
  };
};

const formatProbeError = (err) => {
  const status = err?.response?.status;
  if (status === 404) {
    return 'Health endpoint not found (HTTP 404). Verify the API base URL.';
  }
  if (status >= 500) {
    return `Backend health check failed with server error (HTTP ${status}).`;
  }
  if (status) {
    return `Backend health check rejected with HTTP ${status}.`;
  }
  if (err?.code === 'ECONNABORTED') {
    return 'Health check timed out after 3000ms.';
  }
  return 'Could not reach backend health endpoint.';
};

/**
 * Directly probes `<candidateBaseUrl>/health` without relying on the active Axios baseURL or auth interceptors.
 */
export const probeBackendHealth = async (
  candidateUrl,
  { httpGet, timeoutMs = DEFAULT_HEALTH_TIMEOUT_MS, now = () => Date.now() } = {}
) => {
  const validated = validateAndNormalizeApiUrl(candidateUrl);
  if (!validated.valid) {
    return {
      online: false,
      overallState: 'offline',
      dbStatus: 'unknown',
      redisStatus: 'unknown',
      latency: null,
      url: candidateUrl,
      data: null,
      error: validated.error,
    };
  }

  if (typeof httpGet !== 'function') {
    throw new Error('httpGet implementation is required for probeBackendHealth.');
  }

  const start = now();
  try {
    const res = await httpGet(`${validated.url}/health`, { timeout: timeoutMs });
    const latency = Math.max(0, Math.round(now() - start));
    const parsed = interpretHealthResponse(res?.data);

    if (!parsed.valid) {
      return {
        online: false,
        overallState: 'offline',
        dbStatus: 'unknown',
        redisStatus: 'unknown',
        latency: null,
        url: validated.url,
        data: res?.data ?? null,
        error: parsed.error,
      };
    }

    return {
      online: true,
      overallState: parsed.overallState,
      dbStatus: parsed.dbStatus,
      redisStatus: parsed.redisStatus,
      latency,
      url: validated.url,
      data: res.data,
      error: null,
    };
  } catch (err) {
    return {
      online: false,
      overallState: 'offline',
      dbStatus: 'unknown',
      redisStatus: 'unknown',
      latency: null,
      url: validated.url,
      data: null,
      error: formatProbeError(err),
    };
  }
};
