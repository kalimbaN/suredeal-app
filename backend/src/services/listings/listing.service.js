const { pool } = require('../../config/database');

class ListingService {
  async createListing(userId, listingData) {
    const {
      main_category_id,
      title,
      description,
      province_id,
      district_id,
      price,
      duration_days = 14,
      images = []
    } = listingData;
    
    // Get listing fee from pricing
    const pricing = await pool.query(
      `SELECT fee_amount FROM category_pricing 
       WHERE main_category_id = $1 AND pricing_type = 'listing_fee' AND is_active = true
       LIMIT 1`,
      [main_category_id]
    );
    
    const listingFee = pricing.rows[0]?.fee_amount || 2000;
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + duration_days);
    
    const result = await pool.query(
      `INSERT INTO listings (
        user_id, main_category_id, title, description, 
        province_id, district_id, price, duration_days, 
        expires_at, listing_fee_amount, status, images
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending_payment', $11)
      RETURNING id, title, status, listing_fee_amount`,
      [userId, main_category_id, title, description, province_id, district_id, 
       price, duration_days, expiresAt, listingFee, images]
    );
    
    return result.rows[0];
  }
  
  async getListings(filters = {}) {
    let query = `
      SELECT l.id, l.title, l.description, l.price, l.images, l.view_count,
             l.created_at, l.status, l.visibility_level,
             mc.name as category_name, mc.slug as category_slug,
             u.full_name as provider_name, u.id as provider_id,
             p.name as province_name, d.name as district_name
      FROM listings l
      JOIN main_categories mc ON l.main_category_id = mc.id
      JOIN users u ON l.user_id = u.id
      JOIN provinces p ON l.province_id = p.id
      JOIN districts d ON l.district_id = d.id
      WHERE l.status = 'active' AND l.deleted_at IS NULL
    `;
    
    const values = [];
    let paramCount = 1;
    
    if (filters.category_id) {
      query += ` AND l.main_category_id = $${paramCount}`;
      values.push(filters.category_id);
      paramCount++;
    }
    
    if (filters.province_id) {
      query += ` AND l.province_id = $${paramCount}`;
      values.push(filters.province_id);
      paramCount++;
    }
    
    if (filters.district_id) {
      query += ` AND l.district_id = $${paramCount}`;
      values.push(filters.district_id);
      paramCount++;
    }
    
    if (filters.min_price) {
      query += ` AND l.price >= $${paramCount}`;
      values.push(filters.min_price);
      paramCount++;
    }
    
    if (filters.max_price) {
      query += ` AND l.price <= $${paramCount}`;
      values.push(filters.max_price);
      paramCount++;
    }
    
    if (filters.search) {
      query += ` AND (l.title ILIKE $${paramCount} OR l.description ILIKE $${paramCount})`;
      values.push(`%${filters.search}%`);
      paramCount++;
    }
    
    // Sorting
    const sortField = filters.sort_by || 'created_at';
    const sortOrder = filters.sort_order || 'DESC';
    query += ` ORDER BY l.${sortField} ${sortOrder}`;
    
    // Pagination
    const limit = parseInt(filters.limit) || 20;
    const page = parseInt(filters.page) || 1;
    const offset = (page - 1) * limit;
    
    query += ` LIMIT $${paramCount} OFFSET $${paramCount + 1}`;
    values.push(limit, offset);
    
    const result = await pool.query(query, values);
    
    // Get total count
    const countQuery = query.replace(
      /SELECT.*FROM/,
      'SELECT COUNT(*) as total FROM'
    ).replace(/ORDER BY.*$/, '');
    
    const countResult = await pool.query(countQuery, values.slice(0, -2));
    
    return {
      listings: result.rows,
      pagination: {
        page,
        limit,
        total: parseInt(countResult.rows[0]?.total || 0),
        pages: Math.ceil((countResult.rows[0]?.total || 0) / limit)
      }
    };
  }
  
  async getListingById(listingId) {
    // Increment view count
    await pool.query(
      'UPDATE listings SET view_count = view_count + 1 WHERE id = $1',
      [listingId]
    );
    
    const result = await pool.query(
      `SELECT l.*, 
              mc.name as category_name, mc.slug as category_slug,
              u.full_name as provider_name, u.id as provider_id, u.phone as provider_phone,
              u.is_verified as provider_verified,
              up.rating as provider_rating, up.total_reviews,
              p.name as province_name, d.name as district_name,
              s.name as sector_name, v.name as village_name
       FROM listings l
       JOIN main_categories mc ON l.main_category_id = mc.id
       JOIN users u ON l.user_id = u.id
       LEFT JOIN user_profiles up ON u.id = up.user_id
       JOIN provinces p ON l.province_id = p.id
       JOIN districts d ON l.district_id = d.id
       LEFT JOIN sectors s ON l.sector_id = s.id
       LEFT JOIN villages v ON l.village_id = v.id
       WHERE l.id = $1 AND l.deleted_at IS NULL`,
      [listingId]
    );
    
    if (result.rows.length === 0) {
      throw new Error('Listing not found');
    }
    
    return result.rows[0];
  }
}

module.exports = new ListingService();
