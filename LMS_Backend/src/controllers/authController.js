const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { query, createId, fromRow, schema } = require('../config/database');

const createToken = (user) => jwt.sign(
  { id: user.id, role: user.role },
  process.env.JWT_SECRET,
  { expiresIn: '1h' }
);

const register = async (req, res) => {
  const { email, name, password } = req.body || {};
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const normalizedName = typeof name === 'string' ? name.trim() : '';

  if (!normalizedEmail || !normalizedName || typeof password !== 'string') {
    return res.status(400).json({ message: 'Name, email, and password are required' });
  }
  if (normalizedName.length > 120) {
    return res.status(400).json({ message: 'Name must be 120 characters or fewer' });
  }
  if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return res.status(400).json({ message: 'Enter a valid email address' });
  }
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    return res.status(400).json({ message: 'Password must be at least 8 characters and no more than 72 bytes' });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    const result = await query(
      `INSERT INTO ${schema}.users (id, email, name, role, password_hash, status)
       VALUES ($1, $2, $3, 'admin', $4, 'active')
       RETURNING id, email, name, role`,
      [createId(), normalizedEmail, normalizedName, passwordHash],
    );
    const user = fromRow(result.rows[0]);
    const token = createToken(user);

    res.status(201).json({
      token,
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ message: 'An account with this email already exists' });
    }
    console.error('Account registration failed:', error.message);
    res.status(500).json({ message: 'Unable to create account' });
  }
};

const login = async (req, res) => {
  const { email, password } = req.body || {};
  const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalizedEmail || typeof password !== 'string' || !password) {
    return res.status(400).json({ message: 'Email and password are required' });
  }

  try {
    const result = await query(
      `SELECT id, email, name, role, password_hash, status
       FROM ${schema}.users WHERE email = $1`,
      [normalizedEmail],
    );
    const user = fromRow(result.rows[0]);
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    if (user.status !== 'active') {
      return res.status(403).json({ message: 'This account is not active' });
    }

    const token = createToken(user);
    await query(`UPDATE ${schema}.users SET last_login = now(), updated_at = now() WHERE id = $1`, [user.id]);
    res.json({
      token,
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    });
  } catch (error) {
    console.error('Login failed:', error.message);
    res.status(500).json({ message: 'Unable to sign in' });
  }
};

module.exports = { register, login };
