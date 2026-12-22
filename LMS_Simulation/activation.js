const LicenseManager = require('../LMS_Client/licenseManager');
const path = require('path');
const fs = require('fs');

// Configuration
const API_URL = 'http://172.18.7.89:5000/api/licenses';
const LICENSE_FILE_PATH = path.join(__dirname, 'license.txt');
const LICENSE_KEY = 'an10ypfuzg8zhki92twrm';

// Initialize LicenseManager
const licenseManager = new LicenseManager(API_URL, LICENSE_FILE_PATH);

// Function to check and activate the license
async function checkAndActivateLicense() {
    try {
        console.log('Checking for existing license...');
        
        // Check if the license file exists and is valid
        if (fs.existsSync(LICENSE_FILE_PATH)) {
            console.log('License file found, verifying...');
            const isValid = await licenseManager.verifyLicense();
            if (isValid) {
                console.log('✅ License is already activated and valid. Access granted to the application.');
                return true;
            }
            console.log('License file exists but is not valid, attempting to activate...');
        } else {
            console.log('No existing license file found, attempting to activate...');
        }

        // If not activated or invalid, attempt to activate the license
        console.log(`Attempting to activate license: ${LICENSE_KEY}`);
        const activationResponse = await licenseManager.activateLicense(LICENSE_KEY);
        console.log('✅ License activated successfully. Access granted to the application.');
        return true;
    } catch (error) {
        console.error('❌ Failed to activate the license:', error.response?.data?.message || error.message);
        console.error('Error details:', error);
        return false;
    }
}

// Function to regularly check license validity
async function checkLicenseValidity() {
    try {
        const isValid = await licenseManager.verifyLicense();
        
        if (!isValid) {
            console.log('License is invalid or has expired. Access denied.');
        } else {
            console.log('License is valid. Access granted to the application.');
        }
    } catch (error) {
        console.error('Error checking license validity:', error.message);
    }
}

// Main application flow
async function runApplication() {
    try {
        console.log('🚀 Starting license activation process...');
        const activated = await checkAndActivateLicense();
        
        if (activated) {
            // Start the main application logic here
            console.log('🚀 Application started successfully!');
            
            // Example: Check license validity every 5 minutes
            setInterval(async () => {
                const isValid = await licenseManager.verifyLicense();
                console.log(`[${new Date().toISOString()}] License check: ${isValid ? '✅ Valid' : '❌ Invalid'}`);
            }, 5 * 60 * 1000);
        } else {
            console.error('❌ Application cannot start due to license activation failure');
            process.exit(1);
        }
    } catch (error) {
        console.error('❌ Fatal error:', error);
        process.exit(1);
    }
}

// Start the application
runApplication();