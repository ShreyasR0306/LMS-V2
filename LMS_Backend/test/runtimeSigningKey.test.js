const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ensureRuntimeSigningKey } = require('../src/utils/runtimeSigningKey');
const { getPublicKeyBase64Url } = require('../src/utils/licenseTerms');

test('creates a persistent, installation-specific Ed25519 seed when no key is configured', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-signing-key-'));
  const configPath = path.join(directory, '.env');
  fs.writeFileSync(configPath, 'PGDATABASE="LMS"\n');

  try {
    const environment = { LMS_CONFIG_PATH: configPath };
    assert.equal(ensureRuntimeSigningKey(environment), true);
    const generatedKey = environment.TOOLCRIB_LICENSE_PRIVATE_KEY;
    assert.equal(Buffer.from(generatedKey, 'base64url').length, 32);
    assert.match(fs.readFileSync(configPath, 'utf8'), new RegExp(`TOOLCRIB_LICENSE_PRIVATE_KEY=${generatedKey}`));
    assert.equal(ensureRuntimeSigningKey(environment), false);
    assert.equal(environment.TOOLCRIB_LICENSE_PRIVATE_KEY, generatedKey);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('keeps an explicitly configured issuer key unchanged', () => {
  const environment = {
    LMS_CONFIG_PATH: path.join(os.tmpdir(), 'unused-lms-config'),
    TOOLCRIB_LICENSE_PRIVATE_KEY: crypto.randomBytes(32).toString('base64url'),
  };
  assert.equal(ensureRuntimeSigningKey(environment), false);
});

test('creates different signing keys for separate client installations', () => {
  const firstDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-client-key-a-'));
  const secondDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-client-key-b-'));
  const firstEnvironment = { LMS_CONFIG_PATH: path.join(firstDirectory, '.env') };
  const secondEnvironment = { LMS_CONFIG_PATH: path.join(secondDirectory, '.env') };
  fs.writeFileSync(firstEnvironment.LMS_CONFIG_PATH, '');
  fs.writeFileSync(secondEnvironment.LMS_CONFIG_PATH, '');

  try {
    ensureRuntimeSigningKey(firstEnvironment);
    ensureRuntimeSigningKey(secondEnvironment);
    assert.notEqual(firstEnvironment.TOOLCRIB_LICENSE_PRIVATE_KEY, secondEnvironment.TOOLCRIB_LICENSE_PRIVATE_KEY);
    assert.notEqual(
      getPublicKeyBase64Url(firstEnvironment.TOOLCRIB_LICENSE_PRIVATE_KEY),
      getPublicKeyBase64Url(secondEnvironment.TOOLCRIB_LICENSE_PRIVATE_KEY),
    );
  } finally {
    fs.rmSync(firstDirectory, { recursive: true, force: true });
    fs.rmSync(secondDirectory, { recursive: true, force: true });
  }
});
