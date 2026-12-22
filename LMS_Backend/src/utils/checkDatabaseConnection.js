const { Pool } = require('pg');

const requiredSettings = ['PGHOST', 'PGPORT', 'PGDATABASE', 'PGUSER', 'PGSCHEMA'];
const missingSettings = requiredSettings.filter((setting) => !process.env[setting]);
const schemaName = process.env.PGSCHEMA || '';
const lmsTables = ['users', 'products', 'generated_licenses', 'licenses', 'purchases', 'analytics_events'];

if (missingSettings.length) {
  console.error(`Missing PostgreSQL settings: ${missingSettings.join(', ')}`);
  process.exit(1);
}

if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(schemaName)) {
  console.error('The LMS schema name is invalid.');
  process.exit(1);
}

const pool = new Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT),
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD || '',
  connectionTimeoutMillis: 10000,
  application_name: 'lms-setup-connection-check',
});

const verifyConnection = async () => {
  try {
    await pool.query('SELECT 1');
    await pool.query(`CREATE SCHEMA IF NOT EXISTS "${schemaName}"`);

    const result = await pool.query(
      `SELECT has_schema_privilege(current_user, $1, 'USAGE') AS can_use,
        has_schema_privilege(current_user, $1, 'CREATE') AS can_create`,
      [schemaName],
    );
    if (!result.rows[0].can_use || !result.rows[0].can_create) {
      throw new Error('The database user needs USAGE and CREATE privileges on the LMS schema.');
    }

    const ownership = await pool.query(
      `SELECT role.rolsuper OR NOT EXISTS (
        SELECT 1
        FROM pg_class AS existing_table
        JOIN pg_namespace AS existing_schema ON existing_schema.oid = existing_table.relnamespace
        WHERE existing_schema.nspname = $1
          AND existing_table.relname = ANY($2::text[])
          AND existing_table.relkind IN ('r', 'p')
          AND existing_table.relowner <> role.oid
      ) AS can_migrate
      FROM pg_roles AS role
      WHERE role.rolname = current_user`,
      [schemaName, lmsTables],
    );
    if (!ownership.rows[0]?.can_migrate) {
      throw new Error('The database user must own existing LMS tables or be a database superuser so setup can apply required migrations.');
    }

    console.log('PostgreSQL connection and LMS schema permissions verified.');
  } catch (error) {
    console.error(`PostgreSQL connection check failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
};

verifyConnection();
