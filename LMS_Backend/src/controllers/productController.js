const { query, createId, fromRow, schema } = require('../config/database');
const { getChangedProjectFields } = require('../utils/projectVersions');

const productFields = ['name', 'description', 'version', 'licenseTypes', 'features', 'systemRequirements', 'downloadUrl', 'documentationUrl', 'licenseAgreement'];
const columnName = (field) => field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
const valueForField = (field, value) => {
  if (field === 'licenseTypes') return JSON.stringify((value || []).map(({ type, duration }) => ({ type, duration })));
  if (field === 'features') return JSON.stringify(Array.isArray(value) ? value : String(value || '').split(',').map((feature) => feature.trim()).filter(Boolean));
  return value ?? null;
};
const insertProject = async (project) => {
  const fields = productFields;
  const values = fields.map((field) => valueForField(field, project[field]));
  const placeholders = fields.map((field, index) => `$${index + 2}${['licenseTypes', 'features'].includes(field) ? '::jsonb' : ''}`);
  return query(`INSERT INTO ${schema}.products (id, ${fields.map(columnName).join(', ')}) VALUES ($1, ${placeholders.join(', ')}) RETURNING *`, [createId(), ...values]);
};

// Create product
exports.createProduct = async (req, res) => {
  try {
    const fields = productFields.filter((field) => req.body[field] !== undefined);
    const values = fields.map((field) => valueForField(field, req.body[field]));
    const placeholders = fields.map((field, index) => `$${index + 2}${['licenseTypes', 'features'].includes(field) ? '::jsonb' : ''}`);
    const result = await query(`INSERT INTO ${schema}.products (id, ${fields.map(columnName).join(', ')}) VALUES ($1, ${placeholders.join(', ')}) RETURNING *`, [createId(), ...values]);
    res.status(201).json({
      ...fromRow(result.rows[0]),
      licenseTypes: (result.rows[0].license_types || []).map(({ type, duration }) => ({ type, duration })),
      id: result.rows[0].id,
    });
  } catch (error) {
    res.status(500).json({ message: 'Error creating product', error });
  }
};

// Get all products
exports.getAllProducts = async (req, res) => {
  try {
    const result = await query(`SELECT * FROM ${schema}.products ORDER BY created_at DESC`);
    res.json(result.rows.map((row) => ({ ...fromRow(row), licenseTypes: (row.license_types || []).map(({ type, duration }) => ({ type, duration })), id: row.id })));
  } catch (error) {
    res.status(500).json({ message: 'Error fetching products', error });
  }
};

// Get product by ID
exports.getProductById = async (req, res) => {
  try {
    const result = await query(`SELECT * FROM ${schema}.products WHERE id = $1`, [req.params.id]);
    const product = fromRow(result.rows[0]);
    if (!product) {
      return res.status(404).json({ message: 'Product not found' });
    }
    res.json({ ...product, licenseTypes: (result.rows[0].license_types || []).map(({ type, duration }) => ({ type, duration })), id: result.rows[0].id });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching product', error });
  }
};

// Update product
exports.updateProduct = async (req, res) => {
  try {
    const fields = productFields.filter((field) => req.body[field] !== undefined);
    if (!fields.length) return res.status(400).json({ message: 'No product fields supplied' });
    const currentResult = await query(`SELECT * FROM ${schema}.products WHERE id=$1`, [req.params.id]);
    if (!currentResult.rowCount) return res.status(404).json({ message: 'Project not found' });
    const current = fromRow(currentResult.rows[0]);
    const changedFields = getChangedProjectFields(current, req.body, fields);

    if (changedFields.length === 1 && changedFields[0] === 'version') {
      const clone = { ...current, version: req.body.version };
      const clonedResult = await insertProject(clone);
      return res.status(201).json({ ...fromRow(clonedResult.rows[0]), id: clonedResult.rows[0].id, versionCopyCreated: true, copiedFrom: req.params.id });
    }

    if (!changedFields.length) return res.json(current);
    const values = fields.map((field) => valueForField(field, req.body[field]));
    const assignments = fields.map((field, index) => `${columnName(field)} = $${index + 2}${['licenseTypes', 'features'].includes(field) ? '::jsonb' : ''}`);
    const result = await query(`UPDATE ${schema}.products SET ${assignments.join(', ')}, updated_at = now() WHERE id = $1 RETURNING *`, [req.params.id, ...values]);
    const product = fromRow(result.rows[0]);
    if (!product) {
      return res.status(404).json({ message: 'Product not found' });
    }
    res.json({ ...product, licenseTypes: (result.rows[0].license_types || []).map(({ type, duration }) => ({ type, duration })), id: result.rows[0].id });
  } catch (error) {
    res.status(500).json({ message: 'Error updating product', error });
  }
};

// Delete product
exports.deleteProduct = async (req, res) => {
  try {
    const result = await query(`DELETE FROM ${schema}.products WHERE id = $1 RETURNING id`, [req.params.id]);
    const product = result.rows[0];
    if (!product) {
      return res.status(404).json({ message: 'Product not found' });
    }
    res.json({ message: 'Product deleted successfully' });
  } catch (error) {
    if (error.code === '23503') {
      return res.status(409).json({ message: 'This project is still referenced by existing records. Remove or reassign those records before deleting it.' });
    }
    res.status(500).json({ message: 'Error deleting project', error: error.message });
  }
};