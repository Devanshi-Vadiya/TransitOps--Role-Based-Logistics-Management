const { getRedisClient } = require('../lib/redis');

/**
 * Creates a Redis-backed fixed-window IP rate limiter that fails open if Redis is unavailable.
 */
const createRateLimiter = ({
  windowSeconds = 15 * 60,
  maxAttempts = 5,
  keyPrefix = 'rl:login',
} = {}) => {
  return async (req, res, next) => {
    const client = getRedisClient();
    if (!client) {
      return next();
    }

    const clientIp =
      req.ip ||
      req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
      req.socket?.remoteAddress ||
      'unknown';
    const key = `${keyPrefix}:${clientIp}`;

    try {
      const count = await client.incr(key);
      if (count === 1) {
        await client.expire(key, windowSeconds);
      }

      let ttl = await client.ttl(key);
      if (ttl < 0) {
        await client.expire(key, windowSeconds);
        ttl = windowSeconds;
      }

      res.setHeader('X-RateLimit-Limit', String(maxAttempts));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxAttempts - count)));

      if (count > maxAttempts) {
        res.setHeader('Retry-After', String(ttl));
        return res.status(429).json({
          success: false,
          message: `Too many login attempts. Please try again in ${ttl} seconds.`,
          code: 'RATE_LIMITED',
        });
      }

      return next();
    } catch (err) {
      console.warn('[Redis] Rate limiter failed (failing open):', err.message);
      return next();
    }
  };
};

module.exports = { createRateLimiter };
