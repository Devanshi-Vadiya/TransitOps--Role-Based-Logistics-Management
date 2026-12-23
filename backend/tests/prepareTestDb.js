const { spawnSync } = require('child_process');
const path = require('path');
const { validateAndConfigureTestEnv } = require('./setupEnv');

// Validates TEST_DATABASE_URL strictly before running prisma db push
const { databaseUrl } = validateAndConfigureTestEnv();

const backendRoot = path.resolve(__dirname, '..');
const prismaCli = require.resolve('prisma', { paths: [backendRoot] });

const result = spawnSync(process.execPath, [prismaCli, 'db', 'push'], {
  cwd: backendRoot,
  env: {
    ...process.env,
    DATABASE_URL: databaseUrl,
  },
  stdio: 'inherit',
});

if (result.error) {
  console.error('Failed to invoke Prisma CLI:', result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);
