const { connectRedis, disconnectRedis, getRedisClient } = require('../../src/lib/redis');
const { validateTestRedisUrl } = require('../setupEnv');

const connectTestRedis = async () => {
  const testRedisUrl = validateTestRedisUrl(process.env.TEST_REDIS_URL);
  if (!testRedisUrl) {
    throw new Error('TEST_REDIS_URL is required for Redis-backed integration tests.');
  }

  process.env.REDIS_URL = testRedisUrl;
  const client = await connectRedis();
  if (!client || !client.isReady) {
    throw new Error('Could not connect to test Redis instance.');
  }
  return client;
};

const clearTestRedisKeys = async (patterns = ['rl:login:*', 'analytics:*']) => {
  const client = getRedisClient();
  if (!client) {
    return 0;
  }

  let deleted = 0;
  for (const pattern of patterns) {
    const keys = [];
    for await (const keysBatch of client.scanIterator({ MATCH: pattern, COUNT: 100 })) {
      if (Array.isArray(keysBatch)) {
        keys.push(...keysBatch);
      } else if (keysBatch) {
        keys.push(keysBatch);
      }
    }
    if (keys.length > 0) {
      deleted += await client.del(keys);
    }
  }
  return deleted;
};

const teardownTestRedis = async () => {
  await disconnectRedis();
  process.env.REDIS_URL = '';
};

module.exports = {
  connectTestRedis,
  clearTestRedisKeys,
  teardownTestRedis,
};
