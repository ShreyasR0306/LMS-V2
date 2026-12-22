const mongoose = require('mongoose');

const generatedLicenseSchema = new mongoose.Schema({
  companyName: { type: String, required: true, trim: true },
  customerName: { type: String, required: true, trim: true },
  macAddress: { type: String, required: true, uppercase: true, trim: true },
  numberOfLicenses: { type: Number, required: true, min: 1, default: 1 },
  licensePeriod: { type: String, default: 'custom' },
  licenseDays: { type: Number, required: true, min: 0 },
  startDate: { type: Date, required: true },
  expiryDate: Date,
  status: { type: String, enum: ['active', 'expired', 'revoked'], default: 'active' },
  encodedLicense: { type: String, required: true, unique: true },
  signedLicense: { type: mongoose.Schema.Types.Mixed },
  signatureAlgorithm: { type: String, required: true, default: 'Ed25519' },
  generatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

module.exports = mongoose.model('GeneratedLicense', generatedLicenseSchema);