const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const databasePath = require.resolve('../src/config/database');
const controllerPath = require.resolve('../src/controllers/authController');
const originalDatabaseModule = require.cache[databasePath];
const originalJwtSecret = process.env.JWT_SECRET;
let query;
let handlers;

const fromRow = (row) => {
  if (!row) return null;
  const result = { ...row };
  if (result.id !== undefined) result._id = result.id;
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

const response = () => ({
  statusCode: 200,
  body: null,
  status(statusCode) {
    this.statusCode = statusCode;
    return this;
  },
  json(body) {
    this.body = body;
    return this;
  },
});

test.beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret-for-auth-controller';
  query = async () => ({ rows: [], rowCount: 0 });
  require.cache[databasePath] = {
    id: databasePath,
    filename: databasePath,
    loaded: true,
    exports: {
      query: (...args) => query(...args),
      createId: () => 'test-user-id',
      fromRow,
      schema: '"LMS_schema"',
    },
  };
  delete require.cache[controllerPath];
  handlers = require(controllerPath);
});

test.after(() => {
  delete require.cache[controllerPath];
  if (originalDatabaseModule) require.cache[databasePath] = originalDatabaseModule;
  else delete require.cache[databasePath];
  if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalJwtSecret;
});

test('registers an administrator with a hashed password and starts a session', async () => {
  let insertedValues;
  query = async (sql, values) => {
    assert.match(sql, /INSERT INTO .*users/);
    assert.match(sql, /'admin', \$4, 'active'/);
    insertedValues = values;
    return {
      rows: [{ id: 'test-user-id', email: 'new.admin@example.com', name: 'New Admin', role: 'admin' }],
      rowCount: 1,
    };
  };

  const res = response();
  await handlers.register({
    body: { name: '  New Admin  ', email: ' New.Admin@Example.com ', password: 'strong-pass-123' },
  }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(insertedValues[1], 'new.admin@example.com');
  assert.equal(insertedValues[2], 'New Admin');
  assert.notEqual(insertedValues[3], 'strong-pass-123');
  assert.equal(await bcrypt.compare('strong-pass-123', insertedValues[3]), true);
  assert.deepEqual(res.body.user, {
    id: 'test-user-id',
    email: 'new.admin@example.com',
    name: 'New Admin',
    role: 'admin',
  });
  assert.equal(jwt.verify(res.body.token, process.env.JWT_SECRET).role, 'admin');
  assert.equal(JSON.stringify(res.body).includes('strong-pass-123'), false);
});

test('rejects invalid registration input without writing to the database', async () => {
  let queryCount = 0;
  query = async () => {
    queryCount += 1;
    return { rows: [], rowCount: 0 };
  };
  const res = response();

  await handlers.register({ body: { name: 'Name', email: 'not-an-email', password: 'short' } }, res);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /valid email/i);
  assert.equal(queryCount, 0);
});

test('reports duplicate email without exposing a database error', async () => {
  query = async () => {
    const error = new Error('unique constraint details');
    error.code = '23505';
    throw error;
  };
  const res = response();

  await handlers.register({
    body: { name: 'Existing User', email: 'existing@example.com', password: 'strong-pass-123' },
  }, res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.message, 'An account with this email already exists');
  assert.equal(JSON.stringify(res.body).includes('unique constraint'), false);
});

test('authenticates registered users and updates last login', async () => {
  const passwordHash = await bcrypt.hash('strong-pass-123', 4);
  const queries = [];
  query = async (sql, values) => {
    queries.push({ sql, values });
    if (sql.includes('SELECT id, email')) {
      return {
        rows: [{
          id: 'test-user-id',
          email: 'admin@example.com',
          name: 'Account Admin',
          role: 'admin',
          password_hash: passwordHash,
          status: 'active',
        }],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 1 };
  };
  const res = response();

  await handlers.login({ body: { email: ' ADMIN@example.com ', password: 'strong-pass-123' } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.user.name, 'Account Admin');
  assert.equal(res.body.user.role, 'admin');
  assert.equal(jwt.verify(res.body.token, process.env.JWT_SECRET).id, 'test-user-id');
  assert.equal(queries[0].values[0], 'admin@example.com');
  assert.match(queries[1].sql, /SET last_login = now\(\)/);
});
