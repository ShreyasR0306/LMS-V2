# LMS Backend Documentation

## Overview

The LMS Backend is a Node.js/Express.js application that provides an API for managing software licenses, users, products, purchases, and analytics. PostgreSQL is the application database; MongoDB is used only as the source for the one-time migration command. Authentication uses JWT with role-based access control.

## Table of Contents

1. [System Architecture](#system-architecture)
2. [Setup and Installation](#setup-and-installation)
3. [Database Schema](#database-schema)
4. [API Endpoints](#api-endpoints)
5. [Authentication & Authorization](#authentication--authorization)
6. [Core Components](#core-components)
7. [Error Handling](#error-handling)
8. [Security Measures](#security-measures)

## System Architecture

### Tech Stack
- **Runtime**: Node.js
- **Framework**: Express.js
- **Database**: PostgreSQL (`LMS` database, `LMS_schema` schema)
- **Authentication**: JWT (JSON Web Tokens)
- **Password Hashing**: bcrypt
- **API Documentation**: Swagger/OpenAPI (planned)

### Directory Structure
```
src/
├── controllers/     # Business logic
├── models/         # Database schemas
├── routes/         # API routes
├── middleware/     # Custom middleware
├── utils/          # Utility functions
└── server.js       # Application entry point
```

## Setup and Installation

### Prerequisites
- Node.js (v14 or higher)
- PostgreSQL 17 (or a compatible PostgreSQL version)
- MongoDB, only while migrating existing data
- npm or yarn

### Environment Variables
Configure these values in the backend `.env` file or the process environment. Do not commit database passwords.
```env
PORT=5000
PGHOST=127.0.0.1
PGPORT=5432
PGDATABASE=LMS
PGUSER=postgres
PGSCHEMA=LMS_schema
PGPASSWORD=<set locally>
JWT_SECRET=your_jwt_secret_key
MONGODB_URI=mongodb://localhost:27017/lms
```
`MONGODB_URI` is required only by the migration command. The API initializes its PostgreSQL schema at startup.

### Installation Steps
1. Clone the repository
2. Install dependencies:
   ```bash
   npm install
   ```
3. To import existing MongoDB records, first ensure MongoDB and PostgreSQL are running, then run the idempotent upsert migration:
  ```bash
  npm run migrate:postgres
  ```
  It copies users, products, generated licenses, licenses, purchases, and analytics events without deleting MongoDB records. Re-running it updates matching PostgreSQL IDs and preserves the original generated license key and signature data.
4. Start the development server:
   ```bash
   npm run dev
   ```

## Database Schema

Machine license generation is available to admins at `POST /api/licenses/generate-encoded` with `companyName`, `customerName`, `licenseDays`, `projectId`, and a `machineRequests` array. Each machine request accepts the client-provided `MacAddress`, `SystemUuid`, `MotherboardSerial`, `BiosSerial`, and `DiskSerial` fields (or their camelCase equivalents); the server calculates the SHA-256 fingerprint from those values. For example: `{"companyName":"ACME Tooling Inc.","customerName":"Riley Customer","licenseDays":365,"projectId":"project-id","machineRequests":[{"MacAddress":"0068EBBCA085","SystemUuid":"8AD98685-FD1C-4E97-8EDE-413B706CC4A7","MotherboardSerial":"BOARD-123","BiosSerial":"BIOS-456","DiskSerial":"DISK-789"}]}`. The five hardware values and calculated fingerprint are included in each Ed25519-signed payload and saved to PostgreSQL for the License history details view. The admin's Download JSON action exports `LicenseId`, `Fingerprint`, `Product`, `Expiry`, all five hardware values, and `Signature`; the signature covers every preceding field. Legacy `mac`/`macAddress`/`macAddresses` requests remain supported. Configure `TOOLCRIB_LICENSE_PRIVATE_KEY` with the issuer's raw 32-byte Base64URL seed, or `ED25519_PRIVATE_KEY` with its PEM private key; keep either private key only on the backend. Remote clients can fetch the matching public verification key from `GET /api/licenses/public-key`; distribute only that public key.

The packaged offline installer does not include an issuer private key. On first launch, each installation without an explicitly configured key generates and persists a distinct Ed25519 seed in that installation's `%APPDATA%\com.prometrix.lms\.env`. The matching public key is available from `GET /api/licenses/public-key` and must be distributed to software that verifies licenses produced by that installation. Never copy or distribute the private key or the `.env` file.

For the Python client, set `$env:TOOLCRIB_LICENSE_PUBLIC_KEY = (Invoke-RestMethod http://localhost:5000/api/licenses/public-key).publicKey` in PowerShell before verifying a JSON download; the client also accepts this key in a file via `--public-key`. This is the Base64URL raw Ed25519 public key. Never generate a replacement keypair to verify an existing license; it must use the backend's matching public key.

### User Model
```javascript
{
  email: String,        // Unique, required
  name: String,         // Required
  passwordHash: String, // Required
  role: String,         // Enum: ['admin', 'user']
  createdAt: Date,
  updatedAt: Date
}
```

### Product Model
```javascript
{
  name: String,         // Required
  description: String,
  version: String,      // Required
  features: [String],
  systemRequirements: String,
  downloadUrl: String,
  documentationUrl: String,
  createdAt: Date,
  updatedAt: Date
}
```

### License Model
```javascript
{
  licenseKey: String,   // Unique, required
  productId: ObjectId,  // Reference to Product
  userId: ObjectId,     // Reference to User
  status: String,       // Enum: ['active', 'inactive', 'expired']
  activations: [{
    deviceId: String,
    activatedAt: Date
  }],
  expiresAt: Date,
  createdAt: Date,
  updatedAt: Date
}
```

## API Endpoints

### Authentication Endpoints

#### Register User
```http
POST /api/auth/register
Content-Type: application/json

{
  "email": "user@example.com",
  "name": "John Doe",
  "password": "securepassword",
  "role": "user"
}

Response (201 Created):
{
  "message": "User created successfully"
}
```

#### Login
```http
POST /api/auth/login
Content-Type: application/json

{
  "email": "user@example.com",
  "password": "securepassword"
}

Response (200 OK):
{
  "token": "jwt_token_here",
  "user": {
    "id": "user_id",
    "email": "user@example.com",
    "role": "user"
  }
}
```

### User Management Endpoints

#### Get All Users (Admin Only)
```http
GET /api/users
Authorization: Bearer jwt_token_here

Response (200 OK):
[
  {
    "id": "user_id",
    "email": "user@example.com",
    "name": "John Doe",
    "role": "user"
  }
]
```

#### Get User by ID
```http
GET /api/users/:id
Authorization: Bearer jwt_token_here

Response (200 OK):
{
  "id": "user_id",
  "email": "user@example.com",
  "name": "John Doe",
  "role": "user"
}
```

### License Management Endpoints

#### Create License (Admin Only)
```http
POST /api/licenses
Authorization: Bearer jwt_token_here
Content-Type: application/json

{
  "productId": "product_id",
  "userId": "user_id",
  "expiresAt": "2024-12-31"
}

Response (201 Created):
{
  "licenseKey": "generated_license_key",
  "status": "active",
  "expiresAt": "2024-12-31T00:00:00.000Z"
}
```

#### Validate License
```http
POST /api/licenses/validate
Content-Type: application/json

{
  "licenseKey": "license_key",
  "machineId": "device_id"
}

Response (200 OK):
{
  "message": "License is valid",
  "license": {
    "status": "active",
    "expiresAt": "2024-12-31T00:00:00.000Z"
  }
}
```

### Product Management Endpoints

#### Create Product (Admin Only)
```http
POST /api/products
Authorization: Bearer jwt_token_here
Content-Type: application/json

{
  "name": "Product Name",
  "description": "Product Description",
  "version": "1.0.0",
  "features": ["feature1", "feature2"]
}

Response (201 Created):
{
  "id": "product_id",
  "name": "Product Name",
  "version": "1.0.0"
}
```

## Authentication & Authorization

### JWT Authentication
The system uses JWT for authentication. The token is generated during login and must be included in the Authorization header for protected routes.

```javascript
// Middleware Implementation
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.sendStatus(401);

  jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
    if (err) return res.sendStatus(403);
    req.user = user;
    next();
  });
};
```

### Role-Based Authorization
The system implements role-based access control with two roles: 'admin' and 'user'.

```javascript
// Role Authorization Middleware
const authorizeRole = (roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.sendStatus(403);
    }
    next();
  };
};
```

## Core Components

### License Controller
Key functions for license management:

```javascript
// Create License
exports.createLicense = async (req, res) => {
  // Generates unique license key
  // Associates with product and user
  // Sets expiration date
};

// Validate License
exports.validateLicense = async (req, res) => {
  // Verifies license key
  // Checks machine binding
  // Validates expiration
};

// Activate License
exports.activateLicense = async (req, res) => {
  // Binds license to machine
  // Updates activation count
  // Validates activation limits
};
```

### User Controller
User management functions:

```javascript
// User Registration
exports.register = async (req, res) => {
  // Validates user input
  // Hashes password
  // Creates user record
};

// User Authentication
exports.login = async (req, res) => {
  // Validates credentials
  // Generates JWT token
  // Returns user data
};
```

## Error Handling

The backend implements a centralized error handling system:

```javascript
// Error Response Format
{
  "message": "Error description",
  "error": "Detailed error information (development only)"
}

// Common HTTP Status Codes
200: Success
201: Created
400: Bad Request
401: Unauthorized
403: Forbidden
404: Not Found
500: Internal Server Error
```

## Security Measures

1. **Password Security**
   - Passwords are hashed using bcrypt
   - Salt rounds: 10
   - Never stored in plain text

2. **JWT Security**
   - Tokens expire after 1 hour
   - Secure token generation
   - Token validation middleware

3. **API Security**
   - CORS enabled with specific origins
   - Rate limiting (planned)
   - Input validation
   - SQL injection prevention (Mongoose)
   - XSS protection

4. **Data Protection**
   - Sensitive data filtering
   - Role-based access control
   - Secure headers
   - Environment variable protection

## Development Guidelines

1. **Code Style**
   - Follow ESLint configuration
   - Use async/await for asynchronous operations
   - Implement proper error handling
   - Add comments for complex logic

2. **Testing**
   - Write unit tests for controllers
   - Test API endpoints
   - Validate security measures
   - Test error scenarios

3. **Performance**
   - Use database indexes
   - Implement caching where appropriate
   - Optimize database queries
   - Monitor API response times

## Deployment

1. **Production Setup**
   - Set NODE_ENV to production
   - Use secure MongoDB connection
   - Configure proper logging
   - Set up monitoring

2. **Environment Variables**
   - Use strong JWT secret
   - Configure production database URL
   - Set appropriate CORS origins
   - Enable security headers

3. **Monitoring**
   - Implement logging
   - Set up error tracking
   - Monitor API performance
   - Track license usage

## Troubleshooting

Common issues and solutions:

1. **Database Connection**
   - Verify MongoDB connection string
   - Check network connectivity
   - Validate database permissions

2. **Authentication Issues**
   - Verify JWT token
   - Check token expiration
   - Validate user credentials

3. **License Validation**
   - Check license key format
   - Verify machine binding
   - Validate expiration date

## API Rate Limiting

The system implements rate limiting to prevent abuse:

```javascript
// Rate Limiting Configuration
{
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100 // limit each IP to 100 requests per windowMs
}
```

## Logging

The system uses a structured logging approach:

```javascript
// Log Format
{
  timestamp: Date,
  level: String, // 'info', 'error', 'warn'
  message: String,
  metadata: Object
}

// Log Levels
- ERROR: System errors
- WARN: Warning messages
- INFO: General information
- DEBUG: Debug information (development only)
``` 