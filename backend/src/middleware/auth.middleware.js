const { verifyToken } = require('../utils/jwt');
const { errorResponse } = require('../utils/response');
const { pool } = require('../config/database');

const protect = async (req, res, next) => {
  try {
    let token;
    
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    }
    
    if (!token) {
      return errorResponse(res, 401, 'Not authorized, no token');
    }
    
    const decoded = verifyToken(token);
    
    if (!decoded) {
      return errorResponse(res, 401, 'Not authorized, invalid token');
    }
    
    // Get user from database
    const result = await pool.query(
      'SELECT id, email, full_name, user_type, is_active, is_suspended FROM users WHERE id = $1 AND deleted_at IS NULL',
      [decoded.id]
    );
    
    if (result.rows.length === 0) {
      return errorResponse(res, 401, 'User not found');
    }
    
    const user = result.rows[0];
    
    if (!user.is_active || user.is_suspended) {
      return errorResponse(res, 401, 'Account is suspended or inactive');
    }
    
    // Get user roles
    const rolesResult = await pool.query(
      'SELECT role FROM user_roles WHERE user_id = $1 AND is_active = true',
      [user.id]
    );
    
    user.roles = rolesResult.rows.map(r => r.role);
    req.user = user;
    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    return errorResponse(res, 401, 'Not authorized');
  }
};

const restrictTo = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !req.user.roles) {
      return errorResponse(res, 403, 'Access denied');
    }
    
    const hasRole = req.user.roles.some(role => roles.includes(role));
    
    if (!hasRole) {
      return errorResponse(res, 403, 'Access denied');
    }
    
    next();
  };
};

module.exports = { protect, restrictTo };
