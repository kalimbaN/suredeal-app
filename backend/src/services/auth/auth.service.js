const { pool } = require('../../config/database');
const { hashPassword, comparePassword } = require('../../utils/password');
const { generateTokens } = require('../../utils/jwt');

class AuthService {
  async register(userData) {
    const { email, phone, password, full_name, user_type } = userData;
    
    // Check if user exists
    const existingUser = await pool.query(
      'SELECT id FROM users WHERE email = $1 OR phone = $2',
      [email, phone]
    );
    
    if (existingUser.rows.length > 0) {
      throw new Error('User already exists with this email or phone');
    }
    
    // Hash password
    const hashedPassword = await hashPassword(password);
    
    // Create user
    const result = await pool.query(
      `INSERT INTO users (email, phone, password_hash, full_name, user_type, is_verified, is_active)
       VALUES ($1, $2, $3, $4, $5, false, true)
       RETURNING id, email, phone, full_name, user_type, created_at`,
      [email, phone, hashedPassword, full_name, user_type]
    );
    
    const user = result.rows[0];
    
    // Create wallet for user
    await pool.query(
      'INSERT INTO wallets (user_id, balance) VALUES ($1, 0)',
      [user.id]
    );
    
    // Assign default user role
    await pool.query(
      'INSERT INTO user_roles (user_id, role) VALUES ($1, $2)',
      [user.id, 'user']
    );
    
    // Generate tokens
    const tokens = generateTokens({ ...user, roles: ['user'] });
    
    return { user, ...tokens };
  }
  
  async login(email, password) {
    // Find user
    const result = await pool.query(
      `SELECT id, email, phone, password_hash, full_name, user_type, is_active, is_suspended 
       FROM users WHERE email = $1 AND deleted_at IS NULL`,
      [email]
    );
    
    if (result.rows.length === 0) {
      throw new Error('Invalid credentials');
    }
    
    const user = result.rows[0];
    
    // Check if user is active
    if (!user.is_active || user.is_suspended) {
      throw new Error('Account is suspended or inactive');
    }
    
    // Verify password
    const isValidPassword = await comparePassword(password, user.password_hash);
    if (!isValidPassword) {
      throw new Error('Invalid credentials');
    }
    
    // Update last login
    await pool.query(
      'UPDATE users SET last_login_at = NOW(), login_count = login_count + 1 WHERE id = $1',
      [user.id]
    );
    
    // Get user roles
    const rolesResult = await pool.query(
      'SELECT role FROM user_roles WHERE user_id = $1 AND is_active = true',
      [user.id]
    );
    
    const roles = rolesResult.rows.map(r => r.role);
    user.roles = roles;
    
    // Generate tokens
    const tokens = generateTokens(user);
    
    return { user, ...tokens };
  }
  
  async refreshToken(refreshToken) {
    const { verifyRefreshToken } = require('../../utils/jwt');
    const decoded = verifyRefreshToken(refreshToken);
    
    if (!decoded) {
      throw new Error('Invalid refresh token');
    }
    
    const result = await pool.query(
      'SELECT id, email, full_name FROM users WHERE id = $1 AND deleted_at IS NULL',
      [decoded.id]
    );
    
    if (result.rows.length === 0) {
      throw new Error('User not found');
    }
    
    const user = result.rows[0];
    
    // Get user roles
    const rolesResult = await pool.query(
      'SELECT role FROM user_roles WHERE user_id = $1 AND is_active = true',
      [user.id]
    );
    
    user.roles = rolesResult.rows.map(r => r.role);
    
    const tokens = generateTokens(user);
    return tokens;
  }
}

module.exports = new AuthService();
