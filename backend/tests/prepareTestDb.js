const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { validateAndConfigureTestEnv } = require('./setupEnv');

// Validates TEST_DATABASE_URL strictly before running prisma db push
const { databaseUrl } = validateAndConfigureTestEnv();

const backendRoot = path.resolve(__dirname, '..');
const prismaPkgPath = require.resolve('prisma/package.json', { paths: [backendRoot] });
const prismaPkg = require(prismaPkgPath);
const binRelPath = typeof prismaPkg.bin === 'string' ? prismaPkg.bin : prismaPkg.bin?.prisma;

if (!binRelPath) {
  console.error('Could not resolve Prisma CLI binary path from prisma/package.json.');
  process.exit(1);
}

const prismaCli = path.resolve(path.dirname(prismaPkgPath), binRelPath);
if (!fs.existsSync(prismaCli)) {
  console.error('Resolved Prisma CLI binary does not exist.');
  process.exit(1);
}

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
