const express = require('express');
const router = express.Router();
const userController = require('../../controllers/users/user.controller');
const { protect } = require('../../middleware/auth.middleware');

router.get('/profile', protect, userController.getProfile);
router.put('/profile', protect, userController.updateProfile);
router.get('/:id', userController.getUserById);
router.get('/:id/listings', userController.getUserListings);

module.exports = router;
