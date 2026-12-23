const request = require('supertest');
const app = require('../../src/app');

describe('Health Endpoints', () => {
  test('GET /health returns 200 and reports service, DB, and Redis status', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        success: true,
        status: 'ok',
        db: expect.stringMatching(/^(connected|disconnected)$/),
        redis: expect.stringMatching(/^(connected|disconnected|not_configured)$/),
        uptime: expect.any(Number),
        timestamp: expect.any(String),
        data: expect.objectContaining({
          message: 'TransitOps API is running!',
          status: 'online',
          dbStatus: expect.stringMatching(/^(connected|disconnected)$/),
          redisStatus: expect.stringMatching(/^(connected|disconnected|not_configured)$/),
        }),
      })
    );
    expect(res.body.db).toBe(res.body.data.dbStatus);
    expect(res.body.redis).toBe(res.body.data.redisStatus);
    expect(Number.isNaN(Date.parse(res.body.timestamp))).toBe(false);
  });

  test('GET /api/health returns 200 with matching payload structure', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        success: true,
        status: 'ok',
        db: expect.stringMatching(/^(connected|disconnected)$/),
        redis: expect.stringMatching(/^(connected|disconnected|not_configured)$/),
        uptime: expect.any(Number),
        timestamp: expect.any(String),
        data: expect.objectContaining({
          message: 'TransitOps API is running!',
          status: 'online',
          dbStatus: expect.stringMatching(/^(connected|disconnected)$/),
          redisStatus: expect.stringMatching(/^(connected|disconnected|not_configured)$/),
        }),
      })
    );
    expect(res.body.db).toBe(res.body.data.dbStatus);
    expect(res.body.redis).toBe(res.body.data.redisStatus);
    expect(Number.isNaN(Date.parse(res.body.timestamp))).toBe(false);
  });
});
