const express = require('express');
const router = express.Router();
const searchController = require('../controllers/searchController');
const { ensureAuthenticated, ensurePasswordChanged } = require('../middlewares/authMiddleware');

router.use(ensureAuthenticated);
router.use(ensurePasswordChanged);

router.get('/', searchController.globalSearch);

module.exports = router;
