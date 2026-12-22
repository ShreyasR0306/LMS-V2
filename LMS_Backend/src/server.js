const dotenv = require('dotenv');
if (process.env.LMS_CONFIG_PATH) {
  const fs = require('fs');
  const configPath = process.env.LMS_CONFIG_PATH;
  if (!fs.existsSync(configPath)) {
    throw new Error(`LMS database settings were not found at ${configPath}. Run LMS_Setup again to configure PostgreSQL.`);
  }
  const configResult = dotenv.config({ path: configPath, override: true });
  if (configResult.error) {
    throw new Error(`Could not load LMS database settings from ${configPath}: ${configResult.error.message}`);
  }
} else {
  dotenv.config();
}

const { ensureRuntimeSigningKey } = require('./utils/runtimeSigningKey');
ensureRuntimeSigningKey(process.env);

const express = require('express');
const cors = require('cors');
const { initializeDatabase, pool } = require('./config/database');
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/userRoutes');
const productRoutes = require('./routes/productRoutes');
const licenseRoutes = require('./routes/licenseRoutes');
const purchaseRoutes = require('./routes/purchaseRoutes');
const analyticsRoutes = require('./routes/analyticsRoutes');
const adminRoutes = require('./routes/adminRoutes');

const app = express();
const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || '127.0.0.1';
const allowedOrigins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
  'http://tauri.localhost',
  'https://tauri.localhost',
]);

app.use((req, res, next) => {
  const origin = req.get('Origin');
  if (!origin || allowedOrigins.has(origin)) {
    next();
    return;
  }
  res.status(403).json({ message: 'This origin is not allowed' });
});

app.use(cors({
  origin(origin, callback) {
    callback(null, !origin || allowedOrigins.has(origin));
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Middleware
app.use(express.json());

// Logging middleware
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.url}`);
  next();
});

app.get('/api/health', (req, res) => {
  pool.query('SELECT current_database() AS database')
    .then((result) => {
      res.json({ status: 'ok', service: 'lms-api', database: result.rows[0].database });
    })
    .catch((error) => {
      console.error('Database health check failed:', error.message);
      res.status(503).json({ status: 'error', service: 'lms-api', message: 'Database connection failed' });
    });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/products', productRoutes);
app.use('/api/licenses', licenseRoutes);
app.use('/api/purchases', purchaseRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/admin', adminRoutes);

const startServer = async () => {
  try {
    await initializeDatabase();
    app.listen(PORT, HOST, () => console.log(`Server is running on http://${HOST}:${PORT}`));
  } catch (error) {
    console.error('PostgreSQL initialization failed:', error);
    await pool.end();
    process.exit(1);
  }
};

startServer();