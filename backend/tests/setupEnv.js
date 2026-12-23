const ALLOWED_TEST_DB_HOSTS = new Set(['localhost', '127.0.0.1', 'postgres', 'db']);
const ALLOWED_TEST_REDIS_HOSTS = new Set(['localhost', '127.0.0.1', 'redis']);
const BLOCKED_HOST_PATTERNS = [
  'neon.tech',
  'render.com',
  'supabase',
  'amazonaws.com',
  'azure.com',
  'elephantsql.com',
  'railway.app',
  'upstash.io',
  'redislabs.com',
  'herokuapp.com',
  'aivencloud.com',
  'cockroachlabs.cloud',
];

const abortSetup = (message) => {
  console.error(`\n[TEST ENV SAFETY GUARD] ${message}\n`);
  throw new Error(message);
};

const validateTestDatabaseUrl = (rawUrl) => {
  if (!rawUrl || !rawUrl.trim()) {
    abortSetup(
      'TEST_DATABASE_URL is required for tests. Never fall back to DATABASE_URL. ' +
      'Example: postgresql://postgres:password@localhost:5432/transitops_test?schema=public'
    );
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    abortSetup('TEST_DATABASE_URL is not a valid URL.');
  }

  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    abortSetup(`TEST_DATABASE_URL must use postgresql:// or postgres:// protocol (received "${parsed.protocol}").`);
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    abortSetup('TEST_DATABASE_URL must specify a valid hostname.');
  }

  if (BLOCKED_HOST_PATTERNS.some((pattern) => hostname.includes(pattern))) {
    abortSetup(`Refusing to run tests against hosted database domain "${hostname}".`);
  }

  if (!ALLOWED_TEST_DB_HOSTS.has(hostname)) {
    abortSetup(
      `TEST_DATABASE_URL host "${hostname}" is not an allowed local/CI test host (${Array.from(ALLOWED_TEST_DB_HOSTS).join(', ')}).`
    );
  }

  if (parsed.searchParams.has('host') || parsed.searchParams.has('hostaddr')) {
    abortSetup('TEST_DATABASE_URL must not override host or hostaddr via query parameters.');
  }

  const rawSegments = parsed.pathname.replace(/^\/+/, '').split('/').filter(Boolean);
  if (rawSegments.length !== 1) {
    abortSetup('TEST_DATABASE_URL must specify exactly one database name in the path.');
  }

  let dbName;
  try {
    dbName = decodeURIComponent(rawSegments[0]).toLowerCase();
  } catch {
    abortSetup('TEST_DATABASE_URL contains an invalid database name encoding.');
  }

  if (!dbName || !dbName.includes('test')) {
    abortSetup(
      `TEST_DATABASE_URL database name "${dbName || '(empty)'}" must explicitly contain "test" (e.g. transitops_test).`
    );
  }

  return rawUrl.trim();
};

const validateTestRedisUrl = (rawUrl) => {
  if (!rawUrl || !rawUrl.trim()) {
    return '';
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    abortSetup('TEST_REDIS_URL is not a valid URL.');
  }

  if (parsed.protocol !== 'redis:') {
    abortSetup('TEST_REDIS_URL must use non-TLS redis:// protocol for local/CI test containers.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (BLOCKED_HOST_PATTERNS.some((pattern) => hostname.includes(pattern))) {
    abortSetup(`Refusing to run tests against hosted Redis domain "${hostname}".`);
  }

  if (!ALLOWED_TEST_REDIS_HOSTS.has(hostname)) {
    abortSetup(
      `TEST_REDIS_URL host "${hostname}" is not an allowed local/CI test host (${Array.from(ALLOWED_TEST_REDIS_HOSTS).join(', ')}).`
    );
  }

  return rawUrl.trim();
};

const validateAndConfigureTestEnv = () => {
  process.env.NODE_ENV = 'test';

  const validatedDbUrl = validateTestDatabaseUrl(process.env.TEST_DATABASE_URL);
  process.env.DATABASE_URL = validatedDbUrl;

  // Prevent dotenv in app.js from loading a production REDIS_URL from .env
  process.env.REDIS_URL = process.env.TEST_REDIS_URL
    ? validateTestRedisUrl(process.env.TEST_REDIS_URL)
    : '';

  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = 'test-only-jwt-secret-not-for-production';
  }

  return {
    databaseUrl: validatedDbUrl,
    redisUrl: process.env.REDIS_URL,
  };
};

validateAndConfigureTestEnv();

module.exports = {
  validateTestDatabaseUrl,
  validateTestRedisUrl,
  validateAndConfigureTestEnv,
};
