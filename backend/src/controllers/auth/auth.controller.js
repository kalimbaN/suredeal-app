const authService = require('../../services/auth/auth.service');
const { successResponse, errorResponse } = require('../../utils/response');

class AuthController {
  async register(req, res) {
    try {
      const result = await authService.register(req.body);
      successResponse(res, 201, 'User registered successfully', result);
    } catch (error) {
      errorResponse(res, 400, error.message);
    }
  }
  
  async login(req, res) {
    try {
      const { email, password } = req.body;
      const result = await authService.login(email, password);
      successResponse(res, 200, 'Login successful', result);
    } catch (error) {
      errorResponse(res, 401, error.message);
    }
  }
  
  async refresh(req, res) {
    try {
      const { refreshToken } = req.body;
      const result = await authService.refreshToken(refreshToken);
      successResponse(res, 200, 'Token refreshed', result);
    } catch (error) {
      errorResponse(res, 401, error.message);
    }
  }
}

module.exports = new AuthController();
