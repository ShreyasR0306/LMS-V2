const crypto = require('crypto');

const pythonJsonString = (value) => JSON.stringify(value).replace(/[\u007f-\uffff]/g, (character) => (
  `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`
));

const canonicalJson = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${pythonJsonString(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return pythonJsonString(value);
};

const encodeBase64Url = (value) => Buffer.from(value).toString('base64url');
const ed25519Pkcs8Prefix = Buffer.from('302e020100300506032b657004220420', 'hex');

const importEd25519PrivateKey = (privateKey) => {
  if (typeof privateKey === 'string' && privateKey.includes('BEGIN')) return crypto.createPrivateKey(privateKey);
  const rawSeed = Buffer.isBuffer(privateKey) ? privateKey : Buffer.from(String(privateKey), 'base64url');
  if (rawSeed.length !== 32) throw new Error('Ed25519 private key must be a PEM key or a 32-byte Base64URL seed');
  return crypto.createPrivateKey({ key: Buffer.concat([ed25519Pkcs8Prefix, rawSeed]), format: 'der', type: 'pkcs8' });
};

const getPublicKeyBase64Url = (privateKey) => {
  const publicDer = crypto.createPublicKey(importEd25519PrivateKey(privateKey)).export({ format: 'der', type: 'spki' });
  return encodeBase64Url(publicDer.subarray(-32));
};

const createLicenseDocument = ({ licenseId, fingerprint, project, expiresAt, privateKey }) => {
  const licenseFingerprint = String(fingerprint || '').trim();
  const projectName = String(project || '').trim();
  if (!String(licenseId || '').trim() || !licenseFingerprint || !projectName || !privateKey) {
    throw new Error('License ID, machine fingerprint, project, and signing key are required to create the downloadable license document');
  }
  const claims = {
    LicenseId: String(licenseId),
    Fingerprint: licenseFingerprint,
    Project: projectName,
    Expiry: expiresAt ? new Date(expiresAt).toISOString() : 'Lifetime',
  };
  const signature = crypto.sign(null, Buffer.from(canonicalJson(claims), 'utf8'), importEd25519PrivateKey(privateKey));
  return { ...claims, Signature: encodeBase64Url(signature) };
};

const formatPythonDate = (date) => {
  return date.toISOString().replace(/Z$/, '000');
};

const normalizeMac = (value) => {
  const compact = String(value || '').replace(/[^a-fA-F0-9]/g, '').toUpperCase();
  if (compact.length !== 12) throw new Error(`Invalid MAC address: ${value}`);
  return compact.match(/.{2}/g).join(':');
};

const normalizeMachineInfo = (input = {}) => {
  const valueOf = (...keys) => keys.map((key) => input[key]).find((value) => value !== undefined && value !== null);
  const machineInfo = {
    macAddress: normalizeMac(valueOf('macAddress', 'MacAddress', 'mac_address')),
    systemUuid: String(valueOf('systemUuid', 'SystemUuid', 'SystemUUID', 'system_uuid') || '').trim(),
    motherboardSerial: String(valueOf('motherboardSerial', 'MotherboardSerial', 'motherboard_serial') || '').trim(),
    biosSerial: String(valueOf('biosSerial', 'BiosSerial', 'BIOSSerial', 'bios_serial') || '').trim(),
    diskSerial: String(valueOf('diskSerial', 'DiskSerial', 'disk_serial') || '').trim(),
  };
  const missing = Object.entries(machineInfo).filter(([key, value]) => key !== 'macAddress' && !value).map(([key]) => key);
  if (missing.length) throw new Error(`Machine identity is missing: ${missing.join(', ')}`);

  const fingerprintSource = [
    machineInfo.macAddress.replace(/:/g, ''),
    machineInfo.systemUuid,
    machineInfo.motherboardSerial,
    machineInfo.biosSerial,
    machineInfo.diskSerial,
  ].map((value) => value.toUpperCase()).join('|');
  machineInfo.fingerprint = crypto.createHash('sha256').update(fingerprintSource, 'utf8').digest('hex').toUpperCase();

  const suppliedFingerprint = valueOf('fingerprint', 'Fingerprint');
  if (suppliedFingerprint && String(suppliedFingerprint).trim().toUpperCase() !== machineInfo.fingerprint) {
    throw new Error('Provided fingerprint does not match the machine identity');
  }
  return machineInfo;
};

const createLicense = ({ macAddress, machineInfo, companyName, customerName, licenseDays, licensePeriod, project, privateKey, issuedAt = new Date() }) => {
  const normalizedMac = machineInfo?.macAddress || normalizeMac(macAddress);
  const company = String(companyName || '').trim();
  const customer = String(customerName || company).trim();
  const days = Number(licenseDays);
  const period = String(licensePeriod || (days <= 0 ? '0' : 'custom'));
  if (!company) throw new Error('Company name is required');
  if (!customer) throw new Error('Customer name is required');
  if (!Number.isInteger(days) || days < 0 || days > 36500) throw new Error('License days must be a whole number between 0 and 36,500');
  if (!privateKey) throw new Error('ED25519_PRIVATE_KEY is not configured');

  const expiresAt = days > 0 ? new Date(issuedAt.getTime() + days * 86400000) : null;
  const fingerprint = machineInfo?.fingerprint
    || crypto.createHash('sha256').update(normalizedMac.replace(/:/g, ''), 'utf8').digest('hex').toUpperCase();
  const baseClaims = {
    customer,
    mac_address: normalizedMac,
    issued_at: formatPythonDate(issuedAt),
    expires_at: expiresAt ? formatPythonDate(expiresAt) : null,
    license_period: period,
    license_version: '2.0',
    fingerprint,
    ...(machineInfo ? {
      system_uuid: machineInfo.systemUuid,
      motherboard_serial: machineInfo.motherboardSerial,
      bios_serial: machineInfo.biosSerial,
      disk_serial: machineInfo.diskSerial,
    } : {}),
  };
  const checksumClaims = {
    customer,
    mac_address: normalizedMac,
    issued_at: baseClaims.issued_at,
    expires_at: baseClaims.expires_at,
    license_version: baseClaims.license_version,
  };
  const sha256Checksum = crypto.createHash('sha256').update(canonicalJson(checksumClaims), 'utf8').digest('hex');
  const payload = {
    ...baseClaims,
    company_name: company,
    sha256_checksum: sha256Checksum,
    project_id: String(project.id),
    project_name: String(project.name),
    project_version: String(project.version),
  };
  const payloadBytes = Buffer.from(canonicalJson(payload), 'utf8');
  const privateKeyObject = importEd25519PrivateKey(privateKey);
  const signatureBytes = crypto.sign(null, payloadBytes, privateKeyObject);
  const document = {
    payload: encodeBase64Url(payloadBytes),
    signature: encodeBase64Url(signatureBytes),
  };
  const licenseKey = encodeBase64Url(canonicalJson(document));

  return {
    licenseKey,
    payload,
    payloadBase64Url: document.payload,
    signature: document.signature,
    signedLicense: document,
    normalizedMac,
    machineInfo: machineInfo || null,
    issuedAt,
    expiresAt,
    licenseDays: days,
    licensePeriod: period,
  };
};

const generateLicenses = ({ companyName, customerName, licenseDays, licensePeriod, macAddresses, machineRequests, project, privateKey, issuedAt }) => {
  const company = String(companyName || '').trim();
  const customer = String(customerName || company).trim();
  if (!company) throw new Error('Company name is required');
  if (!customer) throw new Error('Customer name is required');
  if (!project?.id || !project?.name || !project?.version) throw new Error('A project with an ID, name, and version is required');
  const hasMachineRequests = Array.isArray(machineRequests);
  const machines = hasMachineRequests ? machineRequests.map(normalizeMachineInfo) : (macAddresses || []).map((macAddress) => ({ macAddress: normalizeMac(macAddress) }));
  if (!machines.length) throw new Error('At least one machine identity is required');
  if (machines.length > 500) throw new Error('A maximum of 500 licenses can be generated at once');

  const uniqueMachineIds = machines.map((machine) => hasMachineRequests ? machine.fingerprint : machine.macAddress);
  if (new Set(uniqueMachineIds).size !== uniqueMachineIds.length) {
    throw new Error(hasMachineRequests ? 'Each license must have a unique machine fingerprint' : 'Each license must have a unique MAC address');
  }

  const licenses = machines.map((machine, index) => createLicense({
    macAddress: machine.macAddress,
    machineInfo: hasMachineRequests ? machine : null,
    companyName: company,
    customerName: customer,
    licenseDays,
    licensePeriod,
    project,
    privateKey,
    issuedAt: new Date((issuedAt || new Date()).getTime() + index),
  }));
  if (new Set(licenses.map((license) => license.licenseKey)).size !== licenses.length) throw new Error('Generated license keys were not unique');
  return licenses;
};

module.exports = { canonicalJson, createLicense, createLicenseDocument, generateLicenses, getPublicKeyBase64Url, normalizeMachineInfo, normalizeMac };
