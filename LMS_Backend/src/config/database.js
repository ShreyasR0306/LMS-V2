const bcrypt = require('bcrypt');
const { Pool } = require('pg');

const schemaName = process.env.PGSCHEMA || 'LMS_schema';
if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(schemaName)) {
  throw new Error('PGSCHEMA must be a valid PostgreSQL identifier');
}

const pool = new Pool({
  host: process.env.PGHOST || '127.0.0.1',
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE || 'LMS',
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD,
  max: Number(process.env.PGPOOL_MAX || 10),
  connectionTimeoutMillis: 10000,
  application_name: 'license-management-backend',
});

const schema = `"${schemaName}"`;
const query = (text, values) => pool.query(text, values);
const createId = () => require('crypto').randomBytes(12).toString('hex');
const fromRow = (row) => {
  if (!row) return null;
  const result = { ...row };
  if (result.id !== undefined) {
    result._id = result.id;
  }
  for (const key of Object.keys(result)) {
    if (key.startsWith('_')) continue;
    const camelKey = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
    if (camelKey !== key) {
      result[camelKey] = result[key];
      delete result[key];
    }
  }
  return result;
};

const initializeDatabase = async () => {
  await query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
  const statements = [
    `CREATE TABLE IF NOT EXISTS ${schema}.users (
      id text PRIMARY KEY, email text NOT NULL UNIQUE, name text NOT NULL, role text NOT NULL DEFAULT 'user',
      password_hash text NOT NULL, last_login timestamptz, status text NOT NULL DEFAULT 'active',
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS ${schema}.products (
      id text PRIMARY KEY, name text NOT NULL, description text NOT NULL DEFAULT '', version text NOT NULL DEFAULT '',
      license_types jsonb NOT NULL DEFAULT '[]'::jsonb,
      features jsonb NOT NULL DEFAULT '[]'::jsonb, system_requirements text, download_url text,
      documentation_url text, license_agreement text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS ${schema}.generated_licenses (
      id text PRIMARY KEY, company_name text NOT NULL, customer_name text NOT NULL, mac_address text NOT NULL, machine_info jsonb NOT NULL DEFAULT '{}'::jsonb,
      number_of_licenses integer NOT NULL DEFAULT 1, license_period text NOT NULL DEFAULT 'custom', license_days integer NOT NULL DEFAULT 0,
      custom_period_days integer, start_date timestamptz NOT NULL, expiry_date timestamptz, status text NOT NULL DEFAULT 'active',
      project_id text, encoded_license text NOT NULL UNIQUE, signed_license jsonb,
      signature_algorithm text NOT NULL DEFAULT 'Ed25519', generated_by text, created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS ${schema}.licenses (
      id text PRIMARY KEY, user_id text, product_id text, license_key text NOT NULL UNIQUE, type text NOT NULL,
      company_name text, customer_name text, mac_address text, machine_info jsonb NOT NULL DEFAULT '{}'::jsonb, number_of_licenses integer, generated_license_id text,
      license_days integer, start_date timestamptz NOT NULL, expiry_date timestamptz, status text NOT NULL DEFAULT 'active',
      activations jsonb NOT NULL DEFAULT '[]'::jsonb, max_activations integer NOT NULL DEFAULT 1,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS ${schema}.purchases (
      id text PRIMARY KEY, user_id text NOT NULL, product_id text NOT NULL, license_type text NOT NULL,
      quantity integer NOT NULL, status text NOT NULL DEFAULT 'pending',
      approved_by text, approved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS ${schema}.analytics_events (
      id text PRIMARY KEY, type text NOT NULL, product_id text, user_id text, timestamp timestamptz NOT NULL DEFAULT now(), metadata jsonb
    )`,
    `CREATE INDEX IF NOT EXISTS licenses_license_key_idx ON ${schema}.licenses (license_key)`,
    `CREATE INDEX IF NOT EXISTS licenses_expiry_status_idx ON ${schema}.licenses (status, expiry_date)`,
    `CREATE INDEX IF NOT EXISTS generated_licenses_expiry_idx ON ${schema}.generated_licenses (status, expiry_date)`,
    `CREATE INDEX IF NOT EXISTS purchases_created_at_idx ON ${schema}.purchases (created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS analytics_timestamp_idx ON ${schema}.analytics_events (timestamp)`,
  ];
  for (const statement of statements) await query(statement);
  await query(`ALTER TABLE ${schema}.generated_licenses ADD COLUMN IF NOT EXISTS license_days integer NOT NULL DEFAULT 0`);
  await query(`ALTER TABLE ${schema}.licenses ADD COLUMN IF NOT EXISTS license_days integer`);
  await query(`ALTER TABLE ${schema}.licenses ADD COLUMN IF NOT EXISTS customer_name text`);
  await query(`ALTER TABLE ${schema}.licenses ADD COLUMN IF NOT EXISTS company_name text`);
  await query(`ALTER TABLE ${schema}.licenses ADD COLUMN IF NOT EXISTS mac_address text`);
  await query(`ALTER TABLE ${schema}.licenses ADD COLUMN IF NOT EXISTS generated_license_id text`);
  await query(`ALTER TABLE ${schema}.generated_licenses ADD COLUMN IF NOT EXISTS project_id text`);
  await query(`ALTER TABLE ${schema}.generated_licenses ADD COLUMN IF NOT EXISTS machine_info jsonb NOT NULL DEFAULT '{}'::jsonb`);
  await query(`ALTER TABLE ${schema}.licenses ADD COLUMN IF NOT EXISTS machine_info jsonb NOT NULL DEFAULT '{}'::jsonb`);
  await query(`ALTER TABLE ${schema}.products DROP COLUMN IF EXISTS price`);
  await query(`ALTER TABLE ${schema}.generated_licenses DROP COLUMN IF EXISTS price`);
  await query(`ALTER TABLE ${schema}.purchases DROP COLUMN IF EXISTS amount`);
  await query(`UPDATE ${schema}.products SET license_types = COALESCE((
    SELECT jsonb_agg(value - 'price') FROM jsonb_array_elements(license_types) AS entry(value)
  ), '[]'::jsonb) WHERE license_types IS NOT NULL`);

  const adminEmail = (process.env.DEFAULT_ADMIN_EMAIL || 'admin@lms.com').toLowerCase();
  const adminPassword = process.env.DEFAULT_ADMIN_PASSWORD || 'Admin@123';
  const adminName = process.env.DEFAULT_ADMIN_NAME || 'System Administrator';

  const existingAdmin = await query(`SELECT id FROM ${schema}.users WHERE email = $1`, [adminEmail]);
  if (existingAdmin.rowCount === 0) {
    await query(`INSERT INTO ${schema}.users (id, email, name, password_hash, role, status)
      VALUES ($1, $2, $3, $4, 'admin', 'active')`, [
      createId(),
      adminEmail,
      adminName,
      await bcrypt.hash(adminPassword, 10),
    ]);
    console.log(`Seeded default admin account: ${adminEmail} / ${adminPassword}`);
  }
};

module.exports = { pool, query, schema, createId, fromRow, initializeDatabase };
