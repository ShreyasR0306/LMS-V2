const express = require('express');
const router = express.Router();
const licenseController = require('../controllers/licenseController');
const { authenticateToken, authorizeRole } = require('../middleware/auth');

// Move the /user route to the top
router.get('/user', authenticateToken, (req, res, next) => {
  console.log('Authenticated user in /user route:', req.user);
  next();
}, licenseController.getUserLicenses);
router.get('/machine-mac', authenticateToken, authorizeRole(['admin']), licenseController.getMachineMacAddress);
router.get('/public-key', licenseController.getLicensePublicKey);
router.post('/generate-encoded', authenticateToken, authorizeRole(['admin']), licenseController.generateEncodedLicense);
router.get('/generated', authenticateToken, authorizeRole(['admin']), licenseController.getGeneratedLicenses);
router.put('/generated/:id/regenerate', authenticateToken, authorizeRole(['admin']), licenseController.regenerateGeneratedLicense);
router.get('/generated/:id/details', authenticateToken, authorizeRole(['admin']), licenseController.getLicenseDetails);
router.put('/generated/:id/details', authenticateToken, authorizeRole(['admin']), licenseController.updateLicenseDetails);
router.get('/table', authenticateToken, authorizeRole(['admin']), licenseController.getLicenseTable);
router.get('/validate/:licenseKey', licenseController.validateLicense);
router.post('/activate/:licenseKey', licenseController.activateLicense);
router.post('/validate', licenseController.validateLicense);

router.post('/', authenticateToken, authorizeRole(['admin']), licenseController.createLicense);
router.get('/', authenticateToken, licenseController.getAllLicenses);
router.get('/:id', authenticateToken, licenseController.getLicenseById);
router.put('/:id', authenticateToken, authorizeRole(['admin']), licenseController.updateLicense);
router.delete('/:id', authenticateToken, authorizeRole(['admin']), licenseController.deleteLicense);
module.exports = router;