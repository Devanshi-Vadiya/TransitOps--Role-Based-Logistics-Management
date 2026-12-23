const dashboardService = require('../services/dashboard.service');
const { ANALYTICS_CACHE_KEYS, fetchWithCache } = require('../lib/cache');

const getKPIs = async (req, res, next) => {
  try {
    const kpis = await fetchWithCache(
      res,
      ANALYTICS_CACHE_KEYS.DASHBOARD_KPIS,
      () => dashboardService.getKPIs()
    );
    res.status(200).json({
      success: true,
      data: kpis
    });
  } catch (error) {
    next(error);
  }
};

const getOverdue = async (req, res, next) => {
  try {
    const overdue = await fetchWithCache(
      res,
      ANALYTICS_CACHE_KEYS.DASHBOARD_OVERDUE,
      () => dashboardService.getOverdue()
    );
    res.status(200).json({
      success: true,
      data: overdue
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getKPIs,
  getOverdue
};
