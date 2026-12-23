const request = require('supertest');
const app = require('../../src/app');
const { prisma } = require('../../src/config/db');
const { getRedisClient } = require('../../src/lib/redis');
const {
  createTestUser,
  cleanupTestUsersByEmails,
} = require('../helpers/testDbHelper');
const {
  connectTestRedis,
  clearTestRedisKeys,
  teardownTestRedis,
} = require('../helpers/redisTestHelper');

const TEST_IP_PREFIX = '198.51.100.';
const RATE_LIMIT_KEY_PATTERN = `rl:login:${TEST_IP_PREFIX}*`;
const TEST_PASSWORD = 'RateLimitPass123!';
const hasTestRedis = Boolean(process.env.TEST_REDIS_URL && process.env.TEST_REDIS_URL.trim());

if (!hasTestRedis) {
  console.warn(
    '[rateLimit.test.js] TEST_REDIS_URL is not configured; skipping live Redis rate-limiter tests.'
  );
}

const describeWithRedis = hasTestRedis ? describe : describe.skip;

describe('Login Rate-Limiting Integration Tests', () => {
  const trackedEmails = [];
  let ipCounter = 10;
  let testUser;

  const nextTestIp = () => {
    ipCounter += 1;
    return `${TEST_IP_PREFIX}${ipCounter}`;
  };

  beforeAll(async () => {
    await prisma.$queryRaw`SELECT 1`;
    const created = await createTestUser({
      role: 'driver',
      password: TEST_PASSWORD,
      trackedEmails,
    });
    testUser = created.user;
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    if (getRedisClient()) {
      await clearTestRedisKeys([RATE_LIMIT_KEY_PATTERN]);
    }
  });

  afterAll(async () => {
    await cleanupTestUsersByEmails(trackedEmails);
    trackedEmails.length = 0;
  });

  describeWithRedis('With live test Redis (TEST_REDIS_URL)', () => {
    let redisClient;

    beforeAll(async () => {
      redisClient = await connectTestRedis();
      await clearTestRedisKeys([RATE_LIMIT_KEY_PATTERN]);
    });

    beforeEach(async () => {
      if (!getRedisClient()) {
        redisClient = await connectTestRedis();
      }
      await clearTestRedisKeys([RATE_LIMIT_KEY_PATTERN]);
    });

    afterAll(async () => {
      try {
        await clearTestRedisKeys([RATE_LIMIT_KEY_PATTERN]);
      } finally {
        await teardownTestRedis();
      }
    });

    test('allows five requests from a single IP and decrements X-RateLimit-Remaining', async () => {
      const ip = nextTestIp();
      const key = `rl:login:${ip}`;

      for (let attempt = 1; attempt <= 5; attempt += 1) {
        const res = await request(app)
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: testUser.email, password: 'WrongPassword!' });

        expect(res.status).toBe(401);
        expect(res.headers['x-ratelimit-limit']).toBe('5');
        expect(res.headers['x-ratelimit-remaining']).toBe(String(5 - attempt));
      }

      const storedCount = await redisClient.get(key);
      const ttl = await redisClient.ttl(key);
      expect(storedCount).toBe('5');
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(900);
    });

    test('returns 429 RATE_LIMITED with Retry-After on the sixth request', async () => {
      const ip = nextTestIp();
      const key = `rl:login:${ip}`;

      for (let i = 0; i < 5; i += 1) {
        const okRes = await request(app)
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: testUser.email, password: 'WrongPassword!' });
        expect(okRes.status).toBe(401);
      }

      const blockedRes = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ email: testUser.email, password: 'WrongPassword!' });

      expect(blockedRes.status).toBe(429);
      expect(blockedRes.body).toEqual({
        success: false,
        message: expect.stringMatching(/^Too many login attempts\. Please try again in \d+ seconds\.$/),
        code: 'RATE_LIMITED',
      });
      expect(blockedRes.headers['x-ratelimit-limit']).toBe('5');
      expect(blockedRes.headers['x-ratelimit-remaining']).toBe('0');

      const retryAfter = Number(blockedRes.headers['retry-after']);
      expect(Number.isInteger(retryAfter)).toBe(true);
      expect(retryAfter).toBeGreaterThan(0);
      expect(retryAfter).toBeLessThanOrEqual(900);

      expect(await redisClient.get(key)).toBe('6');
    });

    test('continues returning 429 on repeated requests after limit is exceeded without resetting window', async () => {
      const ip = nextTestIp();
      const key = `rl:login:${ip}`;

      for (let i = 0; i < 6; i += 1) {
        await request(app)
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: testUser.email, password: 'WrongPassword!' });
      }

      const ttlAfterSixth = await redisClient.ttl(key);

      for (const expectedCount of ['7', '8']) {
        const res = await request(app)
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: testUser.email, password: TEST_PASSWORD });

        expect(res.status).toBe(429);
        expect(res.body.code).toBe('RATE_LIMITED');
        expect(res.headers['x-ratelimit-remaining']).toBe('0');
        expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
        expect(await redisClient.get(key)).toBe(expectedCount);
      }

      const ttlAfterEighth = await redisClient.ttl(key);
      expect(ttlAfterEighth).toBeGreaterThan(0);
      expect(ttlAfterEighth).toBeLessThanOrEqual(ttlAfterSixth);
    });

    test('tracks independent rate limits per client IP address', async () => {
      const ipA = nextTestIp();
      const ipB = nextTestIp();

      for (let i = 0; i < 6; i += 1) {
        await request(app)
          .post('/api/auth/login')
          .set('X-Forwarded-For', ipA)
          .send({ email: testUser.email, password: 'WrongPassword!' });
      }

      const blockedA = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', ipA)
        .send({ email: testUser.email, password: TEST_PASSWORD });
      expect(blockedA.status).toBe(429);

      const allowedB = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', ipB)
        .send({ email: testUser.email, password: TEST_PASSWORD });

      expect(allowedB.status).toBe(200);
      expect(allowedB.body.success).toBe(true);
      expect(allowedB.body.data.token).toEqual(expect.any(String));
      expect(allowedB.headers['x-ratelimit-limit']).toBe('5');
      expect(allowedB.headers['x-ratelimit-remaining']).toBe('4');

      expect(await redisClient.get(`rl:login:${ipA}`)).toBe('7');
      expect(await redisClient.get(`rl:login:${ipB}`)).toBe('1');
    });

    test('allows successful login within the configured limit', async () => {
      const ip = nextTestIp();

      for (let i = 0; i < 2; i += 1) {
        const failRes = await request(app)
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: testUser.email, password: 'WrongPassword!' });
        expect(failRes.status).toBe(401);
      }

      const okRes = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ email: testUser.email, password: TEST_PASSWORD });

      expect(okRes.status).toBe(200);
      expect(okRes.body.success).toBe(true);
      expect(okRes.body.data.token).toEqual(expect.any(String));
      expect(okRes.headers['x-ratelimit-remaining']).toBe('2');
      expect(await redisClient.get(`rl:login:${ip}`)).toBe('3');
    });

    test('counts both successful and failed login attempts toward the same quota', async () => {
      const ip = nextTestIp();

      for (let i = 0; i < 3; i += 1) {
        const okRes = await request(app)
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: testUser.email, password: TEST_PASSWORD });
        expect(okRes.status).toBe(200);
        expect(okRes.headers['x-ratelimit-remaining']).toBe(String(4 - i));
      }

      for (let i = 0; i < 2; i += 1) {
        const failRes = await request(app)
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: testUser.email, password: 'WrongPassword!' });
        expect(failRes.status).toBe(401);
        expect(failRes.headers['x-ratelimit-remaining']).toBe(String(1 - i));
      }

      const sixthValidRes = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ email: testUser.email, password: TEST_PASSWORD });

      expect(sixthValidRes.status).toBe(429);
      expect(sixthValidRes.body.code).toBe('RATE_LIMITED');
      expect(sixthValidRes.body.data).toBeUndefined();
      expect(sixthValidRes.headers['x-ratelimit-remaining']).toBe('0');
    });

    test('resets rate limit when the Redis key TTL expires', async () => {
      const ip = nextTestIp();
      const key = `rl:login:${ip}`;

      for (let i = 0; i < 6; i += 1) {
        await request(app)
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: testUser.email, password: 'WrongPassword!' });
      }

      const blockedRes = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ email: testUser.email, password: TEST_PASSWORD });
      expect(blockedRes.status).toBe(429);

      // Shorten TTL in test Redis rather than sleeping 15 minutes
      await redisClient.expire(key, 1);
      await new Promise((resolve) => setTimeout(resolve, 1150));

      expect(await redisClient.get(key)).toBeNull();

      const resetRes = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ email: testUser.email, password: TEST_PASSWORD });

      expect(resetRes.status).toBe(200);
      expect(resetRes.body.success).toBe(true);
      expect(resetRes.headers['x-ratelimit-limit']).toBe('5');
      expect(resetRes.headers['x-ratelimit-remaining']).toBe('4');
      expect(await redisClient.get(key)).toBe('1');
      expect(await redisClient.ttl(key)).toBeGreaterThan(100);
    });

    test('fails open when a Redis command rejects or times out', async () => {
      const ip = nextTestIp();
      const activeClient = getRedisClient();
      expect(activeClient).not.toBeNull();

      const incrSpy = jest
        .spyOn(activeClient, 'incr')
        .mockRejectedValueOnce(new Error('Simulated Redis command timeout'));

      try {
        const res = await request(app)
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: testUser.email, password: TEST_PASSWORD });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.token).toEqual(expect.any(String));
        expect(res.headers['x-ratelimit-limit']).toBeUndefined();
      } finally {
        incrSpy.mockRestore();
      }

      const freshIp = nextTestIp();
      const normalRes = await request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', freshIp)
        .send({ email: testUser.email, password: TEST_PASSWORD });

      expect(normalRes.status).toBe(200);
      expect(normalRes.headers['x-ratelimit-remaining']).toBe('4');
    });
  });

  describe('Fail-open behavior when Redis is unavailable or disconnected', () => {
    test('allows login requests without rate-limit blocking when Redis is disconnected', async () => {
      const ip = nextTestIp();

      try {
        await teardownTestRedis();
        expect(getRedisClient()).toBeNull();

        for (let i = 0; i < 6; i += 1) {
          const failRes = await request(app)
            .post('/api/auth/login')
            .set('X-Forwarded-For', ip)
            .send({ email: testUser.email, password: 'WrongPassword!' });

          expect(failRes.status).toBe(401);
          expect(failRes.headers['x-ratelimit-limit']).toBeUndefined();
          expect(failRes.headers['x-ratelimit-remaining']).toBeUndefined();
          expect(failRes.headers['retry-after']).toBeUndefined();
        }

        const seventhOkRes = await request(app)
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: testUser.email, password: TEST_PASSWORD });

        expect(seventhOkRes.status).toBe(200);
        expect(seventhOkRes.body.success).toBe(true);
        expect(seventhOkRes.body.data.token).toEqual(expect.any(String));
        expect(seventhOkRes.headers['x-ratelimit-limit']).toBeUndefined();
        expect(seventhOkRes.headers['x-ratelimit-remaining']).toBeUndefined();
        expect(seventhOkRes.headers['retry-after']).toBeUndefined();
      } finally {
        if (hasTestRedis) {
          await connectTestRedis();
        }
      }
    });
  });
});
