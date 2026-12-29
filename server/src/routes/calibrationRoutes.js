const express = require('express');
const router = express.Router();
const { logAttempt, markUsed } = require('../controllers/calibrationController');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);

router.post('/', logAttempt);
router.put('/used', markUsed);

module.exports = router;
