const licenseTextFields = ['LicenseId', 'Fingerprint', 'Project', 'Expiry', 'Signature'];

export const formatLicenseText = (document) => (
  JSON.stringify(
    Object.fromEntries(licenseTextFields.map((field) => [field, document?.[field] ?? null])),
    null,
    2,
  )
);
