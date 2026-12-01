const { getRedisClient } = require('./redis');

const ANALYTICS_TTL_SECONDS = 60;

const ANALYTICS_CACHE_KEYS = {
  DASHBOARD_KPIS: 'analytics:dashboard:kpis',
  DASHBOARD_OVERDUE: 'analytics:dashboard:overdue',
  REPORT_FUEL_EFFICIENCY: 'analytics:reports:fuel-efficiency',
  REPORT_UTILIZATION: 'analytics:reports:utilization',
  REPORT_OPERATIONAL_COST: 'analytics:reports:operational-cost',
  REPORT_ROI: 'analytics:reports:roi',
};

const getCached = async (key) => {
  const client = getRedisClient();
  if (!client) {
    return null;
  }

  try {
    const raw = await client.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.warn(`[Redis] Cache read failed for "${key}" (failing open):`, err.message);
    return null;
  }
};

const setCached = async (key, value, ttlSeconds = ANALYTICS_TTL_SECONDS) => {
  const client = getRedisClient();
  if (!client) {
    return false;
  }

  try {
    await client.set(key, JSON.stringify(value), { EX: ttlSeconds });
    return true;
  } catch (err) {
    console.warn(`[Redis] Cache write failed for "${key}" (failing open):`, err.message);
    return false;
  }
};

/**
 * Wraps an analytics query with read-through Redis caching and sets X-Cache header.
 */
const fetchWithCache = async (res, key, fetcher, ttlSeconds = ANALYTICS_TTL_SECONDS) => {
  const cached = await getCached(key);
  if (cached !== null) {
    res.setHeader('X-Cache', 'HIT');
    return cached;
  }

  const fresh = await fetcher();
  await setCached(key, fresh, ttlSeconds);
  res.setHeader('X-Cache', 'MISS');
  return fresh;
};

/**
 * Invalidates all cached dashboard and report analytics keys after underlying writes.
 */
const invalidateAnalyticsCache = async () => {
  const client = getRedisClient();
  if (!client) {
    return;
  }

  try {
    await client.del(Object.values(ANALYTICS_CACHE_KEYS));
  } catch (err) {
    console.warn('[Redis] Analytics cache invalidation failed (failing open):', err.message);
  }
};

module.exports = {
  ANALYTICS_TTL_SECONDS,
  ANALYTICS_CACHE_KEYS,
  getCached,
  setCached,
  fetchWithCache,
  invalidateAnalyticsCache,
};
