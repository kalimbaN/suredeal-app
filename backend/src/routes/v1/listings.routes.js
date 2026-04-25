const express = require('express');
const router = express.Router();
const listingController = require('../../controllers/listings/listing.controller');
const { protect } = require('../../middleware/auth.middleware');

router.post('/', protect, listingController.createListing);
router.get('/', listingController.getListings);
router.get('/:id', listingController.getListingById);

module.exports = router;
