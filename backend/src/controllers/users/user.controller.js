const userService = require('../../services/users/user.service');
const { successResponse, errorResponse } = require('../../utils/response');

class UserController {
  async getProfile(req, res) {
    try {
      const profile = await userService.getProfile(req.user.id);
      successResponse(res, 200, 'Profile retrieved', { user: profile });
    } catch (error) {
      errorResponse(res, 404, error.message);
    }
  }
  
  async updateProfile(req, res) {
    try {
      const profile = await userService.updateProfile(req.user.id, req.body);
      successResponse(res, 200, 'Profile updated', { user: profile });
    } catch (error) {
      errorResponse(res, 400, error.message);
    }
  }
  
  async getUserById(req, res) {
    try {
      const profile = await userService.getProfile(req.params.id);
      successResponse(res, 200, 'User retrieved', { user: profile });
    } catch (error) {
      errorResponse(res, 404, error.message);
    }
  }
  
  async getUserListings(req, res) {
    try {
      const { page, limit } = req.query;
      const result = await userService.getUserListings(req.params.id, page, limit);
      successResponse(res, 200, 'Listings retrieved', result);
    } catch (error) {
      errorResponse(res, 400, error.message);
    }
  }
}

module.exports = new UserController();
