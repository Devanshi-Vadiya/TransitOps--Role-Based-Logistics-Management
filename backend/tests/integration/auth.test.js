const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../../src/app');
const { prisma } = require('../../src/config/db');
const {
  buildUniqueTestEmail,
  cleanupTestUsersByEmails,
  assertNoSensitivePasswordFields,
} = require('../helpers/testDbHelper');

describe('Authentication Integration Tests', () => {
  const createdEmails = [];

  const registerTestEmail = (prefix) => {
    const email = buildUniqueTestEmail(prefix);
    createdEmails.push(email);
    return email;
  };

  beforeAll(async () => {
    await prisma.$queryRaw`SELECT 1`;
  });

  afterEach(async () => {
    await cleanupTestUsersByEmails(createdEmails);
    createdEmails.length = 0;
  });

  describe('POST /api/auth/signup', () => {
    test('registers a new user with valid data, persists in DB, and returns a valid JWT', async () => {
      const email = registerTestEmail('signup-valid');
      const password = 'StrongPassword123!';

      const res = await request(app)
        .post('/api/auth/signup')
        .send({
          name: '  Test Driver  ',
          email: `  ${email.toUpperCase()}  `,
          password,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual({
        token: expect.any(String),
        user: {
          id: expect.any(Number),
          name: 'Test Driver',
          email,
          role: 'driver',
        },
      });

      const decoded = jwt.verify(res.body.data.token, process.env.JWT_SECRET);
      expect(decoded.userId).toBe(res.body.data.user.id);
      expect(decoded.role).toBe('driver');

      const dbUser = await prisma.user.findUnique({ where: { email } });
      expect(dbUser).not.toBeNull();
      expect(dbUser.name).toBe('Test Driver');
      expect(dbUser.role).toBe('driver');
      expect(dbUser.password_hash).not.toBe(password);
      expect(await bcrypt.compare(password, dbUser.password_hash)).toBe(true);

      assertNoSensitivePasswordFields(res.body);
      expect(res.text).not.toContain(dbUser.password_hash);
      expect(res.text).not.toContain(password);
    });

    test('rejects duplicate email registration without creating a second user', async () => {
      const email = registerTestEmail('signup-dup');
      const password = 'Password123!';

      const firstRes = await request(app).post('/api/auth/signup').send({
        name: 'First User',
        email,
        password,
      });
      expect(firstRes.status).toBe(201);

      const dupRes = await request(app).post('/api/auth/signup').send({
        name: 'Second User',
        email: email.toUpperCase(),
        password,
      });

      expect(dupRes.status).toBe(409);
      expect(dupRes.body).toEqual({
        success: false,
        message: 'Email already exists',
        code: 'EMAIL_EXISTS',
      });

      const count = await prisma.user.count({ where: { email } });
      expect(count).toBe(1);
    });

    test.each([
      ['missing name', { email: 'missing-name@example.com', password: 'Password123!' }],
      ['blank name', { name: '   ', email: 'blank-name@example.com', password: 'Password123!' }],
      ['missing email', { name: 'No Email', password: 'Password123!' }],
      ['missing password', { name: 'No Password', email: 'no-pass@example.com' }],
      ['empty payload', {}],
    ])('rejects signup with missing required fields (%s)', async (_label, payload) => {
      const res = await request(app).post('/api/auth/signup').send(payload);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe('MISSING_FIELDS');
    });

    test.each(['not-an-email', 'missing-domain@', '@missing-local.com', 'spaces in@email.com'])(
      'rejects signup with malformed email (%s)',
      async (badEmail) => {
        const res = await request(app).post('/api/auth/signup').send({
          name: 'Bad Email User',
          email: badEmail,
          password: 'Password123!',
        });

        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
        expect(res.body.code).toBe('INVALID_EMAIL');

        const dbUser = await prisma.user.findUnique({ where: { email: badEmail.trim().toLowerCase() } });
        expect(dbUser).toBeNull();
      }
    );

    test('rejects signup with too-short password and non-string password', async () => {
      const shortEmail = registerTestEmail('short-pw');
      const shortRes = await request(app).post('/api/auth/signup').send({
        name: 'Short PW',
        email: shortEmail,
        password: '12345',
      });

      expect(shortRes.status).toBe(400);
      expect(shortRes.body.success).toBe(false);
      expect(shortRes.body.code).toBe('INVALID_PASSWORD');
      expect(await prisma.user.findUnique({ where: { email: shortEmail } })).toBeNull();

      const nonStringEmail = registerTestEmail('nonstring-pw');
      const typeRes = await request(app).post('/api/auth/signup').send({
        name: 'Non String PW',
        email: nonStringEmail,
        password: { bad: 'object' },
      });

      expect(typeRes.status).toBe(400);
      expect(typeRes.body.success).toBe(false);
      expect(typeRes.body.code).toBe('MISSING_FIELDS');
      expect(await prisma.user.findUnique({ where: { email: nonStringEmail } })).toBeNull();
    });

    test('assigns safe server-default driver role when role is omitted', async () => {
      const email = registerTestEmail('default-role');

      const res = await request(app).post('/api/auth/signup').send({
        name: 'Default Role User',
        email,
        password: 'Password123!',
      });

      expect(res.status).toBe(201);
      expect(res.body.data.user.role).toBe('driver');

      const decoded = jwt.verify(res.body.data.token, process.env.JWT_SECRET);
      expect(decoded.role).toBe('driver');

      const dbUser = await prisma.user.findUnique({ where: { email } });
      expect(dbUser.role).toBe('driver');
    });
  });

  describe('Privilege escalation prevention on signup', () => {
    test.each(['admin', 'fleet_manager', 'safety_officer', 'financial_analyst'])(
      'prevents user-supplied role "%s" from creating a privileged account',
      async (attemptedRole) => {
        const email = registerTestEmail(`privesc-${attemptedRole}`);

        const res = await request(app).post('/api/auth/signup').send({
          name: 'Privilege Probe',
          email,
          password: 'Password123!',
          role: attemptedRole,
        });

        expect(res.status).toBe(201);
        expect(res.body.data.user.role).toBe('driver');
        expect(res.body.data.user.role).not.toBe(attemptedRole);

        const decoded = jwt.verify(res.body.data.token, process.env.JWT_SECRET);
        expect(decoded.role).toBe('driver');

        const dbUser = await prisma.user.findUnique({ where: { email } });
        expect(dbUser).not.toBeNull();
        expect(dbUser.role).toBe('driver');

        assertNoSensitivePasswordFields(res.body);
        expect(res.text).not.toContain(dbUser.password_hash);
      }
    );
  });

  describe('POST /api/auth/login & password hash protection', () => {
    test('authenticates valid user, returns JWT and user info, and never exposes password hash', async () => {
      const email = registerTestEmail('login-ok');
      const password = 'LoginSecret123!';

      const signupRes = await request(app).post('/api/auth/signup').send({
        name: 'Login User',
        email,
        password,
      });
      expect(signupRes.status).toBe(201);

      const dbUser = await prisma.user.findUnique({ where: { email } });

      const loginRes = await request(app).post('/api/auth/login').send({
        email: `  ${email.toUpperCase()}  `,
        password,
      });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.success).toBe(true);
      expect(loginRes.body.data).toEqual({
        token: expect.any(String),
        user: {
          id: dbUser.id,
          name: 'Login User',
          email,
          role: 'driver',
        },
      });

      const decoded = jwt.verify(loginRes.body.data.token, process.env.JWT_SECRET);
      expect(decoded.userId).toBe(dbUser.id);
      expect(decoded.role).toBe('driver');

      assertNoSensitivePasswordFields(loginRes.body);
      expect(loginRes.text).not.toContain(dbUser.password_hash);
      expect(loginRes.text).not.toContain(password);

      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${loginRes.body.data.token}`);

      expect(meRes.status).toBe(200);
      expect(meRes.body.data.user).toEqual({
        id: dbUser.id,
        name: 'Login User',
        email,
        role: 'driver',
      });
      assertNoSensitivePasswordFields(meRes.body);
      expect(meRes.text).not.toContain(dbUser.password_hash);
    });

    test('rejects incorrect password with generic 401 and no token', async () => {
      const email = registerTestEmail('login-wrong-pw');
      await request(app).post('/api/auth/signup').send({
        name: 'Wrong PW User',
        email,
        password: 'CorrectPassword123!',
      });

      const wrongPwRes = await request(app).post('/api/auth/login').send({
        email,
        password: 'WrongPassword123!',
      });

      expect(wrongPwRes.status).toBe(401);
      expect(wrongPwRes.body).toEqual({
        success: false,
        message: 'Invalid credentials',
        code: 'INVALID_CREDENTIALS',
      });
      expect(wrongPwRes.body.data).toBeUndefined();
    });

    test('rejects non-existent email with identical generic 401 error (prevents enumeration)', async () => {
      const existingEmail = registerTestEmail('enum-check');
      await request(app).post('/api/auth/signup').send({
        name: 'Enum Check',
        email: existingEmail,
        password: 'CorrectPassword123!',
      });

      const wrongPwRes = await request(app).post('/api/auth/login').send({
        email: existingEmail,
        password: 'WrongPassword123!',
      });

      const missingUserRes = await request(app).post('/api/auth/login').send({
        email: buildUniqueTestEmail('nonexistent'),
        password: 'WrongPassword123!',
      });

      expect(missingUserRes.status).toBe(401);
      expect(missingUserRes.body).toEqual(wrongPwRes.body);
      expect(missingUserRes.body).toEqual({
        success: false,
        message: 'Invalid credentials',
        code: 'INVALID_CREDENTIALS',
      });
    });

    test.each([
      ['missing email', { password: 'Password123!' }, 'MISSING_FIELDS'],
      ['missing password', { email: 'user@example.com' }, 'MISSING_FIELDS'],
      ['empty body', {}, 'MISSING_FIELDS'],
      ['non-string email', { email: 12345, password: 'Password123!' }, 'MISSING_FIELDS'],
      ['malformed email', { email: 'not-an-email', password: 'Password123!' }, 'INVALID_EMAIL'],
    ])('rejects login with invalid input (%s)', async (_label, payload, expectedCode) => {
      const res = await request(app).post('/api/auth/login').send(payload);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.code).toBe(expectedCode);
      expect(res.body.data).toBeUndefined();
    });
  });
});
