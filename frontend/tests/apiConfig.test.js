import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOM_API_URL_KEY,
  FALLBACK_API_URL,
  clearCustomApiUrl,
  getDefaultApiUrl,
  getEffectiveApiUrl,
  getStoredCustomApiUrl,
  interpretHealthResponse,
  persistCustomApiUrl,
  probeBackendHealth,
  validateAndNormalizeApiUrl,
} from '../src/services/apiConfig.js';

const createMemoryStorage = (initial = {}) => {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
  };
};

test('validateAndNormalizeApiUrl accepts HTTP/HTTPS and normalizes trailing slashes and /api segments', () => {
  assert.deepEqual(validateAndNormalizeApiUrl('http://localhost:5000/api'), {
    valid: true,
    url: 'http://localhost:5000/api',
  });
  assert.deepEqual(validateAndNormalizeApiUrl('  https://api.example.com/  '), {
    valid: true,
    url: 'https://api.example.com/api',
  });
  assert.deepEqual(validateAndNormalizeApiUrl('https://api.example.com/api///'), {
    valid: true,
    url: 'https://api.example.com/api',
  });
  assert.deepEqual(validateAndNormalizeApiUrl('https://api.example.com/api/api/'), {
    valid: true,
    url: 'https://api.example.com/api',
  });
  assert.deepEqual(validateAndNormalizeApiUrl('https://proxy.example.com/v1/api/'), {
    valid: true,
    url: 'https://proxy.example.com/v1/api',
  });
});

test('validateAndNormalizeApiUrl rejects empty, malformed, unsupported protocols, credentials, and queries', () => {
  for (const invalidInput of [
    '',
    '   ',
    null,
    'not-a-url',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'ftp://files.example.com/api',
    'https://user:pass@example.com/api',
    'https://example.com/api?token=123',
    'https://example.com/api#fragment',
  ]) {
    const result = validateAndNormalizeApiUrl(invalidInput);
    assert.equal(result.valid, false, `Expected "${invalidInput}" to be rejected`);
    assert.ok(result.error);
  }
});

test('getEffectiveApiUrl resolves priority: custom localStorage > VITE_API_URL > localhost fallback', () => {
  const emptyStorage = createMemoryStorage();
  assert.deepEqual(
    getEffectiveApiUrl({ storage: emptyStorage, envApiUrl: 'https://prod.example.com/api/' }),
    {
      url: 'https://prod.example.com/api',
      isCustom: false,
      defaultUrl: 'https://prod.example.com/api',
    }
  );

  assert.deepEqual(getEffectiveApiUrl({ storage: emptyStorage, envApiUrl: undefined }), {
    url: FALLBACK_API_URL,
    isCustom: false,
    defaultUrl: FALLBACK_API_URL,
  });

  const customStorage = createMemoryStorage({
    [CUSTOM_API_URL_KEY]: 'https://custom.example.com/',
  });
  assert.deepEqual(
    getEffectiveApiUrl({ storage: customStorage, envApiUrl: 'https://prod.example.com/api' }),
    {
      url: 'https://custom.example.com/api',
      isCustom: true,
      defaultUrl: 'https://prod.example.com/api',
    }
  );
});

test('getStoredCustomApiUrl cleans up malformed stored custom URLs automatically', () => {
  const storage = createMemoryStorage({
    [CUSTOM_API_URL_KEY]: 'javascript:alert(1)',
  });

  assert.equal(getStoredCustomApiUrl(storage), null);
  assert.equal(storage.getItem(CUSTOM_API_URL_KEY), null);
  assert.equal(
    getEffectiveApiUrl({ storage, envApiUrl: 'https://prod.example.com/api' }).url,
    'https://prod.example.com/api'
  );
});

test('persistCustomApiUrl and clearCustomApiUrl preserve priority and restore default cleanly', () => {
  const storage = createMemoryStorage({
    token: 'jwt-token-value',
    role: 'manager',
  });

  const badSave = persistCustomApiUrl('ftp://invalid.example.com', { storage });
  assert.equal(badSave.valid, false);
  assert.equal(storage.getItem(CUSTOM_API_URL_KEY), null);

  const okSave = persistCustomApiUrl('http://127.0.0.1:5050/', { storage });
  assert.deepEqual(okSave, { valid: true, url: 'http://127.0.0.1:5050/api' });
  assert.equal(storage.getItem(CUSTOM_API_URL_KEY), 'http://127.0.0.1:5050/api');

  // Simulating refresh or logout/login leaving custom_api_url intact
  storage.removeItem('token');
  storage.removeItem('role');
  assert.equal(
    getEffectiveApiUrl({ storage, envApiUrl: 'https://prod.example.com/api' }).url,
    'http://127.0.0.1:5050/api'
  );

  // Reset to default with VITE_API_URL set, then without VITE_API_URL
  const restoredBuildUrl = clearCustomApiUrl({
    storage,
    envApiUrl: 'https://prod.example.com/api/',
  });
  assert.equal(restoredBuildUrl, 'https://prod.example.com/api');
  assert.equal(storage.getItem(CUSTOM_API_URL_KEY), null);
  assert.equal(getDefaultApiUrl(undefined), FALLBACK_API_URL);
});

test('interpretHealthResponse distinguishes healthy, degraded DB, unverified DB, and Redis degradation', () => {
  assert.deepEqual(
    interpretHealthResponse({
      success: true,
      status: 'ok',
      db: 'connected',
      redis: 'connected',
      data: { status: 'online', dbStatus: 'connected', redisStatus: 'connected' },
    }),
    {
      valid: true,
      online: true,
      overallState: 'healthy',
      dbStatus: 'connected',
      redisStatus: 'connected',
    }
  );

  // PostgreSQL disconnected while backend returns HTTP 200 -> degraded, NOT healthy
  assert.deepEqual(
    interpretHealthResponse({
      success: true,
      status: 'ok',
      db: 'disconnected',
      redis: 'connected',
      data: { status: 'online', dbStatus: 'disconnected', redisStatus: 'connected' },
    }),
    {
      valid: true,
      online: true,
      overallState: 'degraded',
      dbStatus: 'disconnected',
      redisStatus: 'connected',
    }
  );

  // Redis disconnected while DB is connected -> healthy/operational with visible Redis degradation
  assert.deepEqual(
    interpretHealthResponse({
      success: true,
      status: 'ok',
      db: 'connected',
      redis: 'disconnected',
      data: { status: 'online', dbStatus: 'connected', redisStatus: 'disconnected' },
    }),
    {
      valid: true,
      online: true,
      overallState: 'healthy',
      dbStatus: 'connected',
      redisStatus: 'disconnected',
    }
  );

  // Backend reachable without explicit DB status -> unverified_db
  assert.deepEqual(
    interpretHealthResponse({
      success: true,
      status: 'ok',
      data: { status: 'online' },
    }),
    {
      valid: true,
      online: true,
      overallState: 'unverified_db',
      dbStatus: 'unknown',
      redisStatus: 'unknown',
    }
  );

  // Invalid / HTML / unexpected payloads must fail validation
  assert.equal(interpretHealthResponse('<!doctype html><html></html>').valid, false);
  assert.equal(interpretHealthResponse({ hello: 'world' }).valid, false);
  assert.equal(interpretHealthResponse({ success: false, status: 'error' }).valid, false);
});

test('probeBackendHealth tests candidate URL directly and handles errors without false positives', async () => {
  let requestedUrl = null;
  const ticks = [100, 142];
  const healthyResult = await probeBackendHealth('https://staging.example.com/', {
    now: () => ticks.shift(),
    httpGet: async (url) => {
      requestedUrl = url;
      return {
        data: {
          success: true,
          status: 'ok',
          db: 'connected',
          redis: 'disconnected',
          data: { status: 'online', dbStatus: 'connected', redisStatus: 'disconnected' },
        },
      };
    },
  });

  assert.equal(requestedUrl, 'https://staging.example.com/api/health');
  assert.equal(healthyResult.online, true);
  assert.equal(healthyResult.overallState, 'healthy');
  assert.equal(healthyResult.dbStatus, 'connected');
  assert.equal(healthyResult.redisStatus, 'disconnected');
  assert.equal(healthyResult.latency, 42);

  // Unreachable server
  const networkError = new Error('connect ECONNREFUSED');
  const unreachable = await probeBackendHealth('http://127.0.0.1:5999/api', {
    httpGet: async () => {
      throw networkError;
    },
  });
  assert.equal(unreachable.online, false);
  assert.equal(unreachable.overallState, 'offline');
  assert.equal(unreachable.dbStatus, 'unknown');
  assert.match(unreachable.error, /Could not reach/);

  // HTTP 500
  const err500 = new Error('Internal Server Error');
  err500.response = { status: 500 };
  const server500 = await probeBackendHealth('http://localhost:5000/api', {
    httpGet: async () => {
      throw err500;
    },
  });
  assert.equal(server500.online, false);
  assert.match(server500.error, /HTTP 500/);

  // HTTP 404
  const err404 = new Error('Not Found');
  err404.response = { status: 404 };
  const server404 = await probeBackendHealth('http://localhost:5000/api', {
    httpGet: async () => {
      throw err404;
    },
  });
  assert.equal(server404.online, false);
  assert.match(server404.error, /HTTP 404/);

  // HTTP 200 invalid HTML response
  const html200 = await probeBackendHealth('http://localhost:5000/api', {
    httpGet: async () => ({ data: '<!doctype html><html><body>SPA</body></html>' }),
  });
  assert.equal(html200.online, false);
  assert.match(html200.error, /invalid or non-JSON/i);
});

test('Axios api instance applies dynamic baseURL from localStorage and keeps custom URL on 401', async () => {
  const prevStorage = globalThis.localStorage;
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;

  const storage = createMemoryStorage();
  globalThis.localStorage = storage;
  globalThis.window = {
    localStorage: storage,
    location: { pathname: '/settings', href: 'http://localhost:5173/settings' },
  };
  const styleNode = {
    style: {},
    firstChild: { data: '' },
    setAttribute: () => {},
    appendChild: () => {},
  };
  globalThis.document = {
    head: {
      querySelector: () => styleNode,
      appendChild: (el) => el,
    },
    createElement: () => styleNode,
    createTextNode: (text = '') => ({ data: text }),
    querySelector: () => null,
  };

  try {
    const apiModule = await import('../src/services/api.js');
    const api = apiModule.default;

    const seenRequests = [];
    api.defaults.adapter = async (config) => {
      seenRequests.push({
        baseURL: config.baseURL,
        url: config.url,
        auth: config.headers?.Authorization,
      });
      return {
        data: { success: true },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    storage.setItem('token', 'sample-jwt');
    await api.get('/vehicles');
    assert.equal(seenRequests[0].baseURL, FALLBACK_API_URL);
    assert.equal(seenRequests[0].auth, 'Bearer sample-jwt');

    const applied = apiModule.applyCustomApiUrl('https://custom-api.example.com/');
    assert.deepEqual(applied, { valid: true, url: 'https://custom-api.example.com/api' });

    await api.get('/drivers');
    assert.equal(seenRequests[1].baseURL, 'https://custom-api.example.com/api');

    // Direct candidate health probe does not send user auth tokens or alter custom_api_url
    const axiosModule = await import('axios');
    const axios = axiosModule.default;
    const previousAdapter = axios.defaults.adapter;
    let candidateHeaders = null;
    let candidateUrlSeen = null;
    axios.defaults.adapter = async (config) => {
      candidateUrlSeen = config.url;
      candidateHeaders = config.headers;
      return {
        data: {
          success: true,
          status: 'ok',
          db: 'connected',
          redis: 'connected',
          data: { status: 'online', dbStatus: 'connected', redisStatus: 'connected' },
        },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };
    try {
      const probeResult = await apiModule.checkBackendHealth('https://candidate.example.com/');
      assert.equal(probeResult.online, true);
      assert.equal(candidateUrlSeen, 'https://candidate.example.com/api/health');
      assert.equal(candidateHeaders?.Authorization, undefined);
      assert.equal(storage.getItem(CUSTOM_API_URL_KEY), 'https://custom-api.example.com/api');
    } finally {
      axios.defaults.adapter = previousAdapter;
    }

    // 401 response clears token/role while keeping custom_api_url intact
    storage.setItem('token', 'expired-jwt');
    storage.setItem('role', 'manager');
    api.defaults.adapter = async (config) => {
      const err = new Error('Unauthorized');
      err.response = { status: 401, data: { success: false } };
      err.config = config;
      throw err;
    };
    await assert.rejects(() => api.get('/vehicles'), /Unauthorized/);
    assert.equal(storage.getItem('token'), null);
    assert.equal(storage.getItem('role'), null);
    assert.equal(storage.getItem(CUSTOM_API_URL_KEY), 'https://custom-api.example.com/api');

    // Reset restores default and immediately updates Axios requests
    api.defaults.adapter = async (config) => {
      seenRequests.push({
        baseURL: config.baseURL,
        url: config.url,
        auth: config.headers?.Authorization,
      });
      return {
        data: { success: true },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };
    const restored = apiModule.resetApiUrl();
    assert.equal(restored, FALLBACK_API_URL);
    await api.get('/trips');
    assert.equal(seenRequests[2].baseURL, FALLBACK_API_URL);
  } finally {
    globalThis.localStorage = prevStorage;
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
  }
});
