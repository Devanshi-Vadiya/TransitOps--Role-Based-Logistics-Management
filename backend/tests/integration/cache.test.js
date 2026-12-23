const request = require('supertest');
const app = require('../../src/app');
const { prisma } = require('../../src/config/db');
const { getRedisClient } = require('../../src/lib/redis');
const { ANALYTICS_CACHE_KEYS, ANALYTICS_TTL_SECONDS } = require('../../src/lib/cache');
const {
  buildUniqueRegNumber,
  createRoleTestUsers,
  cleanupTestUsersByEmails,
  cleanupTestVehiclesByIds,
} = require('../helpers/testDbHelper');
const {
  connectTestRedis,
  clearTestRedisKeys,
  teardownTestRedis,
} = require('../helpers/redisTestHelper');

const ANALYTICS_KEY_PATTERN = 'analytics:*';
const hasTestRedis = Boolean(process.env.TEST_REDIS_URL && process.env.TEST_REDIS_URL.trim());

if (!hasTestRedis) {
  console.warn(
    '[cache.test.js] TEST_REDIS_URL is not configured; skipping live Redis caching tests.'
  );
}

const describeWithRedis = hasTestRedis ? describe : describe.skip;

const CACHED_ENDPOINTS = [
  {
    name: 'dashboard KPIs',
    path: '/api/dashboard/kpis',
    cacheKey: ANALYTICS_CACHE_KEYS.DASHBOARD_KPIS,
  },
  {
    name: 'dashboard overdue',
    path: '/api/dashboard/overdue',
    cacheKey: ANALYTICS_CACHE_KEYS.DASHBOARD_OVERDUE,
  },
  {
    name: 'fuel efficiency report',
    path: '/api/reports/fuel-efficiency',
    cacheKey: ANALYTICS_CACHE_KEYS.REPORT_FUEL_EFFICIENCY,
  },
  {
    name: 'utilization report',
    path: '/api/reports/utilization',
    cacheKey: ANALYTICS_CACHE_KEYS.REPORT_UTILIZATION,
  },
  {
    name: 'operational cost report',
    path: '/api/reports/operational-cost',
    cacheKey: ANALYTICS_CACHE_KEYS.REPORT_OPERATIONAL_COST,
  },
  {
    name: 'ROI report',
    path: '/api/reports/roi',
    cacheKey: ANALYTICS_CACHE_KEYS.REPORT_ROI,
  },
];

describe('Redis Analytics Caching Integration Tests', () => {
  const trackedEmails = [];
  const createdVehicleIds = [];
  let roleUsers;

  beforeAll(async () => {
    await prisma.$queryRaw`SELECT 1`;
    roleUsers = await createRoleTestUsers(trackedEmails);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    if (createdVehicleIds.length > 0) {
      const idsToDelete = createdVehicleIds.splice(0, createdVehicleIds.length);
      await cleanupTestVehiclesByIds(idsToDelete);
    }
    if (getRedisClient()) {
      await clearTestRedisKeys([ANALYTICS_KEY_PATTERN]);
    }
  });

  afterAll(async () => {
    try {
      await cleanupTestVehiclesByIds(createdVehicleIds);
      createdVehicleIds.length = 0;
    } finally {
      await cleanupTestUsersByEmails(trackedEmails);
      trackedEmails.length = 0;
    }
  });

  describeWithRedis('With live test Redis (TEST_REDIS_URL)', () => {
    let redisClient;

    beforeAll(async () => {
      redisClient = await connectTestRedis();
      await clearTestRedisKeys([ANALYTICS_KEY_PATTERN]);
    });

    beforeEach(async () => {
      if (!getRedisClient()) {
        redisClient = await connectTestRedis();
      }
      await clearTestRedisKeys([ANALYTICS_KEY_PATTERN]);
    });

    afterAll(async () => {
      try {
        await clearTestRedisKeys([ANALYTICS_KEY_PATTERN]);
      } finally {
        await teardownTestRedis();
      }
    });

    test.each(CACHED_ENDPOINTS)(
      'serves MISS then HIT with identical payload and <=60s TTL for $name ($path)',
      async ({ path, cacheKey }) => {
        const missRes = await request(app)
          .get(path)
          .set('Authorization', `Bearer ${roleUsers.financial_analyst.token}`);

        expect(missRes.status).toBe(200);
        expect(missRes.body.success).toBe(true);
        expect(missRes.headers['x-cache']).toBe('MISS');

        const storedRaw = await redisClient.get(cacheKey);
        expect(storedRaw).not.toBeNull();
        expect(JSON.parse(storedRaw)).toEqual(missRes.body.data);

        const ttl = await redisClient.ttl(cacheKey);
        expect(ttl).toBeGreaterThan(0);
        expect(ttl).toBeLessThanOrEqual(ANALYTICS_TTL_SECONDS);

        const hitRes = await request(app)
          .get(path)
          .set('Authorization', `Bearer ${roleUsers.financial_analyst.token}`);

        expect(hitRes.status).toBe(200);
        expect(hitRes.body.success).toBe(true);
        expect(hitRes.headers['x-cache']).toBe('HIT');
        expect(hitRes.body).toEqual(missRes.body);
      }
    );

    test('expires cached entry when TTL elapses and recomputes with X-Cache: MISS', async () => {
      const cacheKey = ANALYTICS_CACHE_KEYS.DASHBOARD_KPIS;

      const warmRes = await request(app)
        .get('/api/dashboard/kpis')
        .set('Authorization', `Bearer ${roleUsers.financial_analyst.token}`);

      expect(warmRes.status).toBe(200);
      expect(warmRes.headers['x-cache']).toBe('MISS');
      expect(await redisClient.get(cacheKey)).not.toBeNull();

      // Shorten TTL to 1s in test Redis instead of waiting 60s
      await redisClient.expire(cacheKey, 1);
      await new Promise((resolve) => setTimeout(resolve, 1150));

      expect(await redisClient.get(cacheKey)).toBeNull();

      const recomputedRes = await request(app)
        .get('/api/dashboard/kpis')
        .set('Authorization', `Bearer ${roleUsers.financial_analyst.token}`);

      expect(recomputedRes.status).toBe(200);
      expect(recomputedRes.body.success).toBe(true);
      expect(recomputedRes.headers['x-cache']).toBe('MISS');
      expect(recomputedRes.body).toEqual(warmRes.body);

      const newTtl = await redisClient.ttl(cacheKey);
      expect(newTtl).toBeGreaterThan(0);
      expect(newTtl).toBeLessThanOrEqual(ANALYTICS_TTL_SECONDS);
    });

    test('recovers cleanly from malformed cached JSON and refreshes with X-Cache: MISS', async () => {
      const cacheKey = ANALYTICS_CACHE_KEYS.DASHBOARD_KPIS;
      await redisClient.set(cacheKey, '{not-valid-json', { EX: ANALYTICS_TTL_SECONDS });

      const res = await request(app)
        .get('/api/dashboard/kpis')
        .set('Authorization', `Bearer ${roleUsers.financial_analyst.token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.headers['x-cache']).toBe('MISS');

      const repairedRaw = await redisClient.get(cacheKey);
      expect(repairedRaw).not.toBeNull();
      expect(JSON.parse(repairedRaw)).toEqual(res.body.data);
    });

    test('invalidates all six analytics keys after a database write and serves fresh MISS', async () => {
      let kpisBefore;

      for (const endpoint of CACHED_ENDPOINTS) {
        const res = await request(app)
          .get(endpoint.path)
          .set('Authorization', `Bearer ${roleUsers.financial_analyst.token}`);

        expect(res.status).toBe(200);
        expect(res.headers['x-cache']).toBe('MISS');
        if (endpoint.cacheKey === ANALYTICS_CACHE_KEYS.DASHBOARD_KPIS) {
          kpisBefore = res.body.data;
        }
      }

      for (const cacheKey of Object.values(ANALYTICS_CACHE_KEYS)) {
        expect(await redisClient.exists(cacheKey)).toBe(1);
      }

      const regNumber = buildUniqueRegNumber('CACHE-VEH');
      const createRes = await request(app)
        .post('/api/vehicles')
        .set('Authorization', `Bearer ${roleUsers.fleet_manager.token}`)
        .send({
          reg_number: regNumber,
          name: 'Cache Invalidation Van',
          type: 'van',
          max_capacity: 900,
          odometer: 1500,
          acquisition_cost: 42000,
        });

      if (createRes.body?.data?.id) {
        createdVehicleIds.push(createRes.body.data.id);
      }

      expect(createRes.status).toBe(201);
      expect(createRes.body.success).toBe(true);

      for (const cacheKey of Object.values(ANALYTICS_CACHE_KEYS)) {
        expect(await redisClient.get(cacheKey)).toBeNull();
      }

      const kpisAfterRes = await request(app)
        .get('/api/dashboard/kpis')
        .set('Authorization', `Bearer ${roleUsers.financial_analyst.token}`);

      expect(kpisAfterRes.status).toBe(200);
      expect(kpisAfterRes.body.success).toBe(true);
      expect(kpisAfterRes.headers['x-cache']).toBe('MISS');
      expect(kpisAfterRes.body.data.totalVehicles).toBe(kpisBefore.totalVehicles + 1);
    });

    test('enforces RBAC and authentication even when analytics caches are warm', async () => {
      const warmRoiRes = await request(app)
        .get('/api/reports/roi')
        .set('Authorization', `Bearer ${roleUsers.financial_analyst.token}`);

      expect(warmRoiRes.status).toBe(200);
      expect(warmRoiRes.headers['x-cache']).toBe('MISS');
      expect(await redisClient.exists(ANALYTICS_CACHE_KEYS.REPORT_ROI)).toBe(1);

      for (const forbiddenRole of ['fleet_manager', 'driver']) {
        const forbiddenRes = await request(app)
          .get('/api/reports/roi')
          .set('Authorization', `Bearer ${roleUsers[forbiddenRole].token}`);

        expect(forbiddenRes.status).toBe(403);
        expect(forbiddenRes.body.code).toBe('FORBIDDEN');
        expect(forbiddenRes.headers['x-cache']).toBeUndefined();
      }

      const analystHitRes = await request(app)
        .get('/api/reports/roi')
        .set('Authorization', `Bearer ${roleUsers.financial_analyst.token}`);

      expect(analystHitRes.status).toBe(200);
      expect(analystHitRes.headers['x-cache']).toBe('HIT');

      const warmDashboardRes = await request(app)
        .get('/api/dashboard/kpis')
        .set('Authorization', `Bearer ${roleUsers.driver.token}`);

      expect(warmDashboardRes.status).toBe(200);
      expect(await redisClient.exists(ANALYTICS_CACHE_KEYS.DASHBOARD_KPIS)).toBe(1);

      const unauthRes = await request(app).get('/api/dashboard/kpis');
      expect(unauthRes.status).toBe(401);
      expect(unauthRes.body.code).toBe('UNAUTHORIZED');
      expect(unauthRes.headers['x-cache']).toBeUndefined();
    });

    test('fails open and returns fresh data when Redis GET rejects', async () => {
      const activeClient = getRedisClient();
      expect(activeClient).not.toBeNull();

      const getSpy = jest
        .spyOn(activeClient, 'get')
        .mockRejectedValueOnce(new Error('Simulated Redis GET failure'));

      try {
        const res = await request(app)
          .get('/api/dashboard/kpis')
          .set('Authorization', `Bearer ${roleUsers.financial_analyst.token}`);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.headers['x-cache']).toBe('MISS');
        expect(typeof res.body.data.totalVehicles).toBe('number');
      } finally {
        getSpy.mockRestore();
      }

      const followUpRes = await request(app)
        .get('/api/dashboard/kpis')
        .set('Authorization', `Bearer ${roleUsers.financial_analyst.token}`);

      expect(followUpRes.status).toBe(200);
      expect(followUpRes.headers['x-cache']).toBe('HIT');
    });

    test('fails open and returns fresh data when Redis SET rejects', async () => {
      const activeClient = getRedisClient();
      expect(activeClient).not.toBeNull();

      const setSpy = jest
        .spyOn(activeClient, 'set')
        .mockRejectedValueOnce(new Error('Simulated Redis SET failure'));

      try {
        const res = await request(app)
          .get('/api/dashboard/kpis')
          .set('Authorization', `Bearer ${roleUsers.financial_analyst.token}`);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.headers['x-cache']).toBe('MISS');
        expect(typeof res.body.data.totalVehicles).toBe('number');
      } finally {
        setSpy.mockRestore();
      }

      expect(await redisClient.get(ANALYTICS_CACHE_KEYS.DASHBOARD_KPIS)).toBeNull();
    });
  });

  describe('Fail-open behavior when Redis is unavailable or disconnected', () => {
    test('serves cached endpoints and completes writes cleanly when Redis is disconnected', async () => {
      try {
        await teardownTestRedis();
        expect(getRedisClient()).toBeNull();

        const kpiRes = await request(app)
          .get('/api/dashboard/kpis')
          .set('Authorization', `Bearer ${roleUsers.financial_analyst.token}`);

        expect(kpiRes.status).toBe(200);
        expect(kpiRes.body.success).toBe(true);
        expect(kpiRes.headers['x-cache']).toBe('MISS');

        const roiRes = await request(app)
          .get('/api/reports/roi')
          .set('Authorization', `Bearer ${roleUsers.financial_analyst.token}`);

        expect(roiRes.status).toBe(200);
        expect(roiRes.body.success).toBe(true);
        expect(roiRes.headers['x-cache']).toBe('MISS');

        const regNumber = buildUniqueRegNumber('CACHE-DISCONN');
        const createRes = await request(app)
          .post('/api/vehicles')
          .set('Authorization', `Bearer ${roleUsers.fleet_manager.token}`)
          .send({
            reg_number: regNumber,
            name: 'Disconnected Redis Test Van',
            type: 'van',
            max_capacity: 750,
            odometer: 500,
            acquisition_cost: 38000,
          });

        if (createRes.body?.data?.id) {
          createdVehicleIds.push(createRes.body.data.id);
        }

        expect(createRes.status).toBe(201);
        expect(createRes.body.success).toBe(true);
      } finally {
        if (hasTestRedis) {
          await connectTestRedis();
        }
      }
    });
  });
});
