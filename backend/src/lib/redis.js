const { createClient } = require('redis');

let client = null;
let connectPromise = null;
let connectTimeoutId = null;
let warnedMissingUrl = false;

const INITIAL_CONNECT_WAIT_MS = 1500;
const MAX_BACKOFF_MS = 30000;

const clearConnectTimer = () => {
  if (connectTimeoutId) {
    clearTimeout(connectTimeoutId);
    connectTimeoutId = null;
  }
};

/**
 * Connect to Redis using REDIS_URL (supports redis:// and rediss:// TLS URLs).
 * Keeps a single client instance with bounded exponential backoff and fails open
 * if REDIS_URL is unset, invalid, or Redis is temporarily unreachable.
 */
const connectRedis = async () => {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    if (!warnedMissingUrl) {
      console.warn('[Redis] REDIS_URL is not configured; continuing without Redis (fail-open).');
      warnedMissingUrl = true;
    }
    return null;
  }

  if (client) {
    if (client.isReady) {
      return client;
    }
    if (connectPromise) {
      return connectPromise;
    }
    if (client.isOpen) {
      return null;
    }
  }

  const isTls = redisUrl.startsWith('rediss://');
  const socketOptions = {
    connectTimeout: 3000,
    reconnectStrategy: (retries) => {
      const backoff = Math.min(500 * Math.pow(2, Math.min(retries, 6)), MAX_BACKOFF_MS);
      const jitter = Math.floor(Math.random() * 200);
      return backoff + jitter;
    },
  };

  if (isTls) {
    socketOptions.tls = true;
  }

  let nextClient;
  try {
    nextClient = createClient({
      url: redisUrl,
      socket: socketOptions,
    });
  } catch {
    console.warn('[Redis] Invalid REDIS_URL configuration; continuing without Redis (fail-open).');
    return null;
  }

  nextClient.on('ready', () => {
    console.log('✅ Redis connected and ready');
  });

  nextClient.on('reconnecting', () => {
    console.warn('[Redis] Reconnecting to Redis...');
  });

  nextClient.on('error', (err) => {
    console.warn('[Redis] Client error (failing open):', err.message);
  });

  client = nextClient;

  const rawConnect = nextClient
    .connect()
    .then(() => nextClient)
    .catch((err) => {
      console.warn('[Redis] Initial connection failed (failing open):', err?.message || 'Connection failed');
      return null;
    });

  // Never block startup indefinitely if Redis is offline; client keeps reconnecting in background
  let localTimeoutId = null;
  const timeoutPromise = new Promise((resolve) => {
    localTimeoutId = setTimeout(() => {
      if (connectTimeoutId === localTimeoutId) {
        connectTimeoutId = null;
      }
      resolve(null);
    }, INITIAL_CONNECT_WAIT_MS);
    localTimeoutId.unref?.();
  });
  connectTimeoutId = localTimeoutId;

  const racePromise = Promise.race([rawConnect, timeoutPromise]).finally(() => {
    clearTimeout(localTimeoutId);
    if (connectTimeoutId === localTimeoutId) {
      connectTimeoutId = null;
    }
    if (connectPromise === racePromise) {
      connectPromise = null;
    }
  });

  connectPromise = racePromise;
  return racePromise;
};

/**
 * Returns the active Redis client only when ready, or null otherwise.
 */
const getRedisClient = () => {
  if (client && client.isReady) {
    return client;
  }
  return null;
};

/**
 * Reports live Redis connectivity for health checks.
 */
const getRedisStatus = async () => {
  if (!process.env.REDIS_URL) {
    return 'not_configured';
  }

  const activeClient = getRedisClient();
  if (!activeClient) {
    return 'disconnected';
  }

  try {
    await activeClient.ping();
    return 'connected';
  } catch {
    return 'disconnected';
  }
};

/**
 * Gracefully disconnects the Redis client (used on server shutdown and test teardown).
 */
const disconnectRedis = async () => {
  clearConnectTimer();
  if (!client) {
    connectPromise = null;
    return;
  }
  const activeClient = client;
  client = null;
  connectPromise = null;
  try {
    if (activeClient.isReady) {
      await activeClient.close();
    } else if (activeClient.isOpen) {
      activeClient.destroy();
    }
  } catch {
    try {
      activeClient.destroy();
    } catch {
      // Ignore cleanup errors
    }
  }
};

module.exports = {
  connectRedis,
  getRedisClient,
  getRedisStatus,
  disconnectRedis,
};
