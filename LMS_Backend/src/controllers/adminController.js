const { query, schema, fromRow } = require('../config/database');

exports.getStats = async (req, res) => {
  try {
    const result = await query(`SELECT
      (SELECT count(*) FROM ${schema}.users)::int AS users,
      (SELECT count(*) FROM ${schema}.products)::int AS products,
      (SELECT count(*) FROM ${schema}.licenses WHERE status='active')::int AS licenses`);

    res.json({
      users: result.rows[0].users,
      products: result.rows[0].products,
      licenses: result.rows[0].licenses
    });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching stats', error: error.message });
  }
};

exports.getRecentActivities = async (req, res) => {
  try {
    const result = await query(`SELECT pu.*, u.name AS user_name, p.name AS product_name
      FROM ${schema}.purchases pu LEFT JOIN ${schema}.users u ON u.id=pu.user_id
      LEFT JOIN ${schema}.products p ON p.id=pu.product_id ORDER BY pu.created_at DESC LIMIT 5`);

    const activities = result.rows.map(purchase => ({
      id: purchase.id,
      activity: `${purchase.user_name || 'A customer'} purchased ${purchase.product_name || 'a product'}`,
      user: purchase.user_name || 'A customer',
      date: purchase.created_at
    }));

    res.json(activities);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching recent activities', error: error.message });
  }
};