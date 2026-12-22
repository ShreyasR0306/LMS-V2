const crypto = require('crypto');
const { pool, query, schema, createId, fromRow } = require('../config/database');
const { createLicenseDocument, generateLicenses, getPublicKeyBase64Url, normalizeMac } = require('../utils/licenseTerms');

const getSignedPayload = (signedLicense, licenseKey) => {
  let signed = signedLicense;
  if (!signed && licenseKey) {
    try { signed = JSON.parse(Buffer.from(licenseKey, 'base64url').toString('utf8')); } catch { return null; }
  }
  if (!signed?.payload) return null;
  if (typeof signed.payload !== 'string') return signed.payload;
  try { return JSON.parse(Buffer.from(signed.payload, 'base64url').toString('utf8')); } catch { return signed.payload; }
};

const getMachineFingerprint = (machineInfo, payload) => {
  const existingFingerprint = machineInfo?.fingerprint || payload?.fingerprint;
  if (existingFingerprint) return String(existingFingerprint).trim();
  const macAddress = machineInfo?.macAddress || payload?.mac_address;
  if (!macAddress) return '';
  return crypto.createHash('sha256')
    .update(normalizeMac(macAddress).replace(/:/g, ''), 'utf8')
    .digest('hex')
    .toUpperCase();
};

const getDownloadDocument = ({ stored, licenseId, machineInfo, payload, project, expiresAt, privateKey }) => {
  if (stored?.LicenseId && stored?.Fingerprint && stored?.Project && stored?.Expiry && stored?.Signature) {
    return stored;
  }
  return createLicenseDocument({
    licenseId,
    fingerprint: getMachineFingerprint(machineInfo, payload),
    project,
    expiresAt,
    privateKey,
  });
};

const expireLicenses = async () => {
  await Promise.all([
    query(`UPDATE ${schema}.licenses SET status = 'expired', updated_at = now() WHERE status = 'active' AND expiry_date <= now()`),
    query(`UPDATE ${schema}.generated_licenses SET status = 'expired', updated_at = now() WHERE status = 'active' AND expiry_date <= now()`),
  ]);
};

const persistGeneratedLicense = async (client, {
  id,
  licenseRecordId,
  previousLicenseKey,
  companyName,
  customerName,
  project,
  item,
  privateKey,
  generatedBy,
}) => {
  const type = item.licenseDays <= 0 ? 'lifetime' : 'custom';
  const period = item.licensePeriod;
  const downloadJson = createLicenseDocument({
    licenseId: id,
    fingerprint: item.machineInfo?.fingerprint || item.payload.fingerprint,
    project: project.name,
    expiresAt: item.expiresAt,
    privateKey,
  });
  const signedLicense = { ...item.signedLicense, downloadJson };

  if (previousLicenseKey) {
    await client.query(
      `UPDATE ${schema}.generated_licenses
       SET company_name=$2, customer_name=$3, mac_address=$4, machine_info=$5::jsonb, project_id=$6,
           number_of_licenses=1, license_period=$7, license_days=$8, start_date=$9, expiry_date=$10,
           status='active', encoded_license=$11, signed_license=$12::jsonb, updated_at=now()
       WHERE id=$1`,
      [id, companyName, customerName, item.normalizedMac, JSON.stringify(item.machineInfo || {}), project.id, period, item.licenseDays, item.issuedAt, item.expiresAt, item.licenseKey, JSON.stringify(signedLicense)],
    );
    const updatedLicense = await client.query(
      `UPDATE ${schema}.licenses
       SET product_id=$2, license_key=$3, type=$4, company_name=$5, customer_name=$6, mac_address=$7,
           machine_info=$8::jsonb, number_of_licenses=1, generated_license_id=$9, license_days=$10,
           start_date=$11, expiry_date=$12, status='active', max_activations=1,
           activations='[]'::jsonb, updated_at=now()
       WHERE id=$1 RETURNING id`,
      [licenseRecordId, project.id, item.licenseKey, type, companyName, customerName, item.normalizedMac, JSON.stringify(item.machineInfo || {}), id, item.licenseDays, item.issuedAt, item.expiresAt],
    );
    if (!updatedLicense.rowCount) {
      await client.query(
        `INSERT INTO ${schema}.licenses
         (id, product_id, license_key, type, company_name, customer_name, mac_address, machine_info, number_of_licenses, generated_license_id, license_days, start_date, expiry_date, status, max_activations)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,1,$9,$10,$11,$12,'active',1)`,
        [licenseRecordId, project.id, item.licenseKey, type, companyName, customerName, item.normalizedMac, JSON.stringify(item.machineInfo || {}), id, item.licenseDays, item.issuedAt, item.expiresAt],
      );
    }
  } else {
    await client.query(
      `INSERT INTO ${schema}.generated_licenses
       (id, company_name, customer_name, mac_address, machine_info, project_id, number_of_licenses, license_period, license_days, start_date, expiry_date, status, encoded_license, signed_license, signature_algorithm, generated_by)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,1,$7,$8,$9,$10,'active',$11,$12::jsonb,'Ed25519',$13)`,
      [id, companyName, customerName, item.normalizedMac, JSON.stringify(item.machineInfo || {}), project.id, period, item.licenseDays, item.issuedAt, item.expiresAt, item.licenseKey, JSON.stringify(signedLicense), generatedBy || null],
    );
    await client.query(
      `INSERT INTO ${schema}.licenses
       (id, product_id, license_key, type, company_name, customer_name, mac_address, machine_info, number_of_licenses, generated_license_id, license_days, start_date, expiry_date, status, max_activations)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,1,$9,$10,$11,$12,'active',1)`,
      [licenseRecordId, project.id, item.licenseKey, type, companyName, customerName, item.normalizedMac, JSON.stringify(item.machineInfo || {}), id, item.licenseDays, item.issuedAt, item.expiresAt],
    );
  }

  return {
    id,
    licenseRecordId,
    companyName,
    customerName,
    projectId: project.id,
    projectName: project.name,
    projectVersion: project.version,
    macAddress: item.normalizedMac,
    machineInfo: item.machineInfo,
    licenseKey: item.licenseKey,
    signature: downloadJson.Signature,
    payloadSignature: item.signature,
    payload: item.payload,
    downloadJson,
    licenseDays: item.licenseDays,
    licensePeriod: item.licensePeriod,
    startDate: item.issuedAt,
    expiryDate: item.expiresAt,
  };
};

const generateOneLicense = (values) => {
  const hasCompleteMachineInfo = values.machineInfo
    && values.machineInfo.systemUuid
    && values.machineInfo.motherboardSerial
    && values.machineInfo.biosSerial
    && values.machineInfo.diskSerial;
  const options = {
    companyName: values.companyName,
    customerName: values.customerName,
    licenseDays: values.licenseDays,
    licensePeriod: values.licensePeriod,
    project: values.project,
    privateKey: values.privateKey,
    issuedAt: values.issuedAt,
  };
  if (hasCompleteMachineInfo) options.machineRequests = [values.machineInfo];
  else options.macAddresses = [values.machineInfo?.macAddress || values.macAddress];
  return generateLicenses(options)[0];
};

const replaceGeneratedLicense = async (client, { existing, companyName, customerName, project, machineInfo, privateKey }) => {
  const item = generateOneLicense({
    companyName,
    customerName,
    licenseDays: existing.license_days,
    licensePeriod: existing.license_period,
    project,
    privateKey,
    machineInfo,
    issuedAt: existing.start_date ? new Date(existing.start_date) : undefined,
    macAddress: existing.mac_address,
  });
  const oldLicense = await client.query(
    `SELECT id FROM ${schema}.licenses
     WHERE generated_license_id=$1 OR license_key=$2
     ORDER BY CASE WHEN generated_license_id=$1 THEN 0 ELSE 1 END
     LIMIT 1 FOR UPDATE`,
    [existing.id, existing.encoded_license],
  );
  return persistGeneratedLicense(client, {
    id: existing.id,
    licenseRecordId: oldLicense.rows[0]?.id || createId(),
    previousLicenseKey: existing.encoded_license,
    companyName,
    customerName,
    project,
    item,
    privateKey,
    generatedBy: existing.generated_by,
  });
};

exports.getMachineMacAddress = async (req, res) => res.status(410).json({ message: 'MAC addresses must be entered by an administrator during license generation.' });

exports.generateEncodedLicense = async (req, res) => {
  const client = await pool.connect();
  try {
    const { companyName, customerName, licenseDays, licensePeriod, projectId } = req.body || {};
    const machineRequests = req.body?.machineRequests;
    const macAddresses = req.body?.macAddresses || [req.body?.macAddress || req.body?.mac].filter(Boolean);
    if (!projectId) return res.status(400).json({ message: 'Select a project for this license' });
    const projectResult = await query(`SELECT id, name, version FROM ${schema}.products WHERE id=$1`, [projectId]);
    if (!projectResult.rowCount) return res.status(404).json({ message: 'Selected project was not found' });
    const project = projectResult.rows[0];
    const privateKey = (process.env.TOOLCRIB_LICENSE_PRIVATE_KEY || process.env.ED25519_PRIVATE_KEY)?.replace(/\\n/g, '\n');
    const generated = generateLicenses({
      companyName,
      customerName,
      licenseDays,
      licensePeriod,
      ...(Array.isArray(machineRequests) ? { machineRequests } : { macAddresses }),
      project: { id: project.id, name: project.name, version: project.version },
      privateKey,
    });
    await client.query('BEGIN');
    const created = [];
    for (const item of generated) {
      created.push(await persistGeneratedLicense(client, {
        id: createId(),
        licenseRecordId: createId(),
        companyName: String(companyName).trim(),
        customerName: String(customerName || companyName).trim(),
        project,
        item,
        privateKey,
        generatedBy: req.user?.id,
      }));
    }
    await client.query('COMMIT');
    res.json({ companyName: String(companyName).trim(), customerName: String(customerName || companyName).trim(), projectId, projectName: project.name, projectVersion: project.version, licenseDays: Number(licenseDays), numberOfLicenses: created.length, licenses: created });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error generating encoded license:', error);
    const invalidInput = /required|MAC address|machine identity|fingerprint|unique|maximum|whole number|configured/i.test(error.message);
    res.status(invalidInput ? 400 : error.code === '23505' ? 409 : 500).json({ message: 'Error generating encoded license', error: error.message });
  } finally {
    client.release();
  }
};

exports.regenerateGeneratedLicense = async (req, res) => {
  const client = await pool.connect();
  try {
    const companyName = String(req.body.companyName || '').trim();
    const customerName = String(req.body.customerName || '').trim();
    const projectId = String(req.body.projectId || '').trim();
    const licenseDays = Number(req.body.licenseDays);
    const machineInfo = req.body.machineRequest;
    if (!companyName || !customerName || !projectId || !machineInfo) {
      return res.status(400).json({ message: 'Company, customer, project, and machine details are required' });
    }
    await client.query('BEGIN');
    const existingResult = await client.query(
      `SELECT * FROM ${schema}.generated_licenses WHERE id=$1 FOR UPDATE`,
      [req.params.id],
    );
    if (!existingResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Generated license not found' });
    }
    const projectResult = await client.query(`SELECT id, name, version FROM ${schema}.products WHERE id=$1`, [projectId]);
    if (!projectResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Selected project was not found' });
    }
    const privateKey = (process.env.TOOLCRIB_LICENSE_PRIVATE_KEY || process.env.ED25519_PRIVATE_KEY)?.replace(/\\n/g, '\n');
    const existing = existingResult.rows[0];
    const licensePeriod = String(req.body.licensePeriod || existing.license_period || (licenseDays <= 0 ? '0' : 'custom'));
    const item = generateOneLicense({
      companyName,
      customerName,
      licenseDays,
      licensePeriod,
      project: projectResult.rows[0],
      privateKey,
      machineInfo,
      issuedAt: Number(existing.license_days) === licenseDays && existing.start_date ? new Date(existing.start_date) : undefined,
    });
    const oldLicense = await client.query(
      `SELECT id FROM ${schema}.licenses
       WHERE generated_license_id=$1 OR license_key=$2
       ORDER BY CASE WHEN generated_license_id=$1 THEN 0 ELSE 1 END
       LIMIT 1 FOR UPDATE`,
      [existing.id, existing.encoded_license],
    );
    const license = await persistGeneratedLicense(client, {
      id: existing.id,
      licenseRecordId: oldLicense.rows[0]?.id || createId(),
      previousLicenseKey: existing.encoded_license,
      companyName,
      customerName,
      project: projectResult.rows[0],
      item,
      privateKey,
      generatedBy: existing.generated_by,
    });
    await client.query('COMMIT');
    res.json(license);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error regenerating license:', error);
    const invalidInput = /required|MAC address|machine identity|fingerprint|unique|maximum|whole number|configured/i.test(error.message);
    res.status(invalidInput ? 400 : error.code === '23505' ? 409 : 500).json({ message: 'Error regenerating license', error: error.message });
  } finally {
    client.release();
  }
};

exports.getLicensePublicKey = (req, res) => {
  try {
    const privateKey = (process.env.TOOLCRIB_LICENSE_PRIVATE_KEY || process.env.ED25519_PRIVATE_KEY)?.replace(/\\n/g, '\n');
    if (!privateKey) return res.status(503).json({ message: 'License signing key is not configured.' });
    res.json({ algorithm: 'Ed25519', encoding: 'base64url', publicKey: getPublicKeyBase64Url(privateKey) });
  } catch (error) {
    res.status(500).json({ message: 'Unable to derive license verification key', error: error.message });
  }
};

exports.getGeneratedLicenses = async (req, res) => {
  try {
    const result = await query(`SELECT * FROM ${schema}.generated_licenses ORDER BY created_at DESC`);
    res.json(result.rows.map(fromRow));
  } catch (error) {
    res.status(500).json({ message: 'Error fetching generated licenses', error: error.message });
  }
};

exports.getLicenseTable = async (req, res) => {
  try {
    await expireLicenses();
    const result = await query(
      `SELECT g.id AS generated_id, g.company_name AS generated_company, g.customer_name AS generated_customer,
              g.mac_address AS generated_mac, g.machine_info AS generated_machine_info, g.number_of_licenses AS generated_count, g.license_period,
              g.license_days, g.project_id AS generated_project_id, g.start_date AS generated_start, g.expiry_date AS generated_expiry,
              g.status AS generated_status, g.encoded_license, g.signed_license,
              l.id AS license_id, l.user_id, l.product_id, l.status AS license_status, l.activations,
              l.max_activations, l.type AS license_type, l.start_date AS license_start, l.expiry_date AS license_expiry,
              u.name AS user_name, p.name AS product_name, p.name AS project_name, p.version AS project_version
       FROM ${schema}.generated_licenses g
       LEFT JOIN ${schema}.licenses l ON l.license_key = g.encoded_license
       LEFT JOIN ${schema}.users u ON u.id = l.user_id
      LEFT JOIN ${schema}.products p ON p.id = COALESCE(g.project_id,l.product_id)
       ORDER BY g.created_at DESC`,
    );
    const generatedKeys = new Set(result.rows.map((row) => row.encoded_license));
    const rows = result.rows.map((row) => {
      const expiryDate = row.generated_expiry || row.license_expiry || null;
      const status = row.generated_status === 'revoked' || row.license_status === 'revoked' ? 'revoked' : expiryDate && new Date(expiryDate) <= new Date() ? 'expired' : 'active';
      return {
        _id: row.generated_id, licenseRecordId: row.license_id,
        customerName: row.generated_customer || row.user_name || '—', companyName: row.generated_company || '—',
        status, numberOfLicenses: row.generated_count || row.max_activations || 1,
        licensePeriod: row.license_period || row.license_type || '—', licenseDays: row.license_days,
        projectId: row.generated_project_id || row.product_id || null, projectName: row.project_name || null, projectVersion: row.project_version || null,
        startDate: row.generated_start || row.license_start, expiryDate,
        daysUntilExpiry: expiryDate ? Math.ceil((new Date(expiryDate) - Date.now()) / 86400000) : null,
        encodedLicense: row.encoded_license, macAddress: row.generated_mac || '—', machineInfo: row.generated_machine_info || {}, fingerprint: row.generated_machine_info?.fingerprint || null,
      };
    });
    const legacy = await query(
      `SELECT l.*, u.name AS user_name, p.name AS product_name, p.name AS project_name, p.version AS project_version FROM ${schema}.licenses l
       LEFT JOIN ${schema}.users u ON u.id = l.user_id LEFT JOIN ${schema}.products p ON p.id = l.product_id
       WHERE NOT EXISTS (SELECT 1 FROM ${schema}.generated_licenses g WHERE g.encoded_license = l.license_key)
       ORDER BY l.created_at DESC`,
    );
    for (const row of legacy.rows) {
      if (generatedKeys.has(row.license_key)) continue;
      const expiryDate = row.expiry_date || null;
      rows.push({ _id: row.id, licenseRecordId: row.id, customerName: row.customer_name || row.user_name || '—', companyName: row.company_name || '—', status: row.status, numberOfLicenses: row.number_of_licenses || row.max_activations || 1, licensePeriod: row.type || '—', licenseDays: row.license_days, projectId: row.product_id || null, projectName: row.project_name || null, projectVersion: row.project_version || null, startDate: row.start_date, expiryDate, daysUntilExpiry: expiryDate ? Math.ceil((new Date(expiryDate) - Date.now()) / 86400000) : null, encodedLicense: row.license_key, macAddress: row.mac_address || '—', machineInfo: row.machine_info || {}, fingerprint: row.machine_info?.fingerprint || null });
    }
    res.json(rows);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching license table', error: error.message });
  }
};

exports.getLicenseDetails = async (req, res) => {
  try {
    await expireLicenses();
    const result = await query(
      `SELECT g.*, l.id AS license_record_id, l.status AS license_status, l.type AS stored_license_type,
              l.number_of_licenses AS stored_license_count, l.max_activations, l.license_days AS stored_license_days,
              l.start_date AS stored_start_date, l.expiry_date AS stored_expiry_date,
              l.activations, u.name AS user_name, p.name AS product_name, p.name AS project_name, p.version AS project_version
       FROM ${schema}.generated_licenses g
       LEFT JOIN ${schema}.licenses l ON l.license_key=g.encoded_license
       LEFT JOIN ${schema}.users u ON u.id=l.user_id
      LEFT JOIN ${schema}.products p ON p.id=COALESCE(g.project_id,l.product_id)
       WHERE g.id=$1 OR l.id=$1
       LIMIT 1`, [req.params.id],
    );
    if (result.rowCount) {
      const row = result.rows[0];
      const payload = getSignedPayload(row.signed_license, row.encoded_license);
      const privateKey = (process.env.TOOLCRIB_LICENSE_PRIVATE_KEY || process.env.ED25519_PRIVATE_KEY)?.replace(/\\n/g, '\n');
      const projectName = row.project_name || row.product_name;
      const downloadJson = getDownloadDocument({
        stored: row.signed_license?.downloadJson,
        licenseId: row.id,
        machineInfo: row.machine_info,
        payload,
        project: projectName,
        expiresAt: row.expiry_date || payload?.expires_at,
        privateKey,
      });
      return res.json({
        ...fromRow(row), id: row.id, licenseRecordId: row.license_record_id,
        canRegenerate: true,
        companyName: row.company_name, customerName: row.customer_name, macAddress: row.mac_address,
        machineInfo: row.machine_info && Object.keys(row.machine_info).length ? row.machine_info : { macAddress: row.mac_address },
        numberOfLicenses: row.number_of_licenses || row.stored_license_count || row.max_activations || 1,
        licensePeriod: row.license_period || row.stored_license_type, licenseDays: row.license_days ?? row.stored_license_days,
        startDate: row.start_date || row.stored_start_date, expiryDate: row.expiry_date || row.stored_expiry_date,
        licenseKey: row.encoded_license, licenseStatus: row.license_status || row.status,
        userName: row.user_name, productName: row.product_name,
        projectId: row.project_id || null, projectName: row.project_name || row.product_name || null, projectVersion: row.project_version || null,
        payload, signature: downloadJson?.Signature || downloadJson?.signature || null, payloadSignature: row.signed_license?.signature || null, downloadJson,
      });
    }
    const legacy = await query(
      `SELECT l.*, u.name AS user_name, p.name AS product_name, p.name AS project_name, p.version AS project_version
       FROM ${schema}.licenses l LEFT JOIN ${schema}.users u ON u.id=l.user_id
       LEFT JOIN ${schema}.products p ON p.id=l.product_id WHERE l.id=$1`, [req.params.id],
    );
    if (!legacy.rowCount) return res.status(404).json({ message: 'License not found' });
    const row = legacy.rows[0];
    const generated = await query(`SELECT id, license_period, license_days, expiry_date, signed_license FROM ${schema}.generated_licenses WHERE encoded_license=$1 OR id=$2 LIMIT 1`, [row.license_key, row.generated_license_id]);
    const signedLicense = generated.rows[0]?.signed_license;
    const payload = getSignedPayload(signedLicense, row.license_key);
    const privateKey = (process.env.TOOLCRIB_LICENSE_PRIVATE_KEY || process.env.ED25519_PRIVATE_KEY)?.replace(/\\n/g, '\n');
    const projectName = row.project_name || row.product_name;
    const downloadJson = getDownloadDocument({
      stored: signedLicense?.downloadJson,
      licenseId: generated.rows[0]?.id || row.id,
      machineInfo: row.machine_info,
      payload,
      project: projectName,
      expiresAt: generated.rows[0]?.expiry_date || row.expiry_date || payload?.expires_at,
      privateKey,
    });
    res.json({
      ...fromRow(row), id: row.id, licenseRecordId: row.id, licenseStatus: row.status,
      canRegenerate: false,
      companyName: row.company_name, customerName: row.customer_name, macAddress: row.mac_address,
      numberOfLicenses: row.number_of_licenses || row.max_activations || 1,
      licensePeriod: generated.rows[0]?.license_period || row.type,
      licenseDays: generated.rows[0]?.license_days ?? row.license_days,
      projectId: row.product_id, projectName: row.project_name || null, projectVersion: row.project_version || null,
      licenseKey: row.license_key, payload,
      signature: downloadJson?.Signature || downloadJson?.signature || null, payloadSignature: signedLicense?.signature || null, downloadJson, userName: row.user_name, productName: row.product_name,
    });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching license details', error: error.message });
  }
};

exports.updateLicenseDetails = async (req, res) => {
  const client = await pool.connect();
  try {
    const companyName = String(req.body.companyName || '').trim();
    const customerName = String(req.body.customerName || '').trim();
    if (!companyName || !customerName) return res.status(400).json({ message: 'Customer name and company name are required' });
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT g.*, p.name AS project_name, p.version AS project_version
       FROM ${schema}.generated_licenses g
       LEFT JOIN ${schema}.products p ON p.id=g.project_id
       LEFT JOIN ${schema}.licenses l ON l.license_key=g.encoded_license
       WHERE g.id=$1 OR l.id=$1
       LIMIT 1 FOR UPDATE OF g`,
      [req.params.id],
    );
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Generated license not found; this license cannot be re-signed' });
    }
    const existing = result.rows[0];
    if (!existing.project_id || !existing.project_name || !existing.project_version) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'The license project is unavailable, so the signed license cannot be regenerated' });
    }
    const privateKey = (process.env.TOOLCRIB_LICENSE_PRIVATE_KEY || process.env.ED25519_PRIVATE_KEY)?.replace(/\\n/g, '\n');
    const license = await replaceGeneratedLicense(client, {
      existing,
      companyName,
      customerName,
      project: { id: existing.project_id, name: existing.project_name, version: existing.project_version },
      machineInfo: existing.machine_info,
      privateKey,
    });
    await client.query('COMMIT');
    return res.json(license);
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ message: 'Error updating license details', error: error.message });
  } finally {
    client.release();
  }
};

exports.createLicense = async (req, res) => {
  try {
    const id = createId();
    const result = await query(`INSERT INTO ${schema}.licenses (id, license_key, type, user_id, product_id, start_date, expiry_date, status, max_activations) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`, [id, crypto.randomBytes(16).toString('hex'), req.body.type, req.body.userId || null, req.body.productId || null, req.body.startDate || new Date(), req.body.expiryDate || null, req.body.status || 'active', req.body.maxActivations || 1]);
    res.status(201).json(fromRow(result.rows[0]));
  } catch (error) {
    res.status(500).json({ message: 'Error creating license', error: error.message });
  }
};

exports.getAllLicenses = async (req, res) => {
  try {
    const result = await query(`SELECT l.*, u.name AS user_name, u.email AS user_email, p.name AS product_name FROM ${schema}.licenses l LEFT JOIN ${schema}.users u ON u.id=l.user_id LEFT JOIN ${schema}.products p ON p.id=l.product_id ORDER BY l.created_at DESC`);
    res.json(result.rows.map((row) => ({ ...fromRow(row), userId: row.user_id ? { _id: row.user_id, name: row.user_name, email: row.user_email } : null, productId: row.product_id ? { _id: row.product_id, name: row.product_name } : null })));
  } catch (error) {
    res.status(500).json({ message: 'Error fetching licenses', error: error.message });
  }
};

exports.getLicenseById = async (req, res) => {
  try {
    const result = await query(`SELECT * FROM ${schema}.licenses WHERE id=$1`, [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ message: 'License not found' });
    res.json(fromRow(result.rows[0]));
  } catch (error) {
    res.status(500).json({ message: 'Error fetching license', error: error.message });
  }
};

exports.updateLicense = async (req, res) => {
  try {
    const result = await query(`UPDATE ${schema}.licenses SET type=COALESCE($2,type), status=COALESCE($3,status), expiry_date=COALESCE($4,expiry_date), updated_at=now() WHERE id=$1 RETURNING *`, [req.params.id, req.body.type || null, req.body.status || null, req.body.expiryDate || null]);
    if (!result.rowCount) return res.status(404).json({ message: 'License not found' });
    res.json(fromRow(result.rows[0]));
  } catch (error) {
    res.status(500).json({ message: 'Error updating license', error: error.message });
  }
};

exports.deleteLicense = async (req, res) => {
  try {
    const result = await query(`DELETE FROM ${schema}.licenses WHERE id=$1 RETURNING id`, [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ message: 'License not found' });
    res.json({ message: 'License deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Error deleting license', error: error.message });
  }
};

exports.validateLicense = async (req, res) => {
  try {
    const { licenseKey, machineId } = req.body || {};
    const result = await query(`SELECT * FROM ${schema}.licenses WHERE license_key=$1`, [licenseKey]);
    if (!result.rowCount) return res.status(404).json({ message: 'Invalid license key' });
    const license = fromRow(result.rows[0]);
    if (license.status === 'active' && license.expiryDate && new Date(license.expiryDate) <= new Date()) {
      const expired = await query(`UPDATE ${schema}.licenses SET status='expired', updated_at=now() WHERE id=$1 RETURNING *`, [license._id]);
      license.status = 'expired';
      Object.assign(license, fromRow(expired.rows[0]));
    }
    if (license.status !== 'active') return res.status(400).json({ message: 'License is not active' });
    const expectedMac = license.macAddress ? normalizeMac(license.macAddress) : null;
    if (expectedMac && machineId && normalizeMac(machineId) !== expectedMac) return res.status(403).json({ message: 'License is bound to a different MAC address' });
    const activations = license.activations || [];
    if (machineId && activations.length && !activations.some((activation) => activation.deviceId === machineId || activation.deviceId === expectedMac)) {
      return res.status(400).json({ message: 'License not activated on this machine' });
    }
    res.json({ message: 'License is valid', license });
  } catch (error) {
    res.status(500).json({ message: 'Error validating license', error: error.message });
  }
};

exports.activateLicense = async (req, res) => {
  const client = await pool.connect();
  try {
    const licenseKey = req.params.licenseKey;
    const requestedMac = req.body?.macAddress || req.body?.machineId;
    if (!requestedMac) return res.status(400).json({ message: 'MAC address is required' });
    let macAddress;
    try { macAddress = normalizeMac(requestedMac); } catch { return res.status(400).json({ message: 'A valid MAC address is required' }); }
    await client.query('BEGIN');
    const result = await client.query(`SELECT * FROM ${schema}.licenses WHERE license_key=$1 FOR UPDATE`, [licenseKey]);
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Invalid license key' });
    }
    const license = fromRow(result.rows[0]);
    if (license.status === 'active' && license.expiryDate && new Date(license.expiryDate) <= new Date()) {
      await client.query(`UPDATE ${schema}.licenses SET status='expired', updated_at=now() WHERE id=$1`, [license._id]);
      await client.query('COMMIT');
      return res.status(400).json({ message: 'License has expired' });
    }
    if (license.status !== 'active') {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'License is not active' });
    }
    if (license.macAddress && normalizeMac(license.macAddress) !== macAddress) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'License is bound to a different MAC address' });
    }
    const activations = license.activations || [];
    if (activations.some((activation) => activation.deviceId === macAddress)) {
      await client.query('COMMIT');
      return res.json({ message: 'License already activated on this machine', license });
    }
    if (activations.length >= license.maxActivations) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Maximum activations reached' });
    }
    const updated = await client.query(`UPDATE ${schema}.licenses SET activations=activations || $2::jsonb, updated_at=now() WHERE id=$1 RETURNING *`, [license._id, JSON.stringify([{ deviceId: macAddress, activatedAt: new Date() }])]);
    await client.query('COMMIT');
    res.json({ message: 'License activated successfully', license: fromRow(updated.rows[0]) });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ message: 'Error activating license', error: error.message });
  } finally {
    client.release();
  }
};

exports.getUserLicenses = async (req, res) => {
  try {
    const result = await query(`SELECT * FROM ${schema}.licenses WHERE user_id=$1 ORDER BY created_at DESC`, [req.user.id]);
    res.json(result.rows.map(fromRow));
  } catch (error) {
    res.status(500).json({ message: 'Error fetching user licenses', error: error.message });
  }
};
