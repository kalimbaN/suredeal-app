const listingService = require('../../services/listings/listing.service');
const { successResponse, errorResponse, paginate } = require('../../utils/response');

class ListingController {
  async createListing(req, res) {
    try {
      const listing = await listingService.createListing(req.user.id, req.body);
      successResponse(res, 201, 'Listing created successfully', { listing });
    } catch (error) {
      errorResponse(res, 400, error.message);
    }
  }
  
  async getListings(req, res) {
    try {
      const result = await listingService.getListings(req.query);
      successResponse(res, 200, 'Listings retrieved', result);
    } catch (error) {
      errorResponse(res, 400, error.message);
    }
  }
  
  async getListingById(req, res) {
    try {
      const listing = await listingService.getListingById(req.params.id);
      successResponse(res, 200, 'Listing retrieved', { listing });
    } catch (error) {
      errorResponse(res, 404, error.message);
    }
  }
}

module.exports = new ListingController();
