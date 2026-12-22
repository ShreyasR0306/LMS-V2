const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { pool, query, schema, createId, fromRow } = require('../config/database');

const mailUser = process.env.EMAIL_USER;
const mailPass = process.env.EMAIL_PASS;

const sendPurchaseEmail = async ({ to, subject, html }) => {
  if (!mailUser || !mailPass || !to) return false;
  const transporter = nodemailer.createTransport({ service: 'gmail', auth: { user: mailUser, pass: mailPass } });
  await transporter.sendMail({ from: mailUser, to, subject, html });
  return true;
};

const withPurchaseRelations = (row) => ({
  ...fromRow(row),
  userId: row.user_id ? { _id: row.user_id, name: row.user_name, email: row.user_email } : null,
  productId: row.product_id ? { _id: row.product_id, name: row.product_name, description: row.product_description, version: row.product_version } : null,
});

exports.createPurchase = async (req, res) => {
  try {
    const { productId, licenseType, quantity, agreedToTerms } = req.body;
    if (!agreedToTerms) return res.status(400).json({ message: 'You must agree to the terms and conditions' });
    const count = Number(quantity);
    if (!Number.isInteger(count) || count < 1) return res.status(400).json({ message: 'Quantity must be a positive whole number' });

    const productResult = await query(`SELECT * FROM ${schema}.products WHERE id=$1`, [productId]);
    if (!productResult.rowCount) return res.status(404).json({ message: 'Product not found' });
    const product = fromRow(productResult.rows[0]);
    const licenseTypeInfo = (product.licenseTypes || []).find((item) => item.type === licenseType);
    if (!licenseTypeInfo) return res.status(400).json({ message: 'Invalid license type' });

    const result = await query(
      `INSERT INTO ${schema}.purchases (id, user_id, product_id, license_type, quantity, status)
       VALUES ($1,$2,$3,$4,$5,'pending') RETURNING *`,
      [createId(), req.user.id, productId, licenseType, count],
    );
    res.status(201).json(fromRow(result.rows[0]));
  } catch (error) {
    res.status(500).json({ message: 'Error creating purchase', error: error.message });
  }
};

exports.getAllPurchases = async (req, res) => {
  try {
    const result = await query(
      `SELECT pu.*, u.name AS user_name, u.email AS user_email, p.name AS product_name,
              p.description AS product_description, p.version AS product_version
       FROM ${schema}.purchases pu LEFT JOIN ${schema}.users u ON u.id=pu.user_id
       LEFT JOIN ${schema}.products p ON p.id=pu.product_id ORDER BY pu.created_at DESC`,
    );
    res.json(result.rows.map(withPurchaseRelations));
  } catch (error) {
    res.status(500).json({ message: 'Error fetching purchases', error: error.message });
  }
};

exports.getPurchaseById = async (req, res) => {
  try {
    const result = await query(`SELECT * FROM ${schema}.purchases WHERE id=$1`, [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ message: 'Purchase not found' });
    res.json(fromRow(result.rows[0]));
  } catch (error) {
    res.status(500).json({ message: 'Error fetching purchase', error: error.message });
  }
};

exports.updatePurchase = async (req, res) => {
  try {
    const allowed = ['status', 'licenseType', 'quantity'];
    const fields = allowed.filter((field) => req.body[field] !== undefined);
    if (!fields.length) return res.status(400).json({ message: 'No supported purchase fields provided' });
    const columns = { status: 'status', licenseType: 'license_type', quantity: 'quantity' };
    const values = fields.map((field) => req.body[field]);
    const assignments = fields.map((field, index) => `${columns[field]}=$${index + 2}`);
    const result = await query(
      `UPDATE ${schema}.purchases SET ${assignments.join(', ')}, updated_at=now() WHERE id=$1 RETURNING *`,
      [req.params.id, ...values],
    );
    if (!result.rowCount) return res.status(404).json({ message: 'Purchase not found' });
    res.json(fromRow(result.rows[0]));
  } catch (error) {
    res.status(500).json({ message: 'Error updating purchase', error: error.message });
  }
};

exports.deletePurchase = async (req, res) => {
  try {
    const result = await query(`DELETE FROM ${schema}.purchases WHERE id=$1 RETURNING id`, [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ message: 'Purchase not found' });
    res.json({ message: 'Purchase deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Error deleting purchase', error: error.message });
  }
};

exports.approvePurchase = async (req, res) => {
  const client = await pool.connect();
  try {
    const licenseKey = String(req.body.licenseKey || '').trim();
    if (!licenseKey) return res.status(400).json({ message: 'License key is required' });
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT pu.*, u.name AS user_name, u.email AS user_email, p.name AS product_name,
              p.description AS product_description, p.version AS product_version
       FROM ${schema}.purchases pu LEFT JOIN ${schema}.users u ON u.id=pu.user_id
       LEFT JOIN ${schema}.products p ON p.id=pu.product_id WHERE pu.id=$1 FOR UPDATE OF pu`,
      [req.params.id],
    );
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Purchase not found' });
    }
    const row = result.rows[0];
    if (row.status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Purchase is not pending' });
    }
    const licenseResult = await client.query(
      `INSERT INTO ${schema}.licenses (id, user_id, product_id, license_key, type, start_date, status, max_activations)
       VALUES ($1,$2,$3,$4,$5,now(),'active',1) RETURNING *`,
      [createId(), row.user_id, row.product_id, licenseKey, row.license_type],
    );
    const purchaseResult = await client.query(
      `UPDATE ${schema}.purchases SET status='approved', approved_by=$2, approved_at=now(), updated_at=now()
       WHERE id=$1 RETURNING *`,
      [req.params.id, req.user.id],
    );
    await client.query('COMMIT');

    await sendPurchaseEmail({
      to: row.user_email,
      subject: 'Your Purchase Has Been Approved',
      html: `<h1>Purchase Approved</h1><p>Your purchase for ${row.product_name} has been approved.</p><p>License Key: ${licenseKey}</p><p>License Type: ${row.license_type}</p><p>Quantity: ${row.quantity}</p><p>Product: ${row.product_name} ${row.product_description || ''} ${row.product_version || ''}</p><p>Thank you for your purchase!</p>`,
    });
    res.json({ message: 'Purchase approved, license generated, and email sent', purchase: fromRow(purchaseResult.rows[0]), license: fromRow(licenseResult.rows[0]) });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    res.status(error.code === '23505' ? 409 : 500).json({ message: 'Error approving purchase', error: error.message });
  } finally {
    client.release();
  }
};

exports.rejectPurchase = async (req, res) => {
  try {
    const result = await query(
      `UPDATE ${schema}.purchases SET status='rejected', updated_at=now()
       WHERE id=$1 AND status='pending' RETURNING *`,
      [req.params.id],
    );
    if (!result.rowCount) {
      const exists = await query(`SELECT id FROM ${schema}.purchases WHERE id=$1`, [req.params.id]);
      return res.status(exists.rowCount ? 400 : 404).json({ message: exists.rowCount ? 'Purchase is not pending' : 'Purchase not found' });
    }
    const relations = await query(
      `SELECT u.email AS user_email, p.name AS product_name FROM ${schema}.purchases pu
       LEFT JOIN ${schema}.users u ON u.id=pu.user_id LEFT JOIN ${schema}.products p ON p.id=pu.product_id WHERE pu.id=$1`,
      [req.params.id],
    );
    await sendPurchaseEmail({
      to: relations.rows[0]?.user_email,
      subject: 'Your Purchase Has Been Rejected',
      html: `<h1>Purchase Rejected</h1><p>We're sorry, but your purchase for ${relations.rows[0]?.product_name || 'the product'} has been rejected.</p><p>If you have any questions, please contact our support team.</p>`,
    });
    res.json({ message: 'Purchase rejected and email sent', purchase: fromRow(result.rows[0]) });
  } catch (error) {
    res.status(500).json({ message: 'Error rejecting purchase', error: error.message });
  }
};

exports.getUserPendingPurchases = async (req, res) => {
  try {
    const result = await query(
      `SELECT pu.*, p.name AS product_name, p.description AS product_description, p.version AS product_version
       FROM ${schema}.purchases pu LEFT JOIN ${schema}.products p ON p.id=pu.product_id
       WHERE pu.user_id=$1 AND pu.status='pending' ORDER BY pu.created_at DESC`,
      [req.user.id],
    );
    res.json(result.rows.map((row) => ({ ...fromRow(row), productId: { _id: row.product_id, name: row.product_name, description: row.product_description, version: row.product_version } })));
  } catch (error) {
    res.status(500).json({ message: 'Error fetching pending purchases', error: error.message });
  }
};