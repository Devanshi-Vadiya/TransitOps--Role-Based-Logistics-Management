const request = require('supertest');
const app = require('../../src/app');
const { prisma } = require('../../src/config/db');
const {
  buildUniqueRegNumber,
  signTestToken,
  createTestUser,
  createRoleTestUsers,
  cleanupTestUsersByEmails,
  cleanupTestVehiclesByIds,
  cleanupTestDriversByIds,
} = require('../helpers/testDbHelper');

/**
 * Known authorization follow-ups identified in Phase 3.5 audit (tested as currently implemented):
 * - backend/src/middleware/rbac.js is an unused pass-through skeleton.
 * - /api/reports/export allows fleet_manager even though /api/reports/{roi,operational-cost} restrict to financial_analyst.
 * - Trip mutations and fuel-log creation do not enforce driver-to-resource ownership beyond route-level role checks.
 * - auth.js uses case-sensitive startsWith('Bearer') without a trailing space.
 */
describe('JWT Authentication & RBAC Integration Tests', () => {
  const persistentEmails = [];
  const ephemeralEmails = [];
  const createdVehicleIds = [];
  const createdDriverIds = [];
  let roleUsers;

  beforeAll(async () => {
    await prisma.$queryRaw`SELECT 1`;
    roleUsers = await createRoleTestUsers(persistentEmails);
  });

  afterEach(async () => {
    await cleanupTestVehiclesByIds(createdVehicleIds);
    createdVehicleIds.length = 0;

    await cleanupTestDriversByIds(createdDriverIds);
    createdDriverIds.length = 0;

    await cleanupTestUsersByEmails(ephemeralEmails);
    ephemeralEmails.length = 0;
  });

  afterAll(async () => {
    await cleanupTestUsersByEmails(persistentEmails);
    persistentEmails.length = 0;
  });

  describe('JWT Authentication (Protected Routes)', () => {
    test.each(['/api/auth/me', '/api/vehicles'])(
      'rejects missing Authorization header on %s with 401 UNAUTHORIZED',
      async (endpoint) => {
        const res = await request(app).get(endpoint);

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          success: false,
          message: 'Not authorized',
          code: 'UNAUTHORIZED',
        });
      }
    );

    test.each([
      ['Basic authorization scheme', 'Basic dXNlcjpwYXNz', 'UNAUTHORIZED'],
      ['bare Bearer keyword', 'Bearer', 'UNAUTHORIZED'],
      ['empty Bearer token', 'Bearer ', 'UNAUTHORIZED'],
      ['lowercase bearer scheme (case-sensitive quirk)', 'bearer some.jwt.token', 'UNAUTHORIZED'],
      ['malformed JWT', 'Bearer not.a.valid.jwt', 'INVALID_TOKEN'],
      ['non-space BearerToken prefix with invalid token (startsWith quirk)', 'BearerToken invalid.jwt.token', 'INVALID_TOKEN'],
    ])(
      'rejects %s on /api/auth/me with 401',
      async (_label, authHeader, expectedCode) => {
        const res = await request(app)
          .get('/api/auth/me')
          .set('Authorization', authHeader);

        expect(res.status).toBe(401);
        expect(res.body.success).toBe(false);
        expect(res.body.code).toBe(expectedCode);
      }
    );

    test('rejects JWT signed with wrong secret on /api/vehicles with 401 INVALID_TOKEN', async () => {
      const forgedToken = signTestToken(roleUsers.driver.user, {
        secret: 'wrong-signing-secret',
      });

      const res = await request(app)
        .get('/api/vehicles')
        .set('Authorization', `Bearer ${forgedToken}`);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        success: false,
        message: 'Invalid token',
        code: 'INVALID_TOKEN',
      });
    });

    test('rejects expired JWT on /api/auth/me with 401 INVALID_TOKEN', async () => {
      const expiredToken = signTestToken(roleUsers.driver.user, {
        expiresIn: -10,
      });

      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${expiredToken}`);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        success: false,
        message: 'Invalid token',
        code: 'INVALID_TOKEN',
      });
    });

    test('rejects valid JWT belonging to a deleted user with 401 UNAUTHORIZED', async () => {
      const deletedUser = await createTestUser({
        role: 'driver',
        trackedEmails: ephemeralEmails,
      });

      await prisma.user.delete({ where: { id: deletedUser.user.id } });

      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${deletedUser.token}`);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        success: false,
        message: 'User not found',
        code: 'UNAUTHORIZED',
      });
    });

    test('accepts valid JWT on /api/auth/me and /api/vehicles', async () => {
      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${roleUsers.driver.token}`);

      expect(meRes.status).toBe(200);
      expect(meRes.body).toEqual({
        success: true,
        data: {
          user: roleUsers.driver.user,
        },
      });

      const vehiclesRes = await request(app)
        .get('/api/vehicles')
        .set('Authorization', `Bearer ${roleUsers.driver.token}`);

      expect(vehiclesRes.status).toBe(200);
      expect(vehiclesRes.body.success).toBe(true);
      expect(Array.isArray(vehiclesRes.body.data)).toBe(true);
    });
  });

  describe('RBAC Matrix Across All Four Roles', () => {
    describe('All-role authenticated endpoints', () => {
      test.each(['fleet_manager', 'driver', 'safety_officer', 'financial_analyst'])(
        '%s can read dashboard KPIs, vehicles, drivers, trips, and settings',
        async (role) => {
          const token = roleUsers[role].token;

          const [kpisRes, vehiclesRes, driversRes, tripsRes, settingsRes] = await Promise.all([
            request(app).get('/api/dashboard/kpis').set('Authorization', `Bearer ${token}`),
            request(app).get('/api/vehicles').set('Authorization', `Bearer ${token}`),
            request(app).get('/api/drivers').set('Authorization', `Bearer ${token}`),
            request(app).get('/api/trips').set('Authorization', `Bearer ${token}`),
            request(app).get('/api/settings').set('Authorization', `Bearer ${token}`),
          ]);

          expect(kpisRes.status).toBe(200);
          expect(kpisRes.body.success).toBe(true);
          expect(vehiclesRes.status).toBe(200);
          expect(Array.isArray(vehiclesRes.body.data)).toBe(true);
          expect(driversRes.status).toBe(200);
          expect(Array.isArray(driversRes.body.data)).toBe(true);
          expect(tripsRes.status).toBe(200);
          expect(Array.isArray(tripsRes.body.data)).toBe(true);
          expect(settingsRes.status).toBe(200);
          expect(settingsRes.body.success).toBe(true);
        }
      );

      test.each([
        '/api/dashboard/kpis',
        '/api/drivers',
        '/api/trips',
        '/api/settings',
      ])('unauthenticated request to %s returns 401', async (endpoint) => {
        const res = await request(app).get(endpoint);
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('UNAUTHORIZED');
      });
    });

    describe('Fleet-manager-only write endpoints', () => {
      test('POST /api/vehicles returns 401 unauthenticated, 403 for non-managers, and 201 for fleet_manager', async () => {
        const unauthRes = await request(app).post('/api/vehicles').send({});
        expect(unauthRes.status).toBe(401);

        for (const role of ['driver', 'safety_officer', 'financial_analyst']) {
          const forbiddenRes = await request(app)
            .post('/api/vehicles')
            .set('Authorization', `Bearer ${roleUsers[role].token}`)
            .send({});

          expect(forbiddenRes.status).toBe(403);
          expect(forbiddenRes.body.code).toBe('FORBIDDEN');
        }

        const regNumber = buildUniqueRegNumber('RBAC-VEH');
        const createdRes = await request(app)
          .post('/api/vehicles')
          .set('Authorization', `Bearer ${roleUsers.fleet_manager.token}`)
          .send({
            reg_number: regNumber,
            name: 'RBAC Test Van',
            type: 'van',
            max_capacity: 800,
            odometer: 1000,
            acquisition_cost: 50000,
          });

        if (createdRes.body?.data?.id) {
          createdVehicleIds.push(createdRes.body.data.id);
        }

        expect(createdRes.status).toBe(201);
        expect(createdRes.body.success).toBe(true);
        expect(createdRes.body.data.reg_number).toBe(regNumber);
      });

      test('PUT /api/settings returns 401 unauthenticated and 403 for non-managers', async () => {
        const unauthRes = await request(app).put('/api/settings').send({ companyName: 'Test' });
        expect(unauthRes.status).toBe(401);

        for (const role of ['driver', 'safety_officer', 'financial_analyst']) {
          const res = await request(app)
            .put('/api/settings')
            .set('Authorization', `Bearer ${roleUsers[role].token}`)
            .send({ companyName: 'Unauthorized Change' });

          expect(res.status).toBe(403);
          expect(res.body.code).toBe('FORBIDDEN');
        }
      });

      test('DELETE /api/trips/:id returns 401 unauthenticated, 403 for non-managers, and passes RBAC for fleet_manager', async () => {
        const unauthRes = await request(app).delete('/api/trips/999999');
        expect(unauthRes.status).toBe(401);

        for (const role of ['driver', 'safety_officer', 'financial_analyst']) {
          const res = await request(app)
            .delete('/api/trips/999999')
            .set('Authorization', `Bearer ${roleUsers[role].token}`);

          expect(res.status).toBe(403);
          expect(res.body.code).toBe('FORBIDDEN');
        }

        const managerRes = await request(app)
          .delete('/api/trips/999999')
          .set('Authorization', `Bearer ${roleUsers.fleet_manager.token}`);

        expect(managerRes.status).toBe(404);
        expect(managerRes.body.code).toBe('TRIP_NOT_FOUND');
      });
    });

    describe('Driver management & safety officer permissions', () => {
      test('POST /api/drivers allows fleet_manager (201) and blocks other roles (403)', async () => {
        const unauthRes = await request(app).post('/api/drivers').send({});
        expect(unauthRes.status).toBe(401);

        for (const role of ['driver', 'safety_officer', 'financial_analyst']) {
          const res = await request(app)
            .post('/api/drivers')
            .set('Authorization', `Bearer ${roleUsers[role].token}`)
            .send({});

          expect(res.status).toBe(403);
          expect(res.body.code).toBe('FORBIDDEN');
        }

        const licenseNumber = buildUniqueRegNumber('DL');
        const createdRes = await request(app)
          .post('/api/drivers')
          .set('Authorization', `Bearer ${roleUsers.fleet_manager.token}`)
          .send({
            name: 'RBAC Driver',
            license_number: licenseNumber,
            license_category: 'LMV',
            license_expiry: '2029-01-01T00:00:00.000Z',
            contact: '9999900001',
            safety_score: 90,
          });

        if (createdRes.body?.data?.id) {
          createdDriverIds.push(createdRes.body.data.id);
        }

        expect(createdRes.status).toBe(201);
        expect(createdRes.body.data.license_number).toBe(licenseNumber);
      });

      test('PATCH /api/drivers/:id/suspend allows safety_officer and fleet_manager, blocks driver and financial_analyst', async () => {
        const unauthRes = await request(app).patch('/api/drivers/1/suspend').send({ reason: 'Audit' });
        expect(unauthRes.status).toBe(401);

        for (const role of ['driver', 'financial_analyst']) {
          const res = await request(app)
            .patch('/api/drivers/1/suspend')
            .set('Authorization', `Bearer ${roleUsers[role].token}`)
            .send({ reason: 'Audit' });

          expect(res.status).toBe(403);
          expect(res.body.code).toBe('FORBIDDEN');
        }

        const driverRecord = await prisma.driver.create({
          data: {
            name: 'Suspend Target',
            license_number: buildUniqueRegNumber('DL-SUSP'),
            license_category: 'LMV',
            license_expiry: new Date('2029-01-01T00:00:00.000Z'),
            contact: '9999900002',
            safety_score: 85,
          },
        });
        createdDriverIds.push(driverRecord.id);

        const safetyRes = await request(app)
          .patch(`/api/drivers/${driverRecord.id}/suspend`)
          .set('Authorization', `Bearer ${roleUsers.safety_officer.token}`)
          .send({ reason: 'Safety compliance review' });

        expect(safetyRes.status).toBe(200);
        expect(safetyRes.body.data.status).toBe('suspended');
      });
    });

    describe('Maintenance permissions', () => {
      test('GET /api/maintenance returns 401 unauthenticated, 403 for driver, and 200 for fleet_manager, safety_officer, financial_analyst', async () => {
        const unauthRes = await request(app).get('/api/maintenance');
        expect(unauthRes.status).toBe(401);

        const driverRes = await request(app)
          .get('/api/maintenance')
          .set('Authorization', `Bearer ${roleUsers.driver.token}`);
        expect(driverRes.status).toBe(403);
        expect(driverRes.body.code).toBe('FORBIDDEN');

        for (const role of ['fleet_manager', 'safety_officer', 'financial_analyst']) {
          const res = await request(app)
            .get('/api/maintenance')
            .set('Authorization', `Bearer ${roleUsers[role].token}`);

          expect(res.status).toBe(200);
          expect(res.body.success).toBe(true);
          expect(Array.isArray(res.body.data)).toBe(true);
        }
      });

      test('POST /api/maintenance blocks driver and financial_analyst with 403, allows safety_officer to reach validation', async () => {
        const unauthRes = await request(app).post('/api/maintenance').send({});
        expect(unauthRes.status).toBe(401);

        for (const role of ['driver', 'financial_analyst']) {
          const res = await request(app)
            .post('/api/maintenance')
            .set('Authorization', `Bearer ${roleUsers[role].token}`)
            .send({});

          expect(res.status).toBe(403);
          expect(res.body.code).toBe('FORBIDDEN');
        }

        const safetyRes = await request(app)
          .post('/api/maintenance')
          .set('Authorization', `Bearer ${roleUsers.safety_officer.token}`)
          .send({});

        expect(safetyRes.status).toBe(400);
        expect(safetyRes.body.code).toBe('MISSING_FIELDS');
      });
    });

    describe('Fuel log & expense permissions', () => {
      test('GET /api/fuel-logs allows fleet_manager and financial_analyst (200), blocks driver and safety_officer (403)', async () => {
        const unauthRes = await request(app).get('/api/fuel-logs');
        expect(unauthRes.status).toBe(401);

        for (const role of ['driver', 'safety_officer']) {
          const res = await request(app)
            .get('/api/fuel-logs')
            .set('Authorization', `Bearer ${roleUsers[role].token}`);

          expect(res.status).toBe(403);
          expect(res.body.code).toBe('FORBIDDEN');
        }

        for (const role of ['fleet_manager', 'financial_analyst']) {
          const res = await request(app)
            .get('/api/fuel-logs')
            .set('Authorization', `Bearer ${roleUsers[role].token}`);

          expect(res.status).toBe(200);
          expect(Array.isArray(res.body.data)).toBe(true);
        }
      });

      test('POST /api/fuel-logs blocks safety_officer and financial_analyst (403), allows driver and fleet_manager (201)', async () => {
        const unauthRes = await request(app).post('/api/fuel-logs').send({});
        expect(unauthRes.status).toBe(401);

        for (const role of ['safety_officer', 'financial_analyst']) {
          const res = await request(app)
            .post('/api/fuel-logs')
            .set('Authorization', `Bearer ${roleUsers[role].token}`)
            .send({});

          expect(res.status).toBe(403);
          expect(res.body.code).toBe('FORBIDDEN');
        }

        const vehicle = await prisma.vehicle.create({
          data: {
            reg_number: buildUniqueRegNumber('RBAC-FUEL'),
            name: 'Fuel Test Vehicle',
            type: 'van',
            max_capacity: 500,
            odometer: 100,
            acquisition_cost: 10000,
          },
        });
        createdVehicleIds.push(vehicle.id);

        const driverRes = await request(app)
          .post('/api/fuel-logs')
          .set('Authorization', `Bearer ${roleUsers.driver.token}`)
          .send({
            vehicle_id: vehicle.id,
            liters: 25,
            cost: 45,
          });

        expect(driverRes.status).toBe(201);
        expect(driverRes.body.data.vehicle_id).toBe(vehicle.id);
      });

      test('GET and POST /api/expenses allow fleet_manager and financial_analyst, block driver and safety_officer (403)', async () => {
        const unauthGet = await request(app).get('/api/expenses');
        expect(unauthGet.status).toBe(401);

        const unauthPost = await request(app).post('/api/expenses').send({});
        expect(unauthPost.status).toBe(401);

        for (const role of ['driver', 'safety_officer']) {
          const getRes = await request(app)
            .get('/api/expenses')
            .set('Authorization', `Bearer ${roleUsers[role].token}`);
          expect(getRes.status).toBe(403);

          const postRes = await request(app)
            .post('/api/expenses')
            .set('Authorization', `Bearer ${roleUsers[role].token}`)
            .send({});
          expect(postRes.status).toBe(403);
        }

        const vehicle = await prisma.vehicle.create({
          data: {
            reg_number: buildUniqueRegNumber('RBAC-EXP'),
            name: 'Expense Test Vehicle',
            type: 'truck',
            max_capacity: 2000,
            odometer: 500,
            acquisition_cost: 25000,
          },
        });
        createdVehicleIds.push(vehicle.id);

        for (const role of ['fleet_manager', 'financial_analyst']) {
          const getRes = await request(app)
            .get('/api/expenses')
            .set('Authorization', `Bearer ${roleUsers[role].token}`);
          expect(getRes.status).toBe(200);
          expect(Array.isArray(getRes.body.data)).toBe(true);

          const postRes = await request(app)
            .post('/api/expenses')
            .set('Authorization', `Bearer ${roleUsers[role].token}`)
            .send({
              vehicle_id: vehicle.id,
              type: 'tolls',
              amount: 120,
            });
          expect(postRes.status).toBe(201);
          expect(postRes.body.data.vehicle_id).toBe(vehicle.id);
        }
      });
    });

    describe('Reports permissions', () => {
      test('GET /api/reports/fuel-efficiency allows fleet_manager and financial_analyst (200), blocks driver and safety_officer (403)', async () => {
        const unauthRes = await request(app).get('/api/reports/fuel-efficiency');
        expect(unauthRes.status).toBe(401);

        for (const role of ['driver', 'safety_officer']) {
          const res = await request(app)
            .get('/api/reports/fuel-efficiency')
            .set('Authorization', `Bearer ${roleUsers[role].token}`);
          expect(res.status).toBe(403);
        }

        for (const role of ['fleet_manager', 'financial_analyst']) {
          const res = await request(app)
            .get('/api/reports/fuel-efficiency')
            .set('Authorization', `Bearer ${roleUsers[role].token}`);
          expect(res.status).toBe(200);
          expect(Array.isArray(res.body.data)).toBe(true);
        }
      });

      test.each(['/api/reports/roi', '/api/reports/operational-cost'])(
        '%s allows financial_analyst ONLY (200) and blocks fleet_manager, driver, and safety_officer (403)',
        async (endpoint) => {
          const unauthRes = await request(app).get(endpoint);
          expect(unauthRes.status).toBe(401);

          for (const role of ['fleet_manager', 'driver', 'safety_officer']) {
            const res = await request(app)
              .get(endpoint)
              .set('Authorization', `Bearer ${roleUsers[role].token}`);

            expect(res.status).toBe(403);
            expect(res.body.code).toBe('FORBIDDEN');
          }

          const analystRes = await request(app)
            .get(endpoint)
            .set('Authorization', `Bearer ${roleUsers.financial_analyst.token}`);

          expect(analystRes.status).toBe(200);
          expect(analystRes.body.success).toBe(true);
          expect(Array.isArray(analystRes.body.data)).toBe(true);
        }
      );
    });

    describe('AI endpoint permissions', () => {
      test('GET /api/ai/predictive-maintenance/:vehicleId allows fleet_manager and safety_officer (200), blocks driver and financial_analyst (403)', async () => {
        const unauthRes = await request(app).get('/api/ai/predictive-maintenance/999999');
        expect(unauthRes.status).toBe(401);

        for (const role of ['driver', 'financial_analyst']) {
          const res = await request(app)
            .get('/api/ai/predictive-maintenance/999999')
            .set('Authorization', `Bearer ${roleUsers[role].token}`);
          expect(res.status).toBe(403);
          expect(res.body.code).toBe('FORBIDDEN');
        }

        for (const role of ['fleet_manager', 'safety_officer']) {
          const res = await request(app)
            .get('/api/ai/predictive-maintenance/999999')
            .set('Authorization', `Bearer ${roleUsers[role].token}`);
          expect(res.status).toBe(200);
          expect(res.body.success).toBe(true);
          expect(res.body.data).toEqual(
            expect.objectContaining({
              riskPercent: 0,
              recommendation: 'Vehicle not found',
            })
          );
        }
      });

      test('GET /api/ai/fuel-anomalies allows fleet_manager and financial_analyst (200), blocks driver and safety_officer (403)', async () => {
        const unauthRes = await request(app).get('/api/ai/fuel-anomalies');
        expect(unauthRes.status).toBe(401);

        for (const role of ['driver', 'safety_officer']) {
          const res = await request(app)
            .get('/api/ai/fuel-anomalies')
            .set('Authorization', `Bearer ${roleUsers[role].token}`);
          expect(res.status).toBe(403);
          expect(res.body.code).toBe('FORBIDDEN');
        }

        for (const role of ['fleet_manager', 'financial_analyst']) {
          const res = await request(app)
            .get('/api/ai/fuel-anomalies')
            .set('Authorization', `Bearer ${roleUsers[role].token}`);
          expect(res.status).toBe(200);
          expect(res.body.success).toBe(true);
          expect(Array.isArray(res.body.data)).toBe(true);
        }
      });
    });
  });
});
