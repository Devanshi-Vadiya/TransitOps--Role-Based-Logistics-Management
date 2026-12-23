const { disconnectDB } = require('../src/config/db');
const { disconnectRedis } = require('../src/lib/redis');

afterAll(async () => {
  try {
    await disconnectRedis();
  } finally {
    await disconnectDB();
  }
});
