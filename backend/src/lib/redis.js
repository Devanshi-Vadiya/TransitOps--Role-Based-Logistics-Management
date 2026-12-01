const { createClient } = require('redis');

let client = null;
let connectPromise = null;
let warnedMissingUrl = false;

/**
 * Connect to Redis using REDIS_URL (supports redis:// and rediss:// TLS URLs).
 * Fails open: returns null and logs a warning if REDIS_URL is unset or unreachable.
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

  if (client && client.isReady) {
    return client;
  }

  if (connectPromise) {
    return connectPromise;
  }

  const isTls = redisUrl.startsWith('rediss://');
  const socketOptions = {
    connectTimeout: 3000,
    reconnectStrategy: (retries) => {
      if (retries > 5) {
        return new Error('Redis reconnect attempts exhausted');
      }
      return Math.min(retries * 200, 2000);
    },
  };

  if (isTls) {
    socketOptions.tls = true;
  }

  const nextClient = createClient({
    url: redisUrl,
    socket: socketOptions,
  });

  nextClient.on('error', (err) => {
    console.warn('[Redis] Client error (failing open):', err.message);
  });

  client = nextClient;

  connectPromise = (async () => {
    try {
      await nextClient.connect();
      console.log('✅ Redis connected successfully');
      return nextClient;
    } catch (err) {
      console.warn('[Redis] Connection failed (failing open):', err.message);
      try {
        if (nextClient.isOpen) {
          await nextClient.disconnect();
        }
      } catch {
        // Ignore cleanup errors during fail-open handling
      }
      if (client === nextClient) {
        client = null;
      }
      return null;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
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
  if (!client) {
    return;
  }
  const activeClient = client;
  client = null;
  connectPromise = null;
  try {
    if (activeClient.isOpen) {
      await activeClient.quit();
    }
  } catch {
    try {
      await activeClient.disconnect();
    } catch {
      // Ignore disconnect errors
    }
  }
};

module.exports = {
  connectRedis,
  getRedisClient,
  getRedisStatus,
  disconnectRedis,
};
