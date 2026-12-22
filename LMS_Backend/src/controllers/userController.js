const bcrypt = require('bcrypt');
const { query, createId, fromRow, schema } = require('../config/database');

// Create a user from the admin console.
exports.createUser = async (req, res) => {
  try {
    const { name, email, password, role = 'user' } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required' });
    }
    if (!['admin', 'user'].includes(role)) {
      return res.status(400).json({ message: 'Invalid user role' });
    }
    const existingUser = await query(`SELECT id FROM ${schema}.users WHERE email = $1`, [email.toLowerCase()]);
    if (existingUser.rowCount) {
      return res.status(409).json({ message: 'A user with this email already exists' });
    }
    const result = await query(`INSERT INTO ${schema}.users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5) RETURNING *`, [createId(), name, email.toLowerCase(), await bcrypt.hash(password, 10), role]);
    const response = fromRow(result.rows[0]);
    delete response.passwordHash;
    res.status(201).json(response);
  } catch (error) {
    res.status(500).json({ message: 'Error creating user', error: error.message });
  }
};

// Get all users
exports.getAllUsers = async (req, res) => {
  try {
    const result = await query(`SELECT id, email, name, role, last_login, status, created_at, updated_at FROM ${schema}.users ORDER BY created_at DESC`);
    res.json(result.rows.map(fromRow));
  } catch (error) {
    res.status(500).json({ message: 'Error fetching users', error });
  }
};

// Get user by ID
exports.getUserById = async (req, res) => {
  try {
    const result = await query(`SELECT id, email, name, role, last_login, status, created_at, updated_at FROM ${schema}.users WHERE id = $1`, [req.params.id]);
    const user = fromRow(result.rows[0]);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.json(user);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching user', error });
  }
};

// Update user
exports.updateUser = async (req, res) => {
  try {
    const { name, email, role } = req.body;
    const result = await query(`UPDATE ${schema}.users SET name = COALESCE($2, name), email = COALESCE($3, email), role = COALESCE($4, role), updated_at = now() WHERE id = $1 RETURNING id, email, name, role, last_login, status, created_at, updated_at`, [req.params.id, name || null, email?.toLowerCase() || null, role || null]);
    const user = fromRow(result.rows[0]);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.json(user);
  } catch (error) {
    res.status(500).json({ message: 'Error updating user', error });
  }
};

// Delete user
exports.deleteUser = async (req, res) => {
  try {
    const result = await query(`DELETE FROM ${schema}.users WHERE id = $1 RETURNING id`, [req.params.id]);
    const user = result.rows[0];
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Error deleting user', error });
  }
};