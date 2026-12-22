const mongoose = require('mongoose');

const licenseSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
  licenseKey: { type: String, required: true, unique: true },
  type: { type: String, required: true },
  companyName: { type: String, trim: true },
  customerName: { type: String, trim: true },
  macAddress: { type: String, uppercase: true, trim: true },
  numberOfLicenses: { type: Number, min: 1 },
  licenseDays: { type: Number, min: 0 },
  generatedLicenseId: { type: mongoose.Schema.Types.ObjectId, ref: 'GeneratedLicense' },
  startDate: { type: Date, required: true },
  expiryDate: Date,
  status: { type: String, enum: ['active', 'expired', 'revoked'], default: 'active' },
  activations: [{
    deviceId: String,
    activatedAt: Date
  }],
  maxActivations: { type: Number, default: 1, min: 1 },
}, { timestamps: true });

module.exports = mongoose.model('License', licenseSchema);