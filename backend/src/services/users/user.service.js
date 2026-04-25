const { pool } = require('../../config/database');

class UserService {
  async getProfile(userId) {
    const result = await pool.query(
      `SELECT u.id, u.email, u.phone, u.full_name, u.user_type, u.is_verified, u.created_at,
              up.bio, up.avatar_url, up.rating, up.total_reviews, up.response_rate,
              up.business_name, up.verification_status,
              p.name as province, d.name as district
       FROM users u
       LEFT JOIN user_profiles up ON u.id = up.user_id
       LEFT JOIN provinces p ON u.province_id = p.id
       LEFT JOIN districts d ON u.district_id = d.id
       WHERE u.id = $1 AND u.deleted_at IS NULL`,
      [userId]
    );
    
    if (result.rows.length === 0) {
      throw new Error('User not found');
    }
    
    return result.rows[0];
  }
  
  async updateProfile(userId, profileData) {
    const { bio, business_name, province_id, district_id } = profileData;
    
    // Check if profile exists
    const profileExists = await pool.query(
      'SELECT id FROM user_profiles WHERE user_id = $1',
      [userId]
    );
    
    if (profileExists.rows.length === 0) {
      // Create profile
      await pool.query(
        `INSERT INTO user_profiles (user_id, bio, business_name, province_id, district_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [userId, bio, business_name, province_id, district_id]
      );
    } else {
      // Update profile
      await pool.query(
        `UPDATE user_profiles 
         SET bio = COALESCE($1, bio),
             business_name = COALESCE($2, business_name),
             province_id = COALESCE($3, province_id),
             district_id = COALESCE($4, district_id),
             updated_at = NOW()
         WHERE user_id = $5`,
        [bio, business_name, province_id, district_id, userId]
      );
    }
    
    return this.getProfile(userId);
  }
  
  async getUserListings(userId, page = 1, limit = 20) {
    const offset = (page - 1) * limit;
    
    const result = await pool.query(
      `SELECT l.id, l.title, l.price, l.status, l.view_count, l.lead_count,
              l.created_at, l.expires_at,
              mc.name as category_name,
              p.name as province_name
       FROM listings l
       JOIN main_categories mc ON l.main_category_id = mc.id
       JOIN provinces p ON l.province_id = p.id
       WHERE l.user_id = $1 AND l.deleted_at IS NULL
       ORDER BY l.created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    );
    
    const countResult = await pool.query(
      'SELECT COUNT(*) as total FROM listings WHERE user_id = $1 AND deleted_at IS NULL',
      [userId]
    );
    
    return {
      listings: result.rows,
      pagination: {
        page,
        limit,
        total: parseInt(countResult.rows[0].total),
        pages: Math.ceil(countResult.rows[0].total / limit)
      }
    };
  }
}

module.exports = new UserService();
