const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);

const prisma = new PrismaClient({ adapter });

let disconnectPromise = null;

const connectDB = async () => {
  try {
    await prisma.$connect();
    console.log('✅ PostgreSQL connected successfully via Prisma');
    return true;
  } catch (error) {
    console.error('⚠️ Database connection notice:', error.message);
    console.log('ℹ️ Server will continue running for health and settings endpoints.');
    return false;
  }
};

const disconnectDB = async () => {
  if (disconnectPromise) {
    return disconnectPromise;
  }

  disconnectPromise = (async () => {
    let firstError = null;

    try {
      await prisma.$disconnect();
    } catch (error) {
      firstError = error;
    }

    try {
      if (!pool.ended && !pool.ending) {
        await pool.end();
      }
    } catch (error) {
      if (!firstError) {
        firstError = error;
      }
    }

    if (firstError) {
      throw firstError;
    }
  })();

  return disconnectPromise;
};

module.exports = { prisma, pool, connectDB, disconnectDB };
