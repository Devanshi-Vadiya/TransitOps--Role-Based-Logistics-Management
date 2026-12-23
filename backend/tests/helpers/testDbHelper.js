const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { prisma } = require('../../src/config/db');

let emailSeq = 0;
let regSeq = 0;

const SENSITIVE_PASSWORD_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'hashedpassword',
  'pass_hash',
]);

const buildUniqueTestEmail = (prefix = 'auth-test') => {
  emailSeq += 1;
  return `${prefix}-${Date.now()}-${process.pid}-${emailSeq}@example.com`;
};

const buildUniqueRegNumber = (prefix = 'TST') => {
  regSeq += 1;
  return `${prefix}-${Date.now()}-${process.pid}-${regSeq}`;
};

const signTestToken = (user, { secret = process.env.JWT_SECRET, expiresIn = '1h' } = {}) => {
  return jwt.sign(
    { userId: user.id, role: user.role },
    secret,
    { expiresIn }
  );
};

const createTestUser = async ({
  role = 'driver',
  name,
  email,
  password = 'TestPassword123!',
  trackedEmails,
} = {}) => {
  const normalizedEmail = (email || buildUniqueTestEmail(`rbac-${role}`)).trim().toLowerCase();
  const displayName = (name || `Test ${role}`).trim();
  const passwordHash = await bcrypt.hash(password, 10);

  if (Array.isArray(trackedEmails)) {
    trackedEmails.push(normalizedEmail);
  }

  const user = await prisma.user.create({
    data: {
      name: displayName,
      email: normalizedEmail,
      password_hash: passwordHash,
      role,
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
    },
  });

  return {
    user,
    token: signTestToken(user),
  };
};

const createRoleTestUsers = async (trackedEmails) => {
  const roles = ['fleet_manager', 'driver', 'safety_officer', 'financial_analyst'];
  const entries = await Promise.all(
    roles.map(async (role) => [role, await createTestUser({ role, trackedEmails })])
  );
  return Object.fromEntries(entries);
};

const cleanupTestUsersByEmails = async (emails) => {
  if (!Array.isArray(emails) || emails.length === 0) {
    return;
  }

  const normalized = [...new Set(emails.map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
  if (normalized.length === 0) {
    return;
  }

  await prisma.user.deleteMany({
    where: {
      email: { in: normalized },
    },
  });
};

const cleanupTestVehiclesByIds = async (vehicleIds) => {
  if (!Array.isArray(vehicleIds) || vehicleIds.length === 0) {
    return;
  }

  const ids = [...new Set(vehicleIds.map((id) => Number(id)).filter(Number.isInteger))];
  if (ids.length === 0) {
    return;
  }

  await prisma.fuelLog.deleteMany({ where: { vehicle_id: { in: ids } } });
  await prisma.expense.deleteMany({ where: { vehicle_id: { in: ids } } });
  await prisma.maintenanceLog.deleteMany({ where: { vehicle_id: { in: ids } } });
  await prisma.trip.deleteMany({ where: { vehicle_id: { in: ids } } });
  await prisma.vehicle.deleteMany({ where: { id: { in: ids } } });
};

const cleanupTestDriversByIds = async (driverIds) => {
  if (!Array.isArray(driverIds) || driverIds.length === 0) {
    return;
  }

  const ids = [...new Set(driverIds.map((id) => Number(id)).filter(Number.isInteger))];
  if (ids.length === 0) {
    return;
  }

  await prisma.trip.deleteMany({ where: { driver_id: { in: ids } } });
  await prisma.driver.deleteMany({ where: { id: { in: ids } } });
};

const assertNoSensitivePasswordFields = (value, currentPath = 'body') => {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      assertNoSensitivePasswordFields(item, `${currentPath}[${index}]`);
    });
    return;
  }

  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) {
      if (SENSITIVE_PASSWORD_KEYS.has(key.toLowerCase())) {
        throw new Error(`Sensitive password field "${key}" exposed at "${currentPath}.${key}"`);
      }
      assertNoSensitivePasswordFields(nested, `${currentPath}.${key}`);
    }
  }
};

module.exports = {
  buildUniqueTestEmail,
  buildUniqueRegNumber,
  signTestToken,
  createTestUser,
  createRoleTestUsers,
  cleanupTestUsersByEmails,
  cleanupTestVehiclesByIds,
  cleanupTestDriversByIds,
  assertNoSensitivePasswordFields,
};
