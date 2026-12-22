require('dotenv').config();
const mongoose = require('mongoose');
const { pool, schema, initializeDatabase } = require('../src/config/database');

const collectionMappings = [
  {
    collection: 'users', table: 'users', fields: (doc) => ({
      id: id(doc._id), email: doc.email, name: doc.name, role: doc.role || 'user', password_hash: doc.passwordHash,
      last_login: doc.lastLogin || null, status: doc.status || 'active', created_at: doc.createdAt || new Date(), updated_at: doc.updatedAt || new Date(),
    }),
  },
  {
    collection: 'products', table: 'products', fields: (doc) => ({
      id: id(doc._id), name: doc.name, description: doc.description || '', version: doc.version || '',
      license_types: json((doc.licenseTypes || []).map(({ type, duration }) => ({ type, duration }))), features: json(doc.features || []), system_requirements: doc.systemRequirements || null,
      download_url: doc.downloadUrl || null, documentation_url: doc.documentationUrl || null, license_agreement: doc.licenseAgreement || null,
      created_at: doc.createdAt || new Date(), updated_at: doc.updatedAt || new Date(),
    }),
  },
  {
    collection: 'generatedlicenses', table: 'generated_licenses', fields: (doc) => ({
      id: id(doc._id), company_name: doc.companyName || '', customer_name: doc.customerName || '', mac_address: doc.macAddress || '',
      number_of_licenses: doc.numberOfLicenses || 1, license_period: doc.licensePeriod || 'custom', license_days: doc.licenseDays || doc.customPeriodDays || inferDays(doc),
      project_id: optionalId(doc.projectId || doc.productId),
      custom_period_days: doc.customPeriodDays || null, start_date: doc.startDate || doc.createdAt || new Date(), expiry_date: doc.expiryDate || null,
      status: doc.status || 'active', encoded_license: doc.encodedLicense, signed_license: json(doc.signedLicense),
      signature_algorithm: doc.signatureAlgorithm || 'Ed25519', generated_by: optionalId(doc.generatedBy),
      created_at: doc.createdAt || new Date(), updated_at: doc.updatedAt || new Date(),
    }),
  },
  {
    collection: 'licenses', table: 'licenses', fields: (doc) => ({
      id: id(doc._id), user_id: optionalId(doc.userId), product_id: optionalId(doc.productId), license_key: doc.licenseKey, type: doc.type || 'custom',
      company_name: doc.companyName || null, customer_name: doc.customerName || null, mac_address: doc.macAddress || null,
      number_of_licenses: doc.numberOfLicenses || doc.maxActivations || 1, generated_license_id: optionalId(doc.generatedLicenseId),
      license_days: doc.licenseDays ?? null, start_date: doc.startDate || doc.createdAt || new Date(), expiry_date: doc.expiryDate || null,
      status: doc.status || 'active', activations: json(doc.activations || []), max_activations: doc.maxActivations || 1,
      created_at: doc.createdAt || new Date(), updated_at: doc.updatedAt || new Date(),
    }),
  },
  {
    collection: 'purchases', table: 'purchases', fields: (doc) => ({
      id: id(doc._id), user_id: optionalId(doc.userId), product_id: optionalId(doc.productId), license_type: doc.licenseType || '',
      quantity: doc.quantity || 1, status: doc.status || 'pending', approved_by: optionalId(doc.approvedBy),
      approved_at: doc.approvedAt || null, created_at: doc.createdAt || new Date(), updated_at: doc.updatedAt || new Date(),
    }),
  },
  {
    collection: 'analytics', table: 'analytics_events', fields: (doc) => ({
      id: id(doc._id), type: doc.type || 'product_view', product_id: optionalId(doc.productId), user_id: optionalId(doc.userId),
      timestamp: doc.timestamp || doc.createdAt || new Date(), metadata: json(doc.metadata),
    }),
  },
];

function id(value) { return String(value); }
function optionalId(value) { return value ? String(value) : null; }
function json(value) { return value === undefined || value === null ? null : JSON.stringify(value); }
function inferDays(doc) {
  if (!doc.startDate || !doc.expiryDate) return 0;
  return Math.max(0, Math.ceil((new Date(doc.expiryDate) - new Date(doc.startDate)) / 86400000));
}

async function upsertDocuments(client, table, documents, mapFields) {
  for (const doc of documents) {
    const row = mapFields(doc);
    const columns = Object.keys(row);
    const values = Object.values(row);
    const placeholders = columns.map((column, index) => `$${index + 1}${['license_types', 'features', 'signed_license', 'activations', 'metadata'].includes(column) ? '::jsonb' : ''}`);
    const updates = columns.filter((column) => column !== 'id').map((column) => `${column} = EXCLUDED.${column}`);
    const sql = `INSERT INTO ${schema}.${table} (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) ON CONFLICT (id) DO UPDATE SET ${updates.join(', ')}`;
    await client.query(sql, values);
  }
}

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required for migration source');
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  await initializeDatabase();
  const client = await pool.connect();
  const totals = {};
  const destinationTotals = {};
  try {
    await client.query('BEGIN');
    for (const mapping of collectionMappings) {
      const collection = mongoose.connection.db.collection(mapping.collection);
      const documents = await collection.find({}).toArray();
      await upsertDocuments(client, mapping.table, documents, mapping.fields);
      totals[mapping.collection] = documents.length;
      const count = await client.query(`SELECT count(*)::int AS count FROM ${schema}.${mapping.table}`);
      destinationTotals[mapping.table] = count.rows[0].count;
      if (destinationTotals[mapping.table] < totals[mapping.collection]) {
        throw new Error(`Destination count verification failed for ${mapping.table}`);
      }
    }
    await client.query('COMMIT');
    console.log(JSON.stringify({ migration: 'complete', sourceDatabase: mongoose.connection.name, sourceCounts: totals, postgresDestinationCounts: destinationTotals }));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await mongoose.disconnect();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(JSON.stringify({ migration: 'failed', errorName: error.name, errorCode: error.code || null, message: error.message }));
  process.exitCode = 1;
});
