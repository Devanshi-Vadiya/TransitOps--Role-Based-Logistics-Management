const { prisma } = require('../../src/config/db');

let emailSeq = 0;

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
  cleanupTestUsersByEmails,
  assertNoSensitivePasswordFields,
};
