const { query, createId, schema } = require('../config/database');

exports.logEvent = async (req, res) => {
  try {
    const { type, productId, userId, timestamp, metadata } = req.body || {};
    if (!type) return res.status(400).json({ message: 'Event type is required' });
    const result = await query(`INSERT INTO ${schema}.analytics_events (id,type,product_id,user_id,timestamp,metadata) VALUES ($1,$2,$3,$4,$5,$6::jsonb) RETURNING *`, [createId(), type, productId || null, userId || null, timestamp || new Date(), metadata === undefined ? null : JSON.stringify(metadata)]);
    res.status(201).json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ message: 'Error logging event', error: error.message });
  }
};

exports.getAllEvents = async (req, res) => {
  try {
    const result = await query(`SELECT * FROM ${schema}.analytics_events ORDER BY timestamp DESC`);
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching events', error: error.message });
  }
};

exports.getReport = async (req, res) => {
  try {
    const conditions = [];
    const params = [];
    if (req.query.startDate) { params.push(req.query.startDate); conditions.push(`timestamp >= $${params.length}`); }
    if (req.query.endDate) { params.push(req.query.endDate); conditions.push(`timestamp <= $${params.length}`); }
    if (req.query.eventType) { params.push(req.query.eventType); conditions.push(`type = $${params.length}`); }
    const eventWhere = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [eventsResult, usersResult, productsResult, licensesResult, generatedResult, purchasesResult] = await Promise.all([
      query(`SELECT * FROM ${schema}.analytics_events ${eventWhere} ORDER BY timestamp DESC`, params),
      query(`SELECT id, name, email, role, status, created_at, last_login FROM ${schema}.users`),
      query(`SELECT id, name, version, created_at FROM ${schema}.products`),
      query(`SELECT id, user_id, product_id, type, status, start_date, expiry_date, created_at, generated_license_id, license_key FROM ${schema}.licenses`),
      query(`SELECT id, status, start_date, expiry_date, created_at, encoded_license FROM ${schema}.generated_licenses`),
      query(`SELECT pu.*, u.name AS user_name, u.email AS user_email, p.name AS product_name FROM ${schema}.purchases pu LEFT JOIN ${schema}.users u ON u.id=pu.user_id LEFT JOIN ${schema}.products p ON p.id=pu.product_id ORDER BY pu.created_at DESC`),
    ]);
    const events = eventsResult.rows;
    const users = usersResult.rows;
    const products = productsResult.rows;
    const licenses = licensesResult.rows;
    const generatedLicenses = generatedResult.rows;
    const purchases = purchasesResult.rows;
    const now = new Date();
    const statuses = (license) => license.status === 'revoked' ? 'revoked' : license.expiry_date && new Date(license.expiry_date) <= now ? 'expired' : 'active';
    const generatedStatuses = generatedLicenses.map(statuses);
    const generatedKeys = new Set(generatedLicenses.map((license) => license.encoded_license));
    const standaloneLicenses = licenses.filter((license) => !generatedKeys.has(license.license_key) && !generatedLicenses.some((generated) => generated.id === license.generated_license_id));
    const allStatuses = [...generatedStatuses, ...standaloneLicenses.map(statuses)];
    const report = {
      totalEvents: events.length,
      eventsByType: {}, eventsByProduct: {}, eventsByUser: {}, activityByDay: {},
      totals: {
        users: users.length, activeUsers: users.filter((user) => user.status === 'active').length,
        products: products.length, licenses: allStatuses.length,
        activeLicenses: allStatuses.filter((status) => status === 'active').length,
        purchases: purchases.length,
        approvedPurchases: purchases.filter((purchase) => purchase.status === 'approved').length,
        pendingPurchases: purchases.filter((purchase) => purchase.status === 'pending').length,
        rejectedPurchases: purchases.filter((purchase) => purchase.status === 'rejected').length,
      },
      purchasesByStatus: {}, licensesByStatus: {},
      licenseHealth: {
        active: [...generatedLicenses, ...standaloneLicenses].filter((license) => license.status !== 'revoked' && (!license.expiry_date || Math.ceil((new Date(license.expiry_date) - now) / 86400000) > 30)).length,
        expired: allStatuses.filter((status) => status === 'expired').length,
        aboutToExpire: [...generatedLicenses, ...standaloneLicenses].filter((license) => {
          const days = license.expiry_date ? Math.ceil((new Date(license.expiry_date) - now) / 86400000) : Infinity;
          return license.status !== 'revoked' && days >= 0 && days <= 30;
        }).length,
      },
      topProducts: [],
      recentPurchases: purchases.slice(0, 10).map((purchase) => ({
        _id: purchase.id, userId: purchase.user_id ? { _id: purchase.user_id, name: purchase.user_name, email: purchase.user_email } : null,
        productId: purchase.product_id ? { _id: purchase.product_id, name: purchase.product_name } : null,
        licenseType: purchase.license_type, quantity: purchase.quantity, status: purchase.status, createdAt: purchase.created_at,
      })),
    };

    for (const event of events) {
      report.eventsByType[event.type] = (report.eventsByType[event.type] || 0) + 1;
      if (event.product_id) report.eventsByProduct[event.product_id] = (report.eventsByProduct[event.product_id] || 0) + 1;
      if (event.user_id) report.eventsByUser[event.user_id] = (report.eventsByUser[event.user_id] || 0) + 1;
      const day = new Date(event.timestamp).toISOString().slice(0, 10);
      report.activityByDay[day] = (report.activityByDay[day] || 0) + 1;
    }
    for (const purchase of purchases) report.purchasesByStatus[purchase.status] = (report.purchasesByStatus[purchase.status] || 0) + 1;
    for (const status of allStatuses) report.licensesByStatus[status] = (report.licensesByStatus[status] || 0) + 1;

    const activitySource = events.length
      ? events.map((event) => event.timestamp)
      : [...purchases.map((purchase) => purchase.created_at), ...generatedLicenses.map((license) => license.created_at), ...licenses.map((license) => license.created_at), ...users.map((user) => user.last_login).filter(Boolean)];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const date = new Date();
      date.setDate(date.getDate() - offset);
      const day = date.toISOString().slice(0, 10);
      report.activityByDay[day] = activitySource.filter((timestamp) => new Date(timestamp).toISOString().slice(0, 10) === day).length;
    }
    const productCounts = new Map();
    for (const purchase of purchases) productCounts.set(purchase.product_id, (productCounts.get(purchase.product_id) || 0) + Number(purchase.quantity || 1));
    report.topProducts = [...productCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([productId, count]) => ({ productId, name: products.find((product) => product.id === productId)?.name || 'Unknown product', purchases: count }));
    res.json(report);
  } catch (error) {
    res.status(500).json({ message: 'Error generating report', error: error.message });
  }
};
