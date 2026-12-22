const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { canonicalJson, createLicenseDocument, generateLicenses, getPublicKeyBase64Url } = require('../src/utils/licenseTerms');

const rawPrivateSeed = Buffer.from(Array.from({ length: 32 }, (_, index) => index + 1));
const pkcs8Prefix = Buffer.from('302e020100300506032b657004220420', 'hex');
const privateKey = crypto.createPrivateKey({ key: Buffer.concat([pkcs8Prefix, rawPrivateSeed]), format: 'der', type: 'pkcs8' });
const privateKeyPem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
const publicKey = crypto.createPublicKey(privateKey);

const decodeLicense = (key) => {
  const document = JSON.parse(Buffer.from(key, 'base64url').toString('utf8'));
  const payloadBytes = Buffer.from(document.payload, 'base64url');
  return { document, payloadBytes, payload: JSON.parse(payloadBytes.toString('utf8')) };
};

test('creates one compatible signed license for each normalized MAC', () => {
  const issuedAt = new Date('2026-09-29T12:00:00.000Z');
  const licenses = generateLicenses({
    companyName: 'ToolCrib Example',
    customerName: 'Riley Customer',
    licenseDays: 365,
    project: { id: 'project-a', name: 'ToolCrib', version: '1.0.0' },
    macAddresses: ['00:68:eb:bc:a0:85', '00-68-EB-BC-A0-86'],
    privateKey: privateKeyPem,
    issuedAt,
  });

  assert.equal(licenses.length, 2);
  assert.notEqual(licenses[0].licenseKey, licenses[1].licenseKey);
  assert.deepEqual(licenses.map((license) => license.normalizedMac), ['00:68:EB:BC:A0:85', '00:68:EB:BC:A0:86']);

  for (const [index, license] of licenses.entries()) {
    const { document, payloadBytes, payload } = decodeLicense(license.licenseKey);
    assert.deepEqual(Object.keys(document).sort(), ['payload', 'signature']);
    assert.equal(payload.customer, 'Riley Customer');
    assert.equal(payload.company_name, 'ToolCrib Example');
    assert.equal(payload.project_id, 'project-a');
    assert.equal(payload.project_name, 'ToolCrib');
    assert.equal(payload.project_version, '1.0.0');
    assert.equal(payload.mac_address, license.normalizedMac);
    assert.equal(payload.license_version, '2.0');
    assert.equal(payload.expires_at, `2027-09-29T12:00:00.00${index}000`);
    assert.equal(payload.sha256_checksum, crypto.createHash('sha256').update(canonicalJson({
      customer: payload.customer,
      mac_address: payload.mac_address,
      issued_at: payload.issued_at,
      expires_at: payload.expires_at,
      license_version: payload.license_version,
    })).digest('hex'));
    assert.equal(crypto.verify(null, payloadBytes, publicKey, Buffer.from(document.signature, 'base64url')), true);
  }
});

test('supports perpetual keys and rejects repeated or malformed MAC addresses', () => {
  const [perpetual] = generateLicenses({ companyName: 'Example', licenseDays: 0, project: { id: 'p1', name: 'Project', version: '1' }, macAddresses: ['00:68:EB:BC:A0:85'], privateKey: privateKeyPem });
  assert.equal(decodeLicense(perpetual.licenseKey).payload.expires_at, null);
  const common = { companyName: 'Example', licenseDays: 30, project: { id: 'p1', name: 'Project', version: '1' }, privateKey: privateKeyPem };
  assert.throws(() => generateLicenses({ ...common, macAddresses: ['00:68:EB:BC:A0:85', '0068ebbca085'] }), /unique MAC/);
  assert.throws(() => generateLicenses({ ...common, macAddresses: ['bad-mac'] }), /Invalid MAC/);
});

test('signs the full client machine identity and validates its fingerprint', () => {
  const machineRequest = {
    MacAddress: '0068EBBCA085',
    SystemUuid: '8AD98685-FD1C-4E97-8EDE-413B706CC4A7',
    MotherboardSerial: 'BOARD-123',
    BiosSerial: 'BIOS-456',
    DiskSerial: 'DISK-789',
  };
  const [license] = generateLicenses({
    companyName: 'ToolCrib Example',
    customerName: 'Riley Customer',
    licenseDays: 365,
    project: { id: 'project-a', name: 'ToolCrib', version: '1.0.0' },
    machineRequests: [machineRequest],
    privateKey: privateKeyPem,
    issuedAt: new Date('2026-09-29T12:00:00.000Z'),
  });
  const { document, payloadBytes, payload } = decodeLicense(license.licenseKey);
  const fingerprintSource = '0068EBBCA085|8AD98685-FD1C-4E97-8EDE-413B706CC4A7|BOARD-123|BIOS-456|DISK-789';
  const fingerprint = crypto.createHash('sha256').update(fingerprintSource).digest('hex').toUpperCase();

  assert.equal(license.machineInfo.fingerprint, fingerprint);
  assert.equal(payload.mac_address, '00:68:EB:BC:A0:85');
  assert.equal(payload.system_uuid, machineRequest.SystemUuid);
  assert.equal(payload.motherboard_serial, machineRequest.MotherboardSerial);
  assert.equal(payload.bios_serial, machineRequest.BiosSerial);
  assert.equal(payload.disk_serial, machineRequest.DiskSerial);
  assert.equal(payload.fingerprint, fingerprint);
  assert.equal(payload.project_id, 'project-a');
  assert.equal(payload.sha256_checksum, crypto.createHash('sha256').update(canonicalJson({
    customer: payload.customer,
    mac_address: payload.mac_address,
    issued_at: payload.issued_at,
    expires_at: payload.expires_at,
    license_version: payload.license_version,
  })).digest('hex'));
  assert.equal(crypto.verify(null, payloadBytes, publicKey, Buffer.from(document.signature, 'base64url')), true);
  assert.throws(() => generateLicenses({
    companyName: 'Example', licenseDays: 30, licensePeriod: 'custom', project: { id: 'p1', name: 'Project', version: '1' },
    machineRequests: [{ ...machineRequest, Fingerprint: 'A'.repeat(64) }], privateKey: privateKeyPem,
  }), /does not match/);
});

test('creates a compact license document with a valid Ed25519 signature', () => {
  const expiresAt = new Date('2027-10-06T04:22:33.352Z');
  const licenseJson = createLicenseDocument({
    licenseId: 'license-123',
    fingerprint: 'A'.repeat(64),
    project: 'ToolCrib',
    expiresAt,
    privateKey: privateKeyPem,
  });
  const { Signature, ...claims } = licenseJson;

  assert.deepEqual(Object.keys(licenseJson), ['LicenseId', 'Fingerprint', 'Project', 'Expiry', 'Signature']);
  assert.deepEqual(claims, {
    LicenseId: 'license-123',
    Fingerprint: 'A'.repeat(64),
    Project: 'ToolCrib',
    Expiry: '2027-10-06T04:22:33.352Z',
  });
  assert.equal(crypto.verify(null, Buffer.from(canonicalJson(claims)), publicKey, Buffer.from(Signature, 'base64url')), true);
});

test('includes exactly the five requested fields in the signed downloadable license document', () => {
  const machineInfo = {
    macAddress: '00:68:EB:BC:A0:85',
    systemUuid: '8AD98685-FD1C-4E97-8EDE-413B706CC4A7',
    motherboardSerial: 'BOARD-123',
    biosSerial: 'BIOS-456',
    diskSerial: 'DISK-789',
    fingerprint: 'A'.repeat(64),
  };
  const licenseJson = createLicenseDocument({
    licenseId: 'license-123',
    fingerprint: machineInfo.fingerprint,
    project: 'ToolCrib',
    expiresAt: new Date('2027-10-06T04:22:33.352Z'),
    privateKey: privateKeyPem,
    machineInfo,
    companyName: 'Example Corporation',
  });
  const { Signature, ...claims } = licenseJson;
  const expectedClaims = {
    LicenseId: 'license-123',
    Fingerprint: machineInfo.fingerprint,
    Project: 'ToolCrib',
    Expiry: '2027-10-06T04:22:33.352Z',
  };

  assert.deepEqual(claims, expectedClaims);
  assert.deepEqual(Object.keys(licenseJson), ['LicenseId', 'Fingerprint', 'Project', 'Expiry', 'Signature']);
  assert.equal(crypto.verify(null, Buffer.from(canonicalJson(claims)), publicKey, Buffer.from(Signature, 'base64url')), true);
});

test('downloadable license documents never contain null fields', () => {
  const licenseJson = createLicenseDocument({
    licenseId: 'license-lifetime',
    fingerprint: 'B'.repeat(64),
    project: 'ToolCrib',
    expiresAt: null,
    privateKey: privateKeyPem,
  });
  const { Signature, ...claims } = licenseJson;

  assert.deepEqual(claims, {
    LicenseId: 'license-lifetime',
    Fingerprint: 'B'.repeat(64),
    Project: 'ToolCrib',
    Expiry: 'Lifetime',
  });
  assert.ok(Object.values(licenseJson).every((value) => value !== null && value !== undefined));
  assert.equal(crypto.verify(null, Buffer.from(canonicalJson(claims)), publicKey, Buffer.from(Signature, 'base64url')), true);
});

test('accepts the Python raw Base64URL private seed and exposes its matching public key', () => {
  const issuedAt = new Date('2026-09-29T12:00:00.000Z');
  const common = { companyName: 'Example', customerName: 'Riley Customer', licenseDays: 30, project: { id: 'p1', name: 'Project', version: '1' }, macAddresses: ['00:68:EB:BC:A0:85'], issuedAt };
  const pemLicense = generateLicenses({ ...common, privateKey: privateKeyPem })[0];
  const rawLicense = generateLicenses({ ...common, privateKey: rawPrivateSeed.toString('base64url') })[0];
  assert.equal(rawLicense.licenseKey, pemLicense.licenseKey);
  assert.equal(getPublicKeyBase64Url(rawPrivateSeed.toString('base64url')), publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64url'));
});

test('project changes produce distinct keys and are protected by the signature', () => {
  const common = { companyName: 'Example', customerName: 'Customer', licenseDays: 365, macAddresses: ['00:68:EB:BC:A0:85'], privateKey: privateKeyPem, issuedAt: new Date('2026-10-01T00:00:00.000Z') };
  const first = generateLicenses({ ...common, project: { id: 'project-one', name: 'Alpha', version: '1.0' } })[0];
  const second = generateLicenses({ ...common, project: { id: 'project-two', name: 'Beta', version: '1.0' } })[0];
  assert.notEqual(first.licenseKey, second.licenseKey);
  assert.notEqual(first.signature, second.signature);
  assert.equal(first.payload.project_name, 'Alpha');
  assert.equal(second.payload.project_name, 'Beta');
  assert.equal(crypto.verify(null, Buffer.from(canonicalJson(first.payload)), publicKey, Buffer.from(first.signature, 'base64url')), true);
});

test('company-name changes are covered by the signed license payload', () => {
  const common = {
    customerName: 'Customer',
    licenseDays: 30,
    project: { id: 'project-one', name: 'Alpha', version: '1.0' },
    macAddresses: ['00:68:EB:BC:A0:85'],
    privateKey: privateKeyPem,
    issuedAt: new Date('2026-10-01T00:00:00.000Z'),
  };
  const first = generateLicenses({ ...common, companyName: 'Company One' })[0];
  const second = generateLicenses({ ...common, companyName: 'Company Two' })[0];
  assert.notEqual(first.licenseKey, second.licenseKey);
  assert.equal(first.payload.company_name, 'Company One');
  assert.equal(second.payload.company_name, 'Company Two');
  assert.equal(crypto.verify(null, Buffer.from(canonicalJson(first.payload)), publicKey, Buffer.from(first.signature, 'base64url')), true);
});

test('changing any signed license input produces a different license key', () => {
  const base = {
    companyName: 'Company One',
    customerName: 'Customer One',
    licenseDays: 30,
    licensePeriod: '30',
    project: { id: 'project-one', name: 'Alpha', version: '1.0' },
    machineRequests: [{
      macAddress: '00:68:EB:BC:A0:85',
      systemUuid: 'UUID-ONE',
      motherboardSerial: 'BOARD-ONE',
      biosSerial: 'BIOS-ONE',
      diskSerial: 'DISK-ONE',
    }],
    privateKey: privateKeyPem,
    issuedAt: new Date('2026-10-01T00:00:00.000Z'),
  };
  const original = generateLicenses(base)[0];
  const changedInputs = [
    { companyName: 'Company Two' },
    { customerName: 'Customer Two' },
    { licenseDays: 31 },
    { licensePeriod: 'custom' },
    { project: { id: 'project-two', name: 'Beta', version: '2.0' } },
    { machineRequests: [{ ...base.machineRequests[0], macAddress: '00:68:EB:BC:A0:86' }] },
    { machineRequests: [{ ...base.machineRequests[0], systemUuid: 'UUID-TWO' }] },
    { machineRequests: [{ ...base.machineRequests[0], motherboardSerial: 'BOARD-TWO' }] },
    { machineRequests: [{ ...base.machineRequests[0], biosSerial: 'BIOS-TWO' }] },
    { machineRequests: [{ ...base.machineRequests[0], diskSerial: 'DISK-TWO' }] },
  ];

  for (const change of changedInputs) {
    const regenerated = generateLicenses({ ...base, ...change })[0];
    assert.notEqual(regenerated.licenseKey, original.licenseKey);
  }
});

test('canonical JSON matches Python ensure_ascii output for Unicode claims', () => {
  assert.equal(canonicalJson({ customer: 'Café' }), '{"customer":"Caf\\u00e9"}');
});
