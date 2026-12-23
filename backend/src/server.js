const app = require('./app');
const { connectDB } = require('./config/db');
const { connectRedis, disconnectRedis } = require('./lib/redis');

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    // Connect to DB and Redis (Redis fails open if unavailable)
    await connectDB();
    await connectRedis();

    // Then start server
    const server = app.listen(PORT, () => {
      console.log(`🚀 Server running on port ${PORT}`);
      console.log(`🏥 Health check: http://localhost:${PORT}/health`);
      console.log(`⚙️ Settings endpoint: http://localhost:${PORT}/api/settings`);
    });

    const shutdown = async () => {
      await disconnectRedis();
      server.close(() => process.exit(0));
    };

    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
};

startServer();
