const crypto = require('crypto');
const fs = require('fs');

const ensureRuntimeSigningKey = (environment = process.env) => {
  if (environment.TOOLCRIB_LICENSE_PRIVATE_KEY || environment.ED25519_PRIVATE_KEY) return false;

  const configPath = environment.LMS_CONFIG_PATH;
  if (!configPath) return false;

  const privateKey = crypto.randomBytes(32).toString('base64url');
  fs.appendFileSync(configPath, `\nTOOLCRIB_LICENSE_PRIVATE_KEY=${privateKey}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  environment.TOOLCRIB_LICENSE_PRIVATE_KEY = privateKey;
  return true;
};

module.exports = { ensureRuntimeSigningKey };
