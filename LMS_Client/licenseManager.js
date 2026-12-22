const axios = require('axios');
const fs = require('fs');
const os = require('os');

class LicenseManager {
  constructor(apiUrl, licenseFilePath) {
    this.apiUrl = apiUrl;
    this.licenseFilePath = licenseFilePath;
  }

  async activateLicense(licenseKey) {
    try {
      const macAddress = this.getMacAddress();
      
      const response = await axios.post(
        `${this.apiUrl}/activate/${licenseKey}`,
        { macAddress },
        {
          headers: {
            'Content-Type': 'application/json'
          }
        }
      );
      
      console.log('License activation response:', response.data);
      
      // Store license information with machine ID
      const licenseData = {
        licenseKey: licenseKey,
        macAddress,
        activationData: response.data
      };
      fs.writeFileSync(this.licenseFilePath, JSON.stringify(licenseData));
      console.log('License data saved successfully');
      return response.data;
    } catch (error) {
      console.error('License activation failed:', error.response ? error.response.data : error.message);
      throw error;
    }
  }

  async verifyLicense() {
    if (!fs.existsSync(this.licenseFilePath)) {
      console.log('License file not found');
      return false;
    }

    const licenseData = JSON.parse(fs.readFileSync(this.licenseFilePath, 'utf8'));

    try {
      console.log('Sending verification request to backend');
      const response = await axios.post(`${this.apiUrl}/validate`, {
        licenseKey: licenseData.licenseKey,
        macAddress: licenseData.macAddress
      });
      console.log('Verification response:', response.data);
      return response.data.message === 'License is valid';
    } catch (error) {
      console.error('License verification failed:', error.response?.data?.message || error.message);
      return false;
    }
  }

  getMacAddress() {
    const networkInterfaces = os.networkInterfaces();
    for (const interfaces of Object.values(networkInterfaces)) {
      for (const network of interfaces || []) {
        if (network.mac && network.mac !== '00:00:00:00:00:00' && !network.internal) {
          return network.mac.toUpperCase().replace(/-/g, ':');
        }
      }
    }
    throw new Error('No non-internal MAC address found on this computer');
  }
}

module.exports = LicenseManager;