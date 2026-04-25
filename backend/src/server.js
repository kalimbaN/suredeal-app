
const dotenv = require('dotenv');
dotenv.config();
console.log('🔧 NODE_ENV value:', process.env.NODE_ENV);
console.log('🔧 Is development?', process.env.NODE_ENV === 'development');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');

// Validate required environment variables
const requiredEnvVars = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME', 'JWT_SECRET'];
const missingEnvVars = requiredEnvVars.filter(envVar => !process.env[envVar]);

if (missingEnvVars.length > 0) {
  console.error('❌ Missing required environment variables:', missingEnvVars.join(', '));
  process.exit(1);
}

console.log('✅ All required environment variables are set');

// Now define JWT_SECRET after dotenv loaded
const JWT_SECRET = process.env.JWT_SECRET || 'connect250-secret-key';
console.log('JWT_SECRET loaded:', JWT_SECRET ? 'Yes' : 'No'); // Debug log
console.log('Environment variables loaded:');
console.log('PORT:', process.env.PORT);
console.log('DB_HOST:', process.env.DB_HOST);
console.log('JWT_SECRET from env:', process.env.JWT_SECRET ? 'Yes (value hidden)' : 'No');
console.log('JWT_SECRET constant:', JWT_SECRET);

const app = express();
const PORT = process.env.PORT || 5001;

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME || 'mydb',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
});

let dbConnected = false;

async function testDatabaseConnection() {
  try {
    const client = await pool.connect();
    await client.query('SELECT NOW()');
    client.release();
    dbConnected = true;
    console.log('✅ Database connected successfully!');
  } catch (err) {
    dbConnected = false;
    console.error('❌ Database connection error:', err.message);
  }
}

testDatabaseConnection();

app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(morgan('dev'));

// ============================================
// AUTH MIDDLEWARE
// ============================================

const protect = async (req, res, next) => {
  try {
    let token;
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    }
    
    console.log('Protect middleware - Token present:', !!token);
    
    if (!token) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }
    
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      console.log('Token verified - User ID:', decoded.id);
      req.user = decoded;
      next();
    } catch (jwtError) {
      console.error('JWT verification error:', jwtError.message);
      return res.status(401).json({ success: false, message: 'Token failed' });
    }
  } catch (error) {
    console.error('Protect middleware error:', error);
    return res.status(401).json({ success: false, message: 'Token failed' });
  }
};

const restrictTo = (...roles) => {
  return (req, res, next) => {
    const userRoles = req.user.roles || [req.user.user_type];
    const hasRole = roles.some(role => userRoles.includes(role));
    if (!hasRole) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    next();
  };
};

// Add timeout middleware
app.use((req, res, next) => {
  req.setTimeout(30000); // 30 seconds timeout
  res.setTimeout(30000);
  next();
});

// ============================================
// HEALTH & ROOT
// ============================================

app.get('/health', (req, res) => {
  res.json({ success: true, status: 'ok', database: dbConnected ? 'connected' : 'disconnected' });
});

app.get('/', (req, res) => {
  res.json({ success: true, name: 'Connect250 API' });
});

// ============================================
// AUTH ROUTES
// ============================================

function generateAccountNumber(userType) {
  const prefix = userType === 'buyer' ? 'OR' : 'AG';
  const timestamp = Date.now().toString().slice(-8);
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
  return `${prefix}-${timestamp}${random}`;
}

app.post('/api/v1/auth/register', async (req, res) => {
  try {
    const { email, phone, password, full_name, user_type } = req.body;
    
    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows.length > 0) {
      return res.status(400).json({ success: false, message: 'User already exists' });
    }
    
    let accountNumber;
    let isUnique = false;
    while (!isUnique) {
      accountNumber = generateAccountNumber(user_type || 'buyer');
      const check = await pool.query('SELECT id FROM users WHERE account_number = $1', [accountNumber]);
      if (check.rows.length === 0) {
        isUnique = true;
      }
    }
    
    const hashedPassword = await bcrypt.hash(password, 10);
    
    const result = await pool.query(
      `INSERT INTO users (email, phone, password_hash, full_name, user_type, account_number, is_verified, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, true, true)
       RETURNING id, email, full_name, user_type, account_number, created_at`,
      [email, phone, hashedPassword, full_name, user_type || 'buyer', accountNumber]
    );
    
    const user = result.rows[0];
    
    await pool.query(`INSERT INTO user_profiles (user_id, bio) VALUES ($1, $2)`, [user.id, '']);
    
    const token = jwt.sign(
      { id: user.id, email: user.email, user_type: user.user_type, roles },
      JWT_SECRET,
      { expiresIn: '7d' }
    );
    
    res.json({ success: true, message: 'Registration successful', user, token });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/v1/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const result = await pool.query('SELECT id, email, full_name, password_hash, user_type, account_number FROM users WHERE email = $1', [email]);
    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }
    const user = result.rows[0];
    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }
    const rolesResult = await pool.query('SELECT role FROM user_roles WHERE user_id = $1', [user.id]);
    const roles = rolesResult.rows.map(r => r.role);
    const token = jwt.sign({ id: user.id, email: user.email, user_type: user.user_type, roles }, process.env.JWT_SECRET || 'secret', { expiresIn: '7d' });
    
    res.json({ 
      success: true, 
      token, 
      user: { 
        id: user.id, 
        email: user.email, 
        full_name: user.full_name, 
        user_type: user.user_type,
        account_number: user.account_number,
        roles
      } 
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================
// CATEGORY ROUTES
// ============================================

app.get('/api/v1/categories', async (req, res) => {
  const result = await pool.query('SELECT id, name, slug, icon FROM main_categories WHERE is_active = true');
  res.json({ success: true, categories: result.rows });
});

app.get('/api/v1/categories/with-counts', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        mc.id, 
        mc.name, 
        mc.slug, 
        mc.icon,
        mc.is_featured,
        COALESCE(COUNT(l.id), 0) as listing_count,
        COALESCE(SUM(l.view_count), 0) as total_views
      FROM main_categories mc
      LEFT JOIN listings l ON l.main_category_id = mc.id AND l.status = 'active'
      WHERE mc.is_active = true
      GROUP BY mc.id
      ORDER BY 
        CASE WHEN mc.is_featured THEN 0 ELSE 1 END,
        listing_count DESC
    `);
    
    res.json({ 
      success: true, 
      categories: result.rows,
      total_categories: result.rows.length 
    });
  } catch (error) {
    console.error('Categories with counts error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/v1/categories/featured', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT mc.id, mc.name, mc.slug, mc.icon, COUNT(l.id) as listing_count
       FROM main_categories mc
       LEFT JOIN listings l ON l.main_category_id = mc.id AND l.status = 'active'
       WHERE mc.is_active = true AND mc.is_featured = true
       GROUP BY mc.id
       ORDER BY mc.display_order ASC
       LIMIT 6`
    );
    
    res.json({ success: true, categories: result.rows });
  } catch (error) {
    console.error('Featured categories error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/v1/categories/popular', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT mc.id, mc.name, mc.slug, mc.icon, COUNT(l.id) as listing_count
       FROM main_categories mc
       LEFT JOIN listings l ON l.main_category_id = mc.id AND l.status = 'active'
       WHERE mc.is_active = true
       GROUP BY mc.id
       ORDER BY listing_count DESC
       LIMIT 6`
    );
    
    res.json({ success: true, categories: result.rows });
  } catch (error) {
    console.error('Popular categories error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/v1/categories/with-subcategories', async (req, res) => {
  try {
    const categoriesResult = await pool.query(
      'SELECT id, name, slug, icon FROM main_categories WHERE is_active = true ORDER BY name'
    );
    
    const categoriesWithSubs = [];
    for (const category of categoriesResult.rows) {
      const subResult = await pool.query(
        'SELECT id, name, slug FROM subcategories WHERE main_category_id = $1 AND is_active = true ORDER BY name',
        [category.id]
      );
      categoriesWithSubs.push({ ...category, subcategories: subResult.rows });
    }
    
    res.json({ success: true, categories: categoriesWithSubs });
  } catch (error) {
    console.error('Categories with subcategories error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/v1/categories/:categoryId/subcategories', async (req, res) => {
  try {
    const { categoryId } = req.params;
    
    const result = await pool.query(
      `SELECT id, name, slug 
       FROM subcategories 
       WHERE main_category_id = $1 AND is_active = true 
       ORDER BY name`,
      [categoryId]
    );
    
    res.json({
      success: true,
      subcategories: result.rows
    });
  } catch (error) {
    console.error('Subcategories error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/v1/categories/:slug', async (req, res) => {
  try {
    const { slug } = req.params;
    
    const categoryResult = await pool.query(
      'SELECT id, name, slug, icon, description FROM main_categories WHERE slug = $1 AND is_active = true',
      [slug]
    );
    
    if (categoryResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Category not found' });
    }
    
    const category = categoryResult.rows[0];
    
    const subResult = await pool.query(
      'SELECT id, name, slug FROM subcategories WHERE main_category_id = $1 AND is_active = true ORDER BY name',
      [category.id]
    );
    
    // FIXED: Use province_id and district_id instead of province_name/district_name
    const listingsResult = await pool.query(`
      SELECT 
        l.id, 
        l.title, 
        l.description, 
        l.price, 
        l.view_count, 
        l.created_at, 
        u.full_name as seller_name,
        l.province_id,
        l.district_id,
        l.is_featured,
        l.is_top_placement,
        l.has_urgent_badge
      FROM listings l 
      LEFT JOIN users u ON l.user_id = u.id 
      WHERE l.main_category_id = $1 AND l.status = 'active' 
      ORDER BY l.created_at DESC 
      LIMIT 20
    `, [category.id]);
    
    res.json({
      success: true,
      category: {
        ...category,
        subcategories: subResult.rows,
        listing_count: listingsResult.rows.length
      },
      listings: listingsResult.rows
    });
  } catch (error) {
    console.error('Category by slug error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/v1/subcategories/:slug', async (req, res) => {
  try {
    const { slug } = req.params;
    
    const subResult = await pool.query(
      `SELECT sc.id, sc.name, sc.slug, sc.icon, 
              mc.id as category_id, mc.name as category_name
       FROM subcategories sc 
       JOIN main_categories mc ON sc.main_category_id = mc.id 
       WHERE sc.slug = $1 AND sc.is_active = true`,
      [slug]
    );
    
    if (subResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Subcategory not found' });
    }
    
    const subcategory = subResult.rows[0];
    
    const listingsResult = await pool.query(
      `SELECT l.id, l.title, l.description, l.price, l.view_count, l.created_at, u.full_name as seller_name 
       FROM listings l 
       LEFT JOIN users u ON l.user_id = u.id 
       WHERE l.main_category_id = $1 AND l.status = 'active' 
       ORDER BY l.created_at DESC 
       LIMIT 20`,
      [subcategory.category_id]
    );
    
    res.json({
      success: true,
      subcategory: {
        id: subcategory.id,
        name: subcategory.name,
        slug: subcategory.slug,
        icon: subcategory.icon,
        category: {
          id: subcategory.category_id,
          name: subcategory.category_name
        }
      },
      listings: listingsResult.rows,
      listing_count: listingsResult.rows.length
    });
  } catch (error) {
    console.error('Subcategory by slug error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================
// LOCATION ROUTES
// ============================================

app.get('/api/v1/locations/provinces', async (req, res) => {
  const result = await pool.query('SELECT id, name, code FROM provinces ORDER BY name');
  res.json({ success: true, provinces: result.rows });
});

app.get('/api/v1/locations/provinces/:provinceId/districts', async (req, res) => {
  const result = await pool.query('SELECT id, name, code FROM districts WHERE province_id = $1 ORDER BY name', [req.params.provinceId]);
  res.json({ success: true, districts: result.rows });
});

// GET all districts
app.get('/api/v1/locations/districts', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT d.id, d.name, d.province_id, p.name as province_name
      FROM districts d
      JOIN provinces p ON d.province_id = p.id
      ORDER BY p.name, d.name
    `);
    res.json({ success: true, districts: result.rows });
  } catch (error) {
    console.error('Error fetching districts:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});
// ============================================
// LISTINGS ROUTES - SPECIFIC ROUTES FIRST
// ============================================

/**
 * GET /api/v1/listings/filter
 * Filter listings by category, subcategory, price, location, etc.
 * MUST come before /api/v1/listings/:id
 */
app.get('/api/v1/listings/filter', async (req, res) => {
  try {
    const {
      main_category_id,
      subcategory_id,
      province_id,
      district_id,
      search_term,
      min_price,
      max_price,
      sort_by = 'newest',
      page = 1,
      limit = 12
    } = req.query;
    
    const offset = (parseInt(page) - 1) * parseInt(limit);
    
    let query = `
      SELECT 
        l.id,
        l.title,
        l.description,
        l.price,
        l.view_count,
        l.created_at,
        l.latitude,
        l.longitude,
        u.full_name as seller_name,
        u.is_verified as seller_verified,
        mc.name as category_name,
        sc.name as subcategory_name,
        l.province_id,
        l.district_id,
        COALESCE(up.rating, 0) as rating,
        COALESCE(up.total_reviews, 0) as review_count,
        l.is_featured,
        l.is_top_placement,
        l.has_urgent_badge
      FROM listings l
      LEFT JOIN users u ON l.user_id = u.id
      LEFT JOIN main_categories mc ON l.main_category_id = mc.id
      LEFT JOIN subcategories sc ON l.subcategory_id = sc.id
      LEFT JOIN provinces p ON l.province_id = p.id
      LEFT JOIN districts d ON l.district_id = d.id
      LEFT JOIN user_profiles up ON u.id = up.user_id
      WHERE l.status = 'active'
    `;
    
    const params = [];
    let paramIndex = 1;
    
    if (main_category_id) {
      query += ` AND l.main_category_id = $${paramIndex}`;
      params.push(main_category_id);
      paramIndex++;
    }
    
    if (subcategory_id) {
      query += ` AND l.subcategory_id = $${paramIndex}`;
      params.push(subcategory_id);
      paramIndex++;
    }
    
    if (province_id) {
      query += ` AND l.province_id = $${paramIndex}`;
      params.push(province_id);
      paramIndex++;
    }
    
    if (district_id) {
      query += ` AND l.district_id = $${paramIndex}`;
      params.push(district_id);
      paramIndex++;
    }
    
    if (search_term && search_term.trim()) {
      query += ` AND (l.title ILIKE $${paramIndex} OR l.description ILIKE $${paramIndex})`;
      params.push(`%${search_term.trim()}%`);
      paramIndex++;
    }
    
    if (min_price) {
      query += ` AND l.price >= $${paramIndex}`;
      params.push(min_price);
      paramIndex++;
    }
    
    if (max_price) {
      query += ` AND l.price <= $${paramIndex}`;
      params.push(max_price);
      paramIndex++;
    }
    
    // Sorting
    switch(sort_by) {
      case 'price_low':
        query += ` ORDER BY l.price ASC NULLS LAST`;
        break;
      case 'price_high':
        query += ` ORDER BY l.price DESC NULLS LAST`;
        break;
      case 'popular':
        query += ` ORDER BY l.view_count DESC`;
        break;
      case 'newest':
      default:
        query += ` ORDER BY l.created_at DESC`;
    }
    
    // Get total count
    let countQuery = `
      SELECT COUNT(DISTINCT l.id) as total
      FROM listings l
      WHERE l.status = 'active'
    `;
    const countParams = [...params];
    let countIndex = 1;
    
    if (main_category_id) {
      countQuery += ` AND l.main_category_id = $${countIndex}`;
      countIndex++;
    }
    if (subcategory_id) {
      countQuery += ` AND l.subcategory_id = $${countIndex}`;
      countIndex++;
    }
    if (search_term && search_term.trim()) {
      countQuery += ` AND (l.title ILIKE $${countIndex} OR l.description ILIKE $${countIndex})`;
      countIndex++;
    }
    
    const countResult = await pool.query(countQuery, countParams.slice(0, countIndex - 1));
    const total = parseInt(countResult.rows[0].total);
    
    // Pagination
    query += ` LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    params.push(parseInt(limit), offset);
    
    const result = await pool.query(query, params);
    
    res.json({
      success: true,
      listings: result.rows,
      total: total,
      page: parseInt(page),
      limit: parseInt(limit),
      totalPages: Math.ceil(total / parseInt(limit))
    });
    
  } catch (error) {
    console.error('Filter error:', error);
    res.status(500).json({ success: false, message: error.message, listings: [] });
  }
});

/**
 * GET /api/v1/listings/nearby
 * Get listings near a location
 * MUST come before /api/v1/listings/:id
 */
app.get('/api/v1/listings/nearby', async (req, res) => {
  try {
    const { lat, lng, radius = 10 } = req.query;
    
    if (!lat || !lng) {
      return res.status(400).json({ success: false, message: 'Latitude and longitude are required' });
    }
    
    const result = await pool.query(`
      SELECT 
        l.*,
        u.full_name as seller_name,
        mc.name as category_name,
        (
          6371 * acos(
            cos(radians($1)) * cos(radians(latitude)) * 
            cos(radians(longitude) - radians($2)) + 
            sin(radians($1)) * sin(radians(latitude))
          )
        ) AS distance_km
      FROM listings l
      JOIN users u ON l.user_id = u.id
      JOIN main_categories mc ON l.main_category_id = mc.id
      WHERE l.status = 'active'
        AND latitude IS NOT NULL 
        AND longitude IS NOT NULL
        AND (
          6371 * acos(
            cos(radians($1)) * cos(radians(latitude)) * 
            cos(radians(longitude) - radians($2)) + 
            sin(radians($1)) * sin(radians(latitude))
          )
        ) < $3
      ORDER BY distance_km
      LIMIT 50
    `, [lat, lng, radius]);
    
    res.json({ success: true, count: result.rows.length, listings: result.rows });
  } catch (error) {
    console.error('Nearby search error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/v1/listings/:id/distance
 * Get distance to a listing
 * MUST come before /api/v1/listings/:id
 */
app.get('/api/v1/listings/:id/distance', async (req, res) => {
  try {
    const { id } = req.params;
    const { user_lat, user_lng } = req.query;
    
    if (!user_lat || !user_lng) {
      return res.status(400).json({ success: false, message: 'User location required' });
    }
    
    const result = await pool.query(`
      SELECT 
        id, title, latitude, longitude,
        (
          6371 * acos(
            cos(radians($1)) * cos(radians(latitude)) * 
            cos(radians(longitude) - radians($2)) + 
            sin(radians($1)) * sin(radians(latitude))
          )
        ) AS distance_km
      FROM listings
      WHERE id = $3 AND latitude IS NOT NULL AND longitude IS NOT NULL
    `, [user_lat, user_lng, id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found or no coordinates' });
    }
    
    res.json({ success: true, distance_km: Math.round(result.rows[0].distance_km * 10) / 10, listing: result.rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/v1/listings/:id/photos
 * Get photos for a listing
 * MUST come before /api/v1/listings/:id
 */
app.get('/api/v1/listings/:id/photos', async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query(
      'SELECT custom_fields FROM listings WHERE id = $1',
      [id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    const customFields = result.rows[0].custom_fields || {};
    const photos = customFields.photos || [];
    
    res.json({
      success: true,
      photos: photos,
      count: photos.length
    });
    
  } catch (error) {
    console.error('Get photos error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/v1/listings/:id/lead-details
 * Get lead details for a listing
 * MUST come before /api/v1/listings/:id
 */
app.get('/api/v1/listings/:id/lead-details', protect, async (req, res) => {
  try {
    const listingId = req.params.id;
    const userId = req.user.id;
    
    const leadResult = await pool.query(`
      SELECT l.*, 
             li.title as listing_title, 
             li.price as listing_price,
             li.status as listing_status,
             u.full_name as provider_name, 
             u.email as provider_email, 
             u.phone as provider_phone
      FROM leads l
      JOIN listings li ON l.listing_id = li.id
      JOIN users u ON li.user_id = u.id
      WHERE l.listing_id = $1 AND l.buyer_id = $2
      ORDER BY l.id DESC LIMIT 1
    `, [listingId, userId]);
    
    if (leadResult.rows.length === 0) {
      return res.json({
        success: false,
        has_purchased: false,
        message: 'No lead found'
      });
    }
    
    const lead = leadResult.rows[0];
    const isContactUnlocked = lead.lead_fee_paid === true && lead.provider_contact_unlocked === true;
    
    res.json({
      success: true,
      has_purchased: true,
      data: {
        lead_id: lead.id,
        amount: parseFloat(lead.lead_fee_amount),
        amount_paid: lead.lead_fee_paid ? parseFloat(lead.lead_fee_amount) : 0,
        provider_name: isContactUnlocked ? lead.provider_name : "Purchase required",
        provider_contact: isContactUnlocked ? lead.provider_phone : "********",
        provider_email: isContactUnlocked ? lead.provider_email : "********@*****.***",
        listing_status: lead.listing_status,
        status: lead.status,
        is_contact_unlocked: isContactUnlocked,
        purchased_at: lead.created_at,
        unlocked_at: lead.contact_unlocked_at
      }
    });
    
  } catch (error) {
    console.error('Lead details error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});


/**
 * POST /api/v1/listings/:id/upload-photos
 * Upload photos for a listing
 * MUST come before /api/v1/listings/:id
 */
const cloudinaryService = require('./services/cloudinaryService');

app.post('/api/v1/listings/:id/upload-photos', protect, cloudinaryService.getMultipleUpload(5), async (req, res) => {
  try {
    const listingId = req.params.id;
    const userId = req.user.id;
    
    const listingCheck = await pool.query(
      'SELECT id, user_id, custom_fields FROM listings WHERE id = $1',
      [listingId]
    );
    
    if (listingCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    if (listingCheck.rows[0].user_id !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ success: false, message: 'No files uploaded' });
    }
    
    const uploadResults = await cloudinaryService.uploadMultipleImages(
      req.files,
      'listings',
      userId,
      listingId
    );
    
    const photoUrls = uploadResults.map(result => ({
      url: result.secure_url,
      public_id: result.public_id,
      width: result.width,
      height: result.height,
      format: result.format,
      size: result.bytes,
      uploaded_at: new Date().toISOString()
    }));
    
    const currentFields = listingCheck.rows[0].custom_fields || {};
    const existingPhotos = currentFields.photos || [];
    const allPhotos = [...existingPhotos, ...photoUrls];
    
    await pool.query(
      'UPDATE listings SET custom_fields = $1 WHERE id = $2',
      [JSON.stringify({ ...currentFields, photos: allPhotos }), listingId]
    );
    
    res.json({
      success: true,
      message: `${uploadResults.length} photo(s) uploaded successfully`,
      photos: photoUrls
    });
    
  } catch (error) {
    console.error('Photo upload error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * DELETE /api/v1/listings/:listingId/photos/:photoIndex
 * Delete a specific photo
 * MUST come before /api/v1/listings/:id
 */
app.delete('/api/v1/listings/:listingId/photos/:photoIndex', protect, async (req, res) => {
  try {
    const { listingId, photoIndex } = req.params;
    const userId = req.user.id;
    
    const listingCheck = await pool.query(
      'SELECT id, user_id, custom_fields FROM listings WHERE id = $1',
      [listingId]
    );
    
    if (listingCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    if (listingCheck.rows[0].user_id !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    
    const currentFields = listingCheck.rows[0].custom_fields || {};
    const photos = currentFields.photos || [];
    const index = parseInt(photoIndex);
    
    if (index >= photos.length) {
      return res.status(404).json({ success: false, message: 'Photo not found' });
    }
    
    const photoToDelete = photos[index];
    if (photoToDelete.public_id) {
      await cloudinaryService.deleteImage(photoToDelete.public_id);
    }
    
    photos.splice(index, 1);
    
    await pool.query(
      'UPDATE listings SET custom_fields = $1 WHERE id = $2',
      [JSON.stringify({ ...currentFields, photos }), listingId]
    );
    
    res.json({
      success: true,
      message: 'Photo deleted successfully'
    });
    
  } catch (error) {
    console.error('Photo delete error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * DELETE /api/v1/listings/:listingId/photos
 * Delete all photos
 * MUST come before /api/v1/listings/:id
 */
app.delete('/api/v1/listings/:listingId/photos', protect, async (req, res) => {
  try {
    const { listingId } = req.params;
    const userId = req.user.id;
    
    const listingCheck = await pool.query(
      'SELECT id, user_id, custom_fields FROM listings WHERE id = $1',
      [listingId]
    );
    
    if (listingCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    if (listingCheck.rows[0].user_id !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    
    const currentFields = listingCheck.rows[0].custom_fields || {};
    const photos = currentFields.photos || [];
    
    const deletePromises = photos
      .filter(photo => photo.public_id)
      .map(photo => cloudinaryService.deleteImage(photo.public_id));
    
    await Promise.all(deletePromises);
    
    await pool.query(
      'UPDATE listings SET custom_fields = $1 WHERE id = $2',
      [JSON.stringify({ ...currentFields, photos: [] }), listingId]
    );
    
    res.json({
      success: true,
      message: `${photos.length} photo(s) deleted successfully`
    });
    
  } catch (error) {
    console.error('Delete all photos error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/v1/listings
 * Get all active listings
 */
app.get('/api/v1/listings', async (req, res) => {
  try {
    const result = await pool.query(`SELECT l.*, u.full_name as seller_name, mc.name as category_name FROM listings l LEFT JOIN users u ON l.user_id = u.id LEFT JOIN main_categories mc ON l.main_category_id = mc.id WHERE l.status = 'active' ORDER BY l.created_at DESC LIMIT 20`);
    res.json({ success: true, listings: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});


/**
 * GET /api/v1/listings/:id
 * Get a single listing by ID
 * MUST come AFTER all specific routes
 */
app.get('/api/v1/listings/:id', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        l.*, 
        u.full_name as seller_name, 
        mc.name as category_name,
        l.is_featured,
        l.featured_expires_at,
        l.is_top_placement,
        l.top_placement_expires_at,
        l.has_urgent_badge,
        l.urgent_badge_expires_at,
        COALESCE(
          (SELECT fee_amount FROM category_pricing 
           WHERE main_category_id = l.main_category_id 
           AND pricing_type = 'lead_fee' 
           AND is_active = true 
           ORDER BY id DESC LIMIT 1), 1000
        ) as lead_fee
      FROM listings l 
      LEFT JOIN users u ON l.user_id = u.id 
      LEFT JOIN main_categories mc ON l.main_category_id = mc.id 
      WHERE l.id = $1
    `, [req.params.id]);
    
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Not found' });
    }
    
    await pool.query('UPDATE listings SET view_count = view_count + 1 WHERE id = $1', [req.params.id]);
    res.json({ success: true, listing: result.rows[0] });
  } catch (error) {
    console.error('Error fetching listing:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================
// USER LISTINGS ENDPOINT
// ============================================

/**
 * GET /api/v1/users/:id/listings
 * Get all listings for a specific user (for provider dashboard)
 */
app.get('/api/v1/users/:id/listings', async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await pool.query(`
      SELECT 
        l.id, 
        l.title, 
        l.description, 
        l.price, 
        l.status, 
        l.view_count, 
        l.created_at,
        mc.name as category_name,
        l.is_featured,
        l.featured_expires_at,
        l.is_top_placement,
        l.top_placement_expires_at,
        l.has_urgent_badge,
        l.urgent_badge_expires_at,
        l.province_id,
        l.district_id
      FROM listings l
      JOIN main_categories mc ON l.main_category_id = mc.id
      WHERE l.user_id = $1
      ORDER BY l.created_at DESC
    `, [id]);
    
    res.json({ 
      success: true, 
      listings: result.rows 
    });
  } catch (error) {
    console.error('Error fetching user listings:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});
 
/**
 * POST /api/v1/listings
 * Create a new listing
 */
app.post('/api/v1/listings', protect, async (req, res) => {
  try {
    const { 
      title, 
      description, 
      price, 
      main_category_id,
      subcategory_id,
      province_id, 
      district_id, 
      duration_days,
      expires_at,
      custom_fields,
      hourly_rate,
      latitude,
      longitude
    } = req.body;
    
    const userId = req.user.id;
    
    const pricingResult = await pool.query(
      `SELECT fee_amount, duration_days 
       FROM category_pricing 
       WHERE main_category_id = $1 
         AND pricing_type = 'listing_fee' 
         AND is_active = true 
       ORDER BY id DESC LIMIT 1`,
      [main_category_id]
    );
    
    let listingFee = 2000;
    let finalDurationDays = duration_days || 14;
    
    if (pricingResult.rows.length > 0) {
      listingFee = parseFloat(pricingResult.rows[0].fee_amount);
      if (!duration_days && pricingResult.rows[0].duration_days) {
        finalDurationDays = pricingResult.rows[0].duration_days;
      }
    }
    
    let finalExpiresAt = expires_at;
    if (!finalExpiresAt) {
      const expDate = new Date();
      expDate.setDate(expDate.getDate() + finalDurationDays);
      finalExpiresAt = expDate;
    }
    
    const result = await pool.query(
      `INSERT INTO listings (
        user_id, main_category_id, title, description, price, 
        province_id, district_id, duration_days, expires_at, 
        status, listing_fee, custom_fields, latitude, longitude
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending_activation', $10, $11, $12, $13)
      RETURNING id, title, listing_fee, latitude, longitude`,
      [userId, main_category_id, title, description, price, 
       province_id, district_id, finalDurationDays, finalExpiresAt, 
       listingFee, JSON.stringify(custom_fields || {}), 
       latitude || null, longitude || null]
    );
    
    const listing = result.rows[0];
    
    res.json({ 
      success: true, 
      message: 'Listing created. Awaiting admin activation.',
      listing: {
        id: listing.id,
        title: listing.title,
        fee_amount: parseFloat(listing.listing_fee),
        status: 'pending_activation',
        latitude: listing.latitude,
        longitude: listing.longitude
      }
    });
    
  } catch (error) {
    console.error('Listing creation error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});


/**
 * POST /api/v1/listings/:id/initiate-payment
 * Initiate payment for listing fee
 */
app.post('/api/v1/listings/:id/initiate-payment', protect, async (req, res) => {
  try {
    const listingId = req.params.id;
    const userId = req.user.id;
    const { phone_number, amount, payment_type } = req.body;
    
    console.log('💰 Listing payment initiation:', { listingId, userId, amount, phone_number });
    
    // Verify listing belongs to user
    const listingCheck = await pool.query(
      'SELECT id, user_id, listing_fee, status FROM listings WHERE id = $1',
      [listingId]
    );
    
    if (listingCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    if (listingCheck.rows[0].user_id !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    
    const transactionRef = `LISTING-${listingId}-${userId}-${Date.now()}`;
    const finalAmount = amount || listingCheck.rows[0].listing_fee || 2000;
    
    console.log('💰 Creating payment record with ref:', transactionRef);
    
    // Create payment record
    const insertResult = await pool.query(`
      INSERT INTO payments (user_id, listing_id, payment_type, amount, phone_number, tx_ref, status, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, 'pending', NOW())
      RETURNING id
    `, [userId, listingId, payment_type || 'listing_fee', finalAmount, phone_number || '0788888888', transactionRef]);
    
    console.log('✅ Payment record created with ID:', insertResult.rows[0].id);
    
    // DEVELOPMENT MODE: Auto-confirm immediately
    if (process.env.NODE_ENV === 'development') {
      console.log('🔧 Dev mode: Auto-confirming payment');
      
      await pool.query(
        `UPDATE payments SET status = 'successful', paid_at = NOW() WHERE tx_ref = $1`,
        [transactionRef]
      );
      
      await pool.query(
        `UPDATE listings SET payment_status = 'completed', paid_at = NOW() WHERE id = $1`,
        [listingId]
      );
      
      console.log('✅ Payment auto-confirmed for listing:', listingId);
      
      return res.json({
        success: true,
        message: 'Payment successful (Test Mode)',
        data: {
          transaction_ref: transactionRef,
          status: 'successful',
          amount: finalAmount
        }
      });
    }
    
    res.json({
      success: true,
      message: 'Payment initiated. Please check your phone.',
      data: {
        transaction_ref: transactionRef,
        status: 'pending',
        amount: finalAmount
      }
    });
    
  } catch (error) {
    console.error('❌ Listing payment error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * PUT /api/v1/listings/:id
 * Update an existing listing
 */
app.put('/api/v1/listings/:id', protect, async (req, res) => {
  try {
    const listingId = req.params.id;
    const userId = req.user.id;
    const { 
      title, 
      description, 
      price, 
      province_id, 
      district_id, 
      duration_days, 
      custom_fields,
      latitude,
      longitude 
    } = req.body;
    
    const listingCheck = await pool.query(
      'SELECT id, user_id, status, custom_fields FROM listings WHERE id = $1',
      [listingId]
    );
    
    if (listingCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    if (listingCheck.rows[0].user_id !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    
    if (listingCheck.rows[0].status !== 'active') {
      return res.status(400).json({ success: false, message: 'Only active listings can be edited' });
    }
    
    let expiresAt = null;
    if (duration_days) {
      const expDate = new Date();
      expDate.setDate(expDate.getDate() + duration_days);
      expiresAt = expDate;
    }
    
    const currentFields = listingCheck.rows[0].custom_fields || {};
    const updatedFields = { ...currentFields, ...custom_fields };
    
    const result = await pool.query(
      `UPDATE listings 
       SET title = COALESCE($1, title),
           description = COALESCE($2, description),
           price = COALESCE($3, price),
           province_id = COALESCE($4, province_id),
           district_id = COALESCE($5, district_id),
           duration_days = COALESCE($6, duration_days),
           expires_at = COALESCE($7, expires_at),
           custom_fields = $8,
           latitude = COALESCE($9, latitude),
           longitude = COALESCE($10, longitude),
           updated_at = NOW()
       WHERE id = $11
       RETURNING id, title, status, latitude, longitude`,
      [title, description, price, province_id, district_id, duration_days, expiresAt, JSON.stringify(updatedFields), latitude || null, longitude || null, listingId]
    );
    
    res.json({
      success: true,
      message: 'Listing updated successfully',
      listing: result.rows[0]
    });
    
  } catch (error) {
    console.error('Update listing error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Periodic check for expired listings (every hour)
setInterval(async () => {
  try {
    await pool.query('SELECT check_and_update_listing_status()');
    console.log('✅ Expired listings check completed');
  } catch (error) {
    console.error('Expiration check error:', error);
  }
}, 60 * 60 * 1000);

// ============================================
// PREMIUM FEATURES - BOOST LISTINGS
// ============================================

// In server.js, make sure this endpoint exists
app.get('/api/v1/premium/pricing', async (req, res) => {
  try {
    // Note: Your database uses 'urgent_badge' not 'urgent'
    const result = await pool.query(`
      SELECT 
        CASE 
          WHEN feature_type = 'urgent_badge' THEN 'urgent'
          ELSE feature_type 
        END as type,
        fee_amount as amount,
        duration_days
      FROM premium_pricing 
      WHERE is_active = true
    `);
    
    res.json({
      success: true,
      pricing: result.rows
    });
  } catch (error) {
    console.error('Error fetching premium pricing:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/v1/listings/:id/boost/featured
 * Make a listing featured (appears at top of category)
 */
app.post('/api/v1/listings/:id/boost/featured', protect, async (req, res) => {
  try {
    const listingId = req.params.id;
    const userId = req.user.id;
    const { duration_days = 7 } = req.body;
    
    const listingCheck = await pool.query(
      'SELECT id, user_id, is_featured FROM listings WHERE id = $1',
      [listingId]
    );
    
    if (listingCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    if (listingCheck.rows[0].user_id !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + duration_days);
    
    await pool.query(
      `UPDATE listings 
       SET is_featured = true, 
           featured_expires_at = $1,
           updated_at = NOW()
       WHERE id = $2`,
      [expiresAt, listingId]
    );
    
    res.json({
      success: true,
      message: `Listing boosted as featured for ${duration_days} days`,
      data: {
        listing_id: listingId,
        is_featured: true,
        expires_at: expiresAt,
        fee: 5000
      }
    });
    
  } catch (error) {
    console.error('Featured boost error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/v1/listings/:id/boost/top-placement
 * Make a listing appear at top of search results
 */
app.post('/api/v1/listings/:id/boost/top-placement', protect, async (req, res) => {
  try {
    const listingId = req.params.id;
    const userId = req.user.id;
    const { duration_days = 7 } = req.body;
    
    const listingCheck = await pool.query(
      'SELECT id, user_id FROM listings WHERE id = $1',
      [listingId]
    );
    
    if (listingCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    if (listingCheck.rows[0].user_id !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + duration_days);
    
    await pool.query(
      `UPDATE listings 
       SET is_top_placement = true, 
           top_placement_expires_at = $1,
           updated_at = NOW()
       WHERE id = $2`,
      [expiresAt, listingId]
    );
    
    res.json({
      success: true,
      message: `Listing boosted to top placement for ${duration_days} days`,
      data: {
        listing_id: listingId,
        is_top_placement: true,
        expires_at: expiresAt,
        fee: 10000
      }
    });
    
  } catch (error) {
    console.error('Top placement boost error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/v1/listings/:id/boost/urgent
 * Add urgent badge to listing
 */
app.post('/api/v1/listings/:id/boost/urgent', protect, async (req, res) => {
  try {
    const listingId = req.params.id;
    const userId = req.user.id;
    const { duration_days = 3 } = req.body;
    
    const listingCheck = await pool.query(
      'SELECT id, user_id FROM listings WHERE id = $1',
      [listingId]
    );
    
    if (listingCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    if (listingCheck.rows[0].user_id !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + duration_days);
    
    await pool.query(
      `UPDATE listings 
       SET has_urgent_badge = true, 
           urgent_badge_expires_at = $1,
           updated_at = NOW()
       WHERE id = $2`,
      [expiresAt, listingId]
    );
    
    res.json({
      success: true,
      message: `Urgent badge added to listing for ${duration_days} days`,
      data: {
        listing_id: listingId,
        has_urgent_badge: true,
        expires_at: expiresAt,
        fee: 2000
      }
    });
    
  } catch (error) {
    console.error('Urgent badge error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/v1/listings/:id/initiate-boost-payment
 * Initiate payment for premium boost features
 */
app.post('/api/v1/listings/:id/initiate-boost-payment', protect, async (req, res) => {
  try {
    const listingId = req.params.id;
    const userId = req.user.id;
    const { phone_number, boost_type, duration_days, amount } = req.body;
    
    console.log('💰 Boost payment initiation:', { listingId, userId, boost_type, duration_days, amount });
    
    // Verify listing belongs to user
    const listingCheck = await pool.query(
      'SELECT id, user_id, title, status FROM listings WHERE id = $1',
      [listingId]
    );
    
    if (listingCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    if (listingCheck.rows[0].user_id !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    
    if (listingCheck.rows[0].status !== 'active') {
      return res.status(400).json({ success: false, message: 'Only active listings can be boosted' });
    }
    
    // Map boost type to payment type
    let paymentType = '';
    switch(boost_type) {
      case 'featured':
        paymentType = 'premium_featured';
        break;
      case 'top_placement':
      case 'top':  // Add this to accept 'top'
        paymentType = 'premium_top_placement';
        break;
      case 'urgent':
        paymentType = 'premium_urgent';
        break;
      default:
        return res.status(400).json({ success: false, message: 'Invalid boost type' });
    }
        
    const transactionRef = `BOOST-${listingId}-${userId}-${Date.now()}`;
    
    // Create payment record
    await pool.query(`
      INSERT INTO payments (user_id, listing_id, payment_type, amount, phone_number, tx_ref, status, created_at, boost_type, boost_duration)
      VALUES ($1, $2, $3, $4, $5, $6, 'pending', NOW(), $7, $8)
    `, [userId, listingId, paymentType, amount, phone_number, transactionRef, boost_type, duration_days]);
    
    console.log('✅ Boost payment record created:', transactionRef);
    
    // DEVELOPMENT MODE: Auto-confirm immediately
    if (process.env.NODE_ENV === 'development') {
      console.log('🔧 Dev mode: Auto-confirming boost payment');
      
      await pool.query(
        `UPDATE payments SET status = 'successful', paid_at = NOW() WHERE tx_ref = $1`,
        [transactionRef]
      );
      
      // Activate the boost
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + duration_days);
      
      let updateQuery = '';
      let updateParams = [];
      
      switch(boost_type) {
        case 'featured':
          updateQuery = `UPDATE listings SET is_featured = true, featured_expires_at = $1 WHERE id = $2`;
          updateParams = [expiresAt, listingId];
          break;
        case 'top_placement':
          updateQuery = `UPDATE listings SET is_top_placement = true, top_placement_expires_at = $1 WHERE id = $2`;
          updateParams = [expiresAt, listingId];
          break;
        case 'urgent':
          updateQuery = `UPDATE listings SET has_urgent_badge = true, urgent_badge_expires_at = $1 WHERE id = $2`;
          updateParams = [expiresAt, listingId];
          break;
      }
      
      await pool.query(updateQuery, updateParams);
      
      console.log('✅ Boost activated for listing:', listingId);
      
      return res.json({
        success: true,
        message: `${boost_type} boost activated successfully!`,
        data: {
          transaction_ref: transactionRef,
          status: 'successful',
          amount: amount,
          boost_type: boost_type,
          duration_days: duration_days
        }
      });
    }
    
    // For production with Intouch
    res.json({
      success: true,
      message: 'Payment initiated. Please check your phone.',
      data: {
        transaction_ref: transactionRef,
        status: 'pending',
        amount: amount,
        boost_type: boost_type
      }
    });
    
  } catch (error) {
    console.error('❌ Boost payment error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/v1/listings/:id/initiate-boost-payment
 * Initiate payment for premium boost features
 */
app.post('/api/v1/listings/:id/initiate-boost-payment', protect, async (req, res) => {
  try {
    const listingId = req.params.id;
    const userId = req.user.id;
    const { phone_number, boost_type, duration_days, amount } = req.body;
    
    console.log('💰 Boost payment initiation:', { listingId, userId, boost_type, duration_days, amount });
    
    // Validate boost type
    const validBoostTypes = ['featured', 'top_placement', 'urgent'];
    if (!validBoostTypes.includes(boost_type)) {
      return res.status(400).json({ success: false, message: 'Invalid boost type. Must be featured, top_placement, or urgent' });
    }
    
    // Verify listing belongs to user
    const listingCheck = await pool.query(
      'SELECT id, user_id, title, status FROM listings WHERE id = $1',
      [listingId]
    );
    
    if (listingCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    if (listingCheck.rows[0].user_id !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    
    if (listingCheck.rows[0].status !== 'active') {
      return res.status(400).json({ success: false, message: 'Only active listings can be boosted' });
    }
    
    // Map boost type to payment type
    let paymentType = '';
    switch(boost_type) {
      case 'featured':
        paymentType = 'premium_featured';
        break;
      case 'top_placement':
        paymentType = 'premium_top_placement';
        break;
      case 'urgent':
        paymentType = 'premium_urgent';
        break;
    }
    
    const transactionRef = `BOOST-${listingId}-${userId}-${Date.now()}`;
    
    // Create payment record (without boost_type and boost_duration if columns don't exist)
    await pool.query(`
      INSERT INTO payments (user_id, listing_id, payment_type, amount, phone_number, tx_ref, status, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, 'pending', NOW())
    `, [userId, listingId, paymentType, amount, phone_number, transactionRef]);
    
    console.log('✅ Boost payment record created:', transactionRef);
    
    // DEVELOPMENT MODE: Auto-confirm immediately
    if (process.env.NODE_ENV === 'development') {
      console.log('🔧 Dev mode: Auto-confirming boost payment');
      
      await pool.query(
        `UPDATE payments SET status = 'successful', paid_at = NOW() WHERE tx_ref = $1`,
        [transactionRef]
      );
      
      // Activate the boost
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + duration_days);
      
      let updateQuery = '';
      let updateParams = [];
      
      switch(boost_type) {
        case 'featured':
          updateQuery = `UPDATE listings SET is_featured = true, featured_expires_at = $1 WHERE id = $2`;
          updateParams = [expiresAt, listingId];
          break;
        case 'top_placement':
          updateQuery = `UPDATE listings SET is_top_placement = true, top_placement_expires_at = $1 WHERE id = $2`;
          updateParams = [expiresAt, listingId];
          break;
        case 'urgent':
          updateQuery = `UPDATE listings SET has_urgent_badge = true, urgent_badge_expires_at = $1 WHERE id = $2`;
          updateParams = [expiresAt, listingId];
          break;
      }
      
      await pool.query(updateQuery, updateParams);
      
      console.log('✅ Boost activated for listing:', listingId);
      
      return res.json({
        success: true,
        message: `${boost_type} boost activated successfully!`,
        data: {
          transaction_ref: transactionRef,
          status: 'successful',
          amount: amount,
          boost_type: boost_type,
          duration_days: duration_days
        }
      });
    }
    
    // For production with Intouch
    res.json({
      success: true,
      message: 'Payment initiated. Please check your phone.',
      data: {
        transaction_ref: transactionRef,
        status: 'pending',
        amount: amount,
        boost_type: boost_type
      }
    });
    
  } catch (error) {
    console.error('❌ Boost payment error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/v1/business-profiles
 * Create or update business profile
 */
app.post('/api/v1/business-profiles', protect, async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      business_name,
      registration_number,
      tax_id,
      website,
      description,
      categories,
      services,
      operating_hours,
      contact_email,
      contact_phone,
      social_links,
      tier = 'basic'
    } = req.body;
    
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 30);
    
    const result = await pool.query(
      `INSERT INTO business_profiles (
        user_id, business_name, registration_number, tax_id, website,
        description, categories, services, operating_hours, contact_email,
        contact_phone, social_links, tier, expires_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      ON CONFLICT (user_id) DO UPDATE SET
        business_name = EXCLUDED.business_name,
        registration_number = EXCLUDED.registration_number,
        description = EXCLUDED.description,
        updated_at = NOW()
      RETURNING *`,
      [userId, business_name, registration_number, tax_id, website,
       description, categories, services, operating_hours, contact_email,
       contact_phone, social_links, tier, expiresAt]
    );
    
    res.json({
      success: true,
      message: 'Business profile created/updated successfully',
      profile: result.rows[0]
    });
    
  } catch (error) {
    console.error('Business profile error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/v1/advertisements
 * Create advertisement
 */
app.post('/api/v1/advertisements', protect, async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      title, description, image_url, target_url,
      placement, duration_days, fee_amount
    } = req.body;
    
    const startsAt = new Date();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + duration_days);
    
    const result = await pool.query(
      `INSERT INTO advertisements (
        user_id, title, description, image_url, target_url,
        placement, duration_days, fee_amount, starts_at, expires_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *`,
      [userId, title, description, image_url, target_url,
       placement, duration_days, fee_amount, startsAt, expiresAt]
    );
    
    res.json({
      success: true,
      message: 'Advertisement created successfully',
      advertisement: result.rows[0]
    });
    
  } catch (error) {
    console.error('Advertisement error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================
// REVIEWS SYSTEM
// ============================================

/**
 * POST /api/v1/reviews
 * Create a review
 */
app.post('/api/v1/reviews', protect, async (req, res) => {
  try {
    const { reviewee_id, listing_id, rating, comment } = req.body;
    const reviewer_id = req.user.id;
    
    if (reviewer_id === reviewee_id) {
      return res.status(400).json({ success: false, message: 'You cannot review yourself' });
    }
    
    // Check if user has purchased a lead for this listing
    const leadCheck = await pool.query(
      `SELECT id FROM leads 
       WHERE listing_id = $1 AND buyer_id = $2 
       AND lead_fee_paid = true`,
      [listing_id, reviewer_id]
    );
    
    if (leadCheck.rows.length === 0) {
      return res.status(403).json({ success: false, message: 'You can only review listings you have purchased' });
    }
    
    const result = await pool.query(
      `INSERT INTO reviews (reviewer_id, reviewee_id, listing_id, rating, comment, status)
       VALUES ($1, $2, $3, $4, $5, 'published')
       RETURNING id, created_at`,
      [reviewer_id, reviewee_id, listing_id, rating, comment]
    );
    
    // Update user profile rating
    await pool.query('SELECT update_provider_rating()');
    
    res.json({
      success: true,
      message: 'Review submitted successfully',
      review: result.rows[0]
    });
    
  } catch (error) {
    console.error('Create review error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/v1/reviews/user/:userId
 * Get all reviews for a user
 */
app.get('/api/v1/reviews/user/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    
    const result = await pool.query(
      `SELECT r.*, u.full_name as reviewer_name, l.title as listing_title
       FROM reviews r
       LEFT JOIN users u ON r.reviewer_id = u.id
       LEFT JOIN listings l ON r.listing_id = l.id
       WHERE r.reviewee_id = $1 AND r.status = 'published'
       ORDER BY r.created_at DESC`,
      [userId]
    );
    
    const stats = await pool.query(
      `SELECT 
         COUNT(*) as total_reviews,
         AVG(rating) as average_rating
       FROM reviews
       WHERE reviewee_id = $1 AND status = 'published'`,
      [userId]
    );
    
    res.json({
      success: true,
      reviews: result.rows,
      stats: {
        total: parseInt(stats.rows[0].total_reviews || 0),
        average: parseFloat(stats.rows[0].average_rating || 0)
      }
    });
    
  } catch (error) {
    console.error('Get user reviews error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/v1/reviews/listing/:listingId
 * Get all reviews for a listing
 */
app.get('/api/v1/reviews/listing/:listingId', async (req, res) => {
  try {
    const { listingId } = req.params;
    
    const result = await pool.query(
      `SELECT r.*, u.full_name as reviewer_name
       FROM reviews r
       LEFT JOIN users u ON r.reviewer_id = u.id
       WHERE r.listing_id = $1 AND r.status = 'published'
       ORDER BY r.created_at DESC`,
      [listingId]
    );
    
    res.json({
      success: true,
      reviews: result.rows,
      count: result.rows.length
    });
    
  } catch (error) {
    console.error('Get listing reviews error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================
// SEARCH ENDPOINTS
// ============================================

/**
 * GET /api/v1/search
 * Global search across listings
 */
app.get('/api/v1/search', async (req, res) => {
  try {
    const { q, category, min_price, max_price, sort = 'relevance', limit = 20, page = 1 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    
    let query = `
      SELECT l.*, u.full_name as seller_name, mc.name as category_name
      FROM listings l
      LEFT JOIN users u ON l.user_id = u.id
      LEFT JOIN main_categories mc ON l.main_category_id = mc.id
      WHERE l.status = 'active'
        AND (l.title ILIKE $1 OR l.description ILIKE $1)
    `;
    
    const params = [`%${q}%`];
    let paramIndex = 2;
    
    if (category) {
      query += ` AND l.main_category_id = $${paramIndex}`;
      params.push(category);
      paramIndex++;
    }
    
    if (min_price) {
      query += ` AND l.price >= $${paramIndex}`;
      params.push(min_price);
      paramIndex++;
    }
    
    if (max_price) {
      query += ` AND l.price <= $${paramIndex}`;
      params.push(max_price);
      paramIndex++;
    }
    
    query += ` ORDER BY l.created_at DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    params.push(parseInt(limit), offset);
    
    const result = await pool.query(query, params);
    
    const countResult = await pool.query(
      `SELECT COUNT(*) FROM listings 
       WHERE status = 'active' 
         AND (title ILIKE $1 OR description ILIKE $1)`,
      [`%${q}%`]
    );
    
    res.json({
      success: true,
      listings: result.rows,
      total: parseInt(countResult.rows[0].count),
      page: parseInt(page),
      limit: parseInt(limit),
      totalPages: Math.ceil(parseInt(countResult.rows[0].count) / parseInt(limit))
    });
    
  } catch (error) {
    console.error('Search error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/v1/search/nearby
 * Search listings near a location
 */
app.get('/api/v1/search/nearby', async (req, res) => {
  try {
    const { lat, lng, radius = 10, q = '' } = req.query;
    
    if (!lat || !lng) {
      return res.status(400).json({ success: false, message: 'Latitude and longitude required' });
    }
    
    const result = await pool.query(`
      SELECT l.*, u.full_name as seller_name, mc.name as category_name,
             (
               6371 * acos(
                 cos(radians($1)) * cos(radians(latitude)) * 
                 cos(radians(longitude) - radians($2)) + 
                 sin(radians($1)) * sin(radians(latitude))
               )
             ) AS distance_km
      FROM listings l
      LEFT JOIN users u ON l.user_id = u.id
      LEFT JOIN main_categories mc ON l.main_category_id = mc.id
      WHERE l.status = 'active'
        AND latitude IS NOT NULL 
        AND longitude IS NOT NULL
        AND (l.title ILIKE $3 OR l.description ILIKE $3)
        AND (
          6371 * acos(
            cos(radians($1)) * cos(radians(latitude)) * 
            cos(radians(longitude) - radians($2)) + 
            sin(radians($1)) * sin(radians(latitude))
          )
        ) < $4
      ORDER BY distance_km
      LIMIT 50
    `, [lat, lng, `%${q}%`, radius]);
    
    res.json({
      success: true,
      listings: result.rows,
      count: result.rows.length
    });
    
  } catch (error) {
    console.error('Nearby search error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================
// NOTIFICATIONS
// ============================================

/**
 * GET /api/v1/notifications
 * Get user notifications
 */
app.get('/api/v1/notifications', protect, async (req, res) => {
  try {
    const userId = req.user.id;
    const { limit = 20, offset = 0 } = req.query;
    
    const result = await pool.query(
      `SELECT * FROM notifications 
       WHERE user_id = $1 
       ORDER BY created_at DESC 
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    );
    
    const unreadCount = await pool.query(
      `SELECT COUNT(*) FROM notifications 
       WHERE user_id = $1 AND is_read = false`,
      [userId]
    );
    
    res.json({
      success: true,
      notifications: result.rows,
      unread_count: parseInt(unreadCount.rows[0].count),
      count: result.rows.length
    });
    
  } catch (error) {
    console.error('Get notifications error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * PUT /api/v1/notifications/:id/read
 * Mark notification as read
 */
app.put('/api/v1/notifications/:id/read', protect, async (req, res) => {
  try {
    const notificationId = req.params.id;
    const userId = req.user.id;
    
    const result = await pool.query(
      `UPDATE notifications 
       SET is_read = true 
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [notificationId, userId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }
    
    res.json({
      success: true,
      message: 'Notification marked as read',
      notification: result.rows[0]
    });
    
  } catch (error) {
    console.error('Mark notification read error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================
// BOOKINGS
// ============================================

/**
 * POST /api/v1/bookings
 * Create a booking
 */
app.post('/api/v1/bookings', protect, async (req, res) => {
  try {
    const { listing_id, booking_date, booking_time, notes } = req.body;
    const buyer_id = req.user.id;
    
    // Get listing provider
    const listingResult = await pool.query(
      'SELECT user_id as provider_id FROM listings WHERE id = $1',
      [listing_id]
    );
    
    if (listingResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    const provider_id = listingResult.rows[0].provider_id;
    
    // Check if user has purchased lead for this listing
    const leadCheck = await pool.query(
      `SELECT id FROM leads 
       WHERE listing_id = $1 AND buyer_id = $2 
       AND lead_fee_paid = true`,
      [listing_id, buyer_id]
    );
    
    if (leadCheck.rows.length === 0) {
      return res.status(403).json({ success: false, message: 'You must purchase a lead before booking' });
    }
    
    const result = await pool.query(
      `INSERT INTO bookings (listing_id, buyer_id, provider_id, booking_date, booking_time, notes)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [listing_id, buyer_id, provider_id, booking_date, booking_time, notes]
    );
    
    res.json({
      success: true,
      message: 'Booking created successfully',
      booking: result.rows[0]
    });
    
  } catch (error) {
    console.error('Create booking error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/v1/bookings/:id
 * Get booking details
 */
app.get('/api/v1/bookings/:id', protect, async (req, res) => {
  try {
    const bookingId = req.params.id;
    const userId = req.user.id;
    
    const result = await pool.query(
      `SELECT b.*, l.title as listing_title, l.price as listing_price,
              buyer.full_name as buyer_name, buyer.phone as buyer_phone,
              provider.full_name as provider_name, provider.phone as provider_phone
       FROM bookings b
       JOIN listings l ON b.listing_id = l.id
       JOIN users buyer ON b.buyer_id = buyer.id
       JOIN users provider ON b.provider_id = provider.id
       WHERE b.id = $1 AND (b.buyer_id = $2 OR b.provider_id = $2)`,
      [bookingId, userId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }
    
    res.json({
      success: true,
      booking: result.rows[0]
    });
    
  } catch (error) {
    console.error('Get booking error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/v1/listings/:id/availability
 * Get listing availability
 */
app.get('/api/v1/listings/:id/availability', async (req, res) => {
  try {
    const listingId = req.params.id;
    const { date } = req.query;
    
    let query = `
      SELECT booking_date, booking_time, status
      FROM bookings
      WHERE listing_id = $1
    `;
    const params = [listingId];
    
    if (date) {
      query += ` AND booking_date = $2`;
      params.push(date);
    }
    
    const result = await pool.query(query, params);
    
    res.json({
      success: true,
      bookings: result.rows,
      count: result.rows.length
    });
    
  } catch (error) {
    console.error('Get availability error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});
// ============================================
// PREMIUM FEATURES - BOOST LISTINGS
// ============================================

/**
 * POST /api/v1/listings/:id/boost/featured
 * Make a listing featured (appears at top of category)
 */
app.post('/api/v1/listings/:id/boost/featured', protect, async (req, res) => {
  try {
    const listingId = req.params.id;
    const userId = req.user.id;
    const { duration_days = 7 } = req.body;
    
    const listingCheck = await pool.query(
      'SELECT id, user_id, is_featured FROM listings WHERE id = $1',
      [listingId]
    );
    
    if (listingCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    if (listingCheck.rows[0].user_id !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + duration_days);
    
    await pool.query(
      `UPDATE listings 
       SET is_featured = true, 
           featured_expires_at = $1,
           updated_at = NOW()
       WHERE id = $2`,
      [expiresAt, listingId]
    );
    
    res.json({
      success: true,
      message: `Listing boosted as featured for ${duration_days} days`,
      data: {
        listing_id: listingId,
        is_featured: true,
        expires_at: expiresAt,
        fee: 5000
      }
    });
    
  } catch (error) {
    console.error('Featured boost error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/v1/listings/:id/boost/top-placement
 * Make a listing appear at top of search results
 */
app.post('/api/v1/listings/:id/boost/top-placement', protect, async (req, res) => {
  try {
    const listingId = req.params.id;
    const userId = req.user.id;
    const { duration_days = 7 } = req.body;
    
    const listingCheck = await pool.query(
      'SELECT id, user_id FROM listings WHERE id = $1',
      [listingId]
    );
    
    if (listingCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    if (listingCheck.rows[0].user_id !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + duration_days);
    
    await pool.query(
      `UPDATE listings 
       SET is_top_placement = true, 
           top_placement_expires_at = $1,
           updated_at = NOW()
       WHERE id = $2`,
      [expiresAt, listingId]
    );
    
    res.json({
      success: true,
      message: `Listing boosted to top placement for ${duration_days} days`,
      data: {
        listing_id: listingId,
        is_top_placement: true,
        expires_at: expiresAt,
        fee: 10000
      }
    });
    
  } catch (error) {
    console.error('Top placement boost error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/v1/listings/:id/boost/urgent
 * Add urgent badge to listing
 */
app.post('/api/v1/listings/:id/boost/urgent', protect, async (req, res) => {
  try {
    const listingId = req.params.id;
    const userId = req.user.id;
    const { duration_days = 3 } = req.body;
    
    const listingCheck = await pool.query(
      'SELECT id, user_id FROM listings WHERE id = $1',
      [listingId]
    );
    
    if (listingCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    if (listingCheck.rows[0].user_id !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + duration_days);
    
    await pool.query(
      `UPDATE listings 
       SET has_urgent_badge = true, 
           urgent_badge_expires_at = $1,
           updated_at = NOW()
       WHERE id = $2`,
      [expiresAt, listingId]
    );
    
    res.json({
      success: true,
      message: `Urgent badge added to listing for ${duration_days} days`,
      data: {
        listing_id: listingId,
        has_urgent_badge: true,
        expires_at: expiresAt,
        fee: 2000
      }
    });
    
  } catch (error) {
    console.error('Urgent badge error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/v1/business-profiles
 * Create or update business profile
 */
app.post('/api/v1/business-profiles', protect, async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      business_name,
      registration_number,
      tax_id,
      website,
      description,
      categories,
      services,
      operating_hours,
      contact_email,
      contact_phone,
      social_links,
      tier = 'basic'
    } = req.body;
    
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 30);
    
    const result = await pool.query(
      `INSERT INTO business_profiles (
        user_id, business_name, registration_number, tax_id, website,
        description, categories, services, operating_hours, contact_email,
        contact_phone, social_links, tier, expires_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      ON CONFLICT (user_id) DO UPDATE SET
        business_name = EXCLUDED.business_name,
        registration_number = EXCLUDED.registration_number,
        description = EXCLUDED.description,
        updated_at = NOW()
      RETURNING *`,
      [userId, business_name, registration_number, tax_id, website,
       description, categories, services, operating_hours, contact_email,
       contact_phone, social_links, tier, expiresAt]
    );
    
    res.json({
      success: true,
      message: 'Business profile created/updated successfully',
      profile: result.rows[0]
    });
    
  } catch (error) {
    console.error('Business profile error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/v1/advertisements
 * Create advertisement
 */
app.post('/api/v1/advertisements', protect, async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      title, description, image_url, target_url,
      placement, duration_days, fee_amount
    } = req.body;
    
    const startsAt = new Date();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + duration_days);
    
    const result = await pool.query(
      `INSERT INTO advertisements (
        user_id, title, description, image_url, target_url,
        placement, duration_days, fee_amount, starts_at, expires_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *`,
      [userId, title, description, image_url, target_url,
       placement, duration_days, fee_amount, startsAt, expiresAt]
    );
    
    res.json({
      success: true,
      message: 'Advertisement created successfully',
      advertisement: result.rows[0]
    });
    
  } catch (error) {
    console.error('Advertisement error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================
// REVIEWS SYSTEM
// ============================================

/**
 * POST /api/v1/reviews
 * Create a review
 */
app.post('/api/v1/reviews', protect, async (req, res) => {
  try {
    const { reviewee_id, listing_id, rating, comment } = req.body;
    const reviewer_id = req.user.id;
    
    if (reviewer_id === reviewee_id) {
      return res.status(400).json({ success: false, message: 'You cannot review yourself' });
    }
    
    // Check if user has purchased a lead for this listing
    const leadCheck = await pool.query(
      `SELECT id FROM leads 
       WHERE listing_id = $1 AND buyer_id = $2 
       AND lead_fee_paid = true`,
      [listing_id, reviewer_id]
    );
    
    if (leadCheck.rows.length === 0) {
      return res.status(403).json({ success: false, message: 'You can only review listings you have purchased' });
    }
    
    const result = await pool.query(
      `INSERT INTO reviews (reviewer_id, reviewee_id, listing_id, rating, comment, status)
       VALUES ($1, $2, $3, $4, $5, 'published')
       RETURNING id, created_at`,
      [reviewer_id, reviewee_id, listing_id, rating, comment]
    );
    
    // Update user profile rating
    await pool.query('SELECT update_provider_rating()');
    
    res.json({
      success: true,
      message: 'Review submitted successfully',
      review: result.rows[0]
    });
    
  } catch (error) {
    console.error('Create review error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/v1/reviews/user/:userId
 * Get all reviews for a user
 */
app.get('/api/v1/reviews/user/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    
    const result = await pool.query(
      `SELECT r.*, u.full_name as reviewer_name, l.title as listing_title
       FROM reviews r
       LEFT JOIN users u ON r.reviewer_id = u.id
       LEFT JOIN listings l ON r.listing_id = l.id
       WHERE r.reviewee_id = $1 AND r.status = 'published'
       ORDER BY r.created_at DESC`,
      [userId]
    );
    
    const stats = await pool.query(
      `SELECT 
         COUNT(*) as total_reviews,
         AVG(rating) as average_rating
       FROM reviews
       WHERE reviewee_id = $1 AND status = 'published'`,
      [userId]
    );
    
    res.json({
      success: true,
      reviews: result.rows,
      stats: {
        total: parseInt(stats.rows[0].total_reviews || 0),
        average: parseFloat(stats.rows[0].average_rating || 0)
      }
    });
    
  } catch (error) {
    console.error('Get user reviews error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/v1/reviews/listing/:listingId
 * Get all reviews for a listing
 */
app.get('/api/v1/reviews/listing/:listingId', async (req, res) => {
  try {
    const { listingId } = req.params;
    
    const result = await pool.query(
      `SELECT r.*, u.full_name as reviewer_name
       FROM reviews r
       LEFT JOIN users u ON r.reviewer_id = u.id
       WHERE r.listing_id = $1 AND r.status = 'published'
       ORDER BY r.created_at DESC`,
      [listingId]
    );
    
    res.json({
      success: true,
      reviews: result.rows,
      count: result.rows.length
    });
    
  } catch (error) {
    console.error('Get listing reviews error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================
// SEARCH ENDPOINTS
// ============================================

/**
 * GET /api/v1/search
 * Global search across listings
 */
app.get('/api/v1/search', async (req, res) => {
  try {
    const { q, category, min_price, max_price, sort = 'relevance', limit = 20, page = 1 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    
    let query = `
      SELECT l.*, u.full_name as seller_name, mc.name as category_name
      FROM listings l
      LEFT JOIN users u ON l.user_id = u.id
      LEFT JOIN main_categories mc ON l.main_category_id = mc.id
      WHERE l.status = 'active'
        AND (l.title ILIKE $1 OR l.description ILIKE $1)
    `;
    
    const params = [`%${q}%`];
    let paramIndex = 2;
    
    if (category) {
      query += ` AND l.main_category_id = $${paramIndex}`;
      params.push(category);
      paramIndex++;
    }
    
    if (min_price) {
      query += ` AND l.price >= $${paramIndex}`;
      params.push(min_price);
      paramIndex++;
    }
    
    if (max_price) {
      query += ` AND l.price <= $${paramIndex}`;
      params.push(max_price);
      paramIndex++;
    }
    
    query += ` ORDER BY l.created_at DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    params.push(parseInt(limit), offset);
    
    const result = await pool.query(query, params);
    
    const countResult = await pool.query(
      `SELECT COUNT(*) FROM listings 
       WHERE status = 'active' 
         AND (title ILIKE $1 OR description ILIKE $1)`,
      [`%${q}%`]
    );
    
    res.json({
      success: true,
      listings: result.rows,
      total: parseInt(countResult.rows[0].count),
      page: parseInt(page),
      limit: parseInt(limit),
      totalPages: Math.ceil(parseInt(countResult.rows[0].count) / parseInt(limit))
    });
    
  } catch (error) {
    console.error('Search error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/v1/search/nearby
 * Search listings near a location
 */
app.get('/api/v1/search/nearby', async (req, res) => {
  try {
    const { lat, lng, radius = 10, q = '' } = req.query;
    
    if (!lat || !lng) {
      return res.status(400).json({ success: false, message: 'Latitude and longitude required' });
    }
    
    const result = await pool.query(`
      SELECT l.*, u.full_name as seller_name, mc.name as category_name,
             (
               6371 * acos(
                 cos(radians($1)) * cos(radians(latitude)) * 
                 cos(radians(longitude) - radians($2)) + 
                 sin(radians($1)) * sin(radians(latitude))
               )
             ) AS distance_km
      FROM listings l
      LEFT JOIN users u ON l.user_id = u.id
      LEFT JOIN main_categories mc ON l.main_category_id = mc.id
      WHERE l.status = 'active'
        AND latitude IS NOT NULL 
        AND longitude IS NOT NULL
        AND (l.title ILIKE $3 OR l.description ILIKE $3)
        AND (
          6371 * acos(
            cos(radians($1)) * cos(radians(latitude)) * 
            cos(radians(longitude) - radians($2)) + 
            sin(radians($1)) * sin(radians(latitude))
          )
        ) < $4
      ORDER BY distance_km
      LIMIT 50
    `, [lat, lng, `%${q}%`, radius]);
    
    res.json({
      success: true,
      listings: result.rows,
      count: result.rows.length
    });
    
  } catch (error) {
    console.error('Nearby search error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================
// NOTIFICATIONS
// ============================================

/**
 * GET /api/v1/notifications
 * Get user notifications
 */
app.get('/api/v1/notifications', protect, async (req, res) => {
  try {
    const userId = req.user.id;
    const { limit = 20, offset = 0 } = req.query;
    
    const result = await pool.query(
      `SELECT * FROM notifications 
       WHERE user_id = $1 
       ORDER BY created_at DESC 
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    );
    
    const unreadCount = await pool.query(
      `SELECT COUNT(*) FROM notifications 
       WHERE user_id = $1 AND is_read = false`,
      [userId]
    );
    
    res.json({
      success: true,
      notifications: result.rows,
      unread_count: parseInt(unreadCount.rows[0].count),
      count: result.rows.length
    });
    
  } catch (error) {
    console.error('Get notifications error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * PUT /api/v1/notifications/:id/read
 * Mark notification as read
 */
app.put('/api/v1/notifications/:id/read', protect, async (req, res) => {
  try {
    const notificationId = req.params.id;
    const userId = req.user.id;
    
    const result = await pool.query(
      `UPDATE notifications 
       SET is_read = true 
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [notificationId, userId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }
    
    res.json({
      success: true,
      message: 'Notification marked as read',
      notification: result.rows[0]
    });
    
  } catch (error) {
    console.error('Mark notification read error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================
// BOOKINGS
// ============================================

/**
 * POST /api/v1/bookings
 * Create a booking
 */
app.post('/api/v1/bookings', protect, async (req, res) => {
  try {
    const { listing_id, booking_date, booking_time, notes } = req.body;
    const buyer_id = req.user.id;
    
    // Get listing provider
    const listingResult = await pool.query(
      'SELECT user_id as provider_id FROM listings WHERE id = $1',
      [listing_id]
    );
    
    if (listingResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    const provider_id = listingResult.rows[0].provider_id;
    
    // Check if user has purchased lead for this listing
    const leadCheck = await pool.query(
      `SELECT id FROM leads 
       WHERE listing_id = $1 AND buyer_id = $2 
       AND lead_fee_paid = true`,
      [listing_id, buyer_id]
    );
    
    if (leadCheck.rows.length === 0) {
      return res.status(403).json({ success: false, message: 'You must purchase a lead before booking' });
    }
    
    const result = await pool.query(
      `INSERT INTO bookings (listing_id, buyer_id, provider_id, booking_date, booking_time, notes)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [listing_id, buyer_id, provider_id, booking_date, booking_time, notes]
    );
    
    res.json({
      success: true,
      message: 'Booking created successfully',
      booking: result.rows[0]
    });
    
  } catch (error) {
    console.error('Create booking error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/v1/bookings/:id
 * Get booking details
 */
app.get('/api/v1/bookings/:id', protect, async (req, res) => {
  try {
    const bookingId = req.params.id;
    const userId = req.user.id;
    
    const result = await pool.query(
      `SELECT b.*, l.title as listing_title, l.price as listing_price,
              buyer.full_name as buyer_name, buyer.phone as buyer_phone,
              provider.full_name as provider_name, provider.phone as provider_phone
       FROM bookings b
       JOIN listings l ON b.listing_id = l.id
       JOIN users buyer ON b.buyer_id = buyer.id
       JOIN users provider ON b.provider_id = provider.id
       WHERE b.id = $1 AND (b.buyer_id = $2 OR b.provider_id = $2)`,
      [bookingId, userId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }
    
    res.json({
      success: true,
      booking: result.rows[0]
    });
    
  } catch (error) {
    console.error('Get booking error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/v1/listings/:id/availability
 * Get listing availability
 */
app.get('/api/v1/listings/:id/availability', async (req, res) => {
  try {
    const listingId = req.params.id;
    const { date } = req.query;
    
    let query = `
      SELECT booking_date, booking_time, status
      FROM bookings
      WHERE listing_id = $1
    `;
    const params = [listingId];
    
    if (date) {
      query += ` AND booking_date = $2`;
      params.push(date);
    }
    
    const result = await pool.query(query, params);
    
    res.json({
      success: true,
      bookings: result.rows,
      count: result.rows.length
    });
    
  } catch (error) {
    console.error('Get availability error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================
// LEAD ROUTES
// ============================================


const intouchService = require('./services/intouchService');
/**
 * POST /api/v1/listings/:id/purchase-lead
 * Purchase a lead for a listing - With proper pending lead handling
 */
app.post('/api/v1/listings/:id/purchase-lead', protect, async (req, res) => {
  try {
    const listingId = req.params.id;
    const buyerId = req.user.id;
    const { phone_number } = req.body;
    
    console.log('📞 Purchase lead request:', { listingId, buyerId, phone_number });
    
    // Validate phone number
    if (!phone_number) {
      return res.status(400).json({ 
        success: false, 
        message: 'Phone number is required for payment' 
      });
    }
    
    // Get listing details with lead fee
    const listingResult = await pool.query(`
      SELECT 
        l.*, 
        u.email as provider_email, 
        u.phone as provider_phone, 
        u.full_name as provider_name,
        mc.name as category_name,
        COALESCE(
          (SELECT fee_amount FROM category_pricing 
           WHERE main_category_id = l.main_category_id 
           AND pricing_type = 'lead_fee' 
           AND is_active = true 
           ORDER BY id DESC LIMIT 1), 
          1000
        ) as lead_fee
      FROM listings l
      JOIN users u ON l.user_id = u.id
      JOIN main_categories mc ON l.main_category_id = mc.id
      WHERE l.id = $1 AND l.status = 'active'
    `, [listingId]);
    
    if (listingResult.rows.length === 0) {
      return res.status(404).json({ 
        success: false, 
        message: 'Listing not found or not active' 
      });
    }
    
    const listing = listingResult.rows[0];
    const providerId = listing.user_id;
    const leadFee = parseFloat(listing.lead_fee);
    
    console.log('💰 Lead fee:', leadFee);
    
    // Prevent self-purchase
    if (providerId === buyerId) {
      return res.status(400).json({ 
        success: false, 
        message: 'You cannot purchase a lead for your own listing' 
      });
    }
    
    // Check for existing lead (including pending)
    const existingLead = await pool.query(`
      SELECT id, status, lead_fee_paid, created_at
      FROM leads 
      WHERE listing_id = $1 AND buyer_id = $2 
      AND status NOT IN ('refunded', 'expired')
    `, [listingId, buyerId]);
    
    // Handle existing lead
    if (existingLead.rows.length > 0) {
      const existing = existingLead.rows[0];
      
      // Case 1: Lead already paid and unlocked
      if (existing.lead_fee_paid === true) {
        return res.status(400).json({ 
          success: false, 
          message: 'You have already purchased a lead for this listing',
          code: 'ALREADY_PURCHASED'
        });
      }
      
      // Case 2: Lead exists but payment is pending - return existing transaction
      if (existing.lead_fee_paid === false) {
        // Get the existing payment
        const paymentResult = await pool.query(`
          SELECT tx_ref, status, created_at 
          FROM payments 
          WHERE lead_id = $1 
          ORDER BY id DESC LIMIT 1
        `, [existing.id]);
        
        let txRef = paymentResult.rows[0]?.tx_ref;
        let paymentStatus = paymentResult.rows[0]?.status || 'pending';
        
        // If no payment record exists, create one
        if (!txRef) {
          txRef = `LEAD-${listingId}-${buyerId}-${Date.now()}`;
          await pool.query(`
            INSERT INTO payments (user_id, listing_id, lead_id, payment_type, amount, phone_number, tx_ref, status, created_at)
            VALUES ($1, $2, $3, 'lead_fee', $4, $5, $6, 'pending', NOW())
          `, [buyerId, listingId, existing.id, leadFee, phone_number, txRef]);
        }
        
        console.log('🔄 Returning existing pending lead:', { leadId: existing.id, txRef });
        
        return res.json({
          success: true,
          message: 'You have an existing pending payment. Please complete the payment on your phone.',
          data: {
            lead_id: existing.id,
            amount: leadFee,
            status: paymentStatus,
            transaction_ref: txRef,
            existing: true,
            created_at: existing.created_at
          }
        });
      }
    }
    
    // No existing lead - create new one
    console.log('🆕 Creating new lead');
    
    // Generate unique transaction reference
    const transactionRef = `LEAD-${listingId}-${buyerId}-${Date.now()}`;
    
    // Create lead record with pending status
    const leadResult = await pool.query(`
      INSERT INTO leads (
        listing_id, 
        buyer_id, 
        provider_id, 
        lead_fee_amount, 
        status, 
        lead_fee_paid, 
        provider_contact_unlocked,
        created_at
      )
      VALUES ($1, $2, $3, $4, 'pending_payment', false, false, NOW())
      RETURNING id, created_at
    `, [listingId, buyerId, providerId, leadFee]);
    
    const leadId = leadResult.rows[0].id;
    console.log('✅ Lead created:', leadId);
    
    // Create payment record
    await pool.query(`
      INSERT INTO payments (
        user_id, 
        listing_id, 
        lead_id, 
        payment_type, 
        amount, 
        phone_number, 
        tx_ref, 
        status, 
        created_at
      )
      VALUES ($1, $2, $3, 'lead_fee', $4, $5, $6, 'pending', NOW())
    `, [buyerId, listingId, leadId, leadFee, phone_number, transactionRef]);
    
    // DEVELOPMENT MODE: Auto-confirm payment for testing
    if (process.env.NODE_ENV === 'development') {
      console.log('🔧 Development mode: Auto-confirming payment');
      
      // Update payment as successful
      await pool.query(`
        UPDATE payments 
        SET status = 'successful', 
            paid_at = NOW() 
        WHERE tx_ref = $1
      `, [transactionRef]);
      
      // Unlock the lead
      await pool.query(`
        UPDATE leads 
        SET lead_fee_paid = true, 
            provider_contact_unlocked = true,
            contact_unlocked_at = NOW(),
            status = 'active'
        WHERE id = $1
      `, [leadId]);
      
      // Get provider contact details
      const providerDetails = await pool.query(`
        SELECT phone, email, full_name FROM users WHERE id = $1
      `, [providerId]);
      
      console.log('✅ Lead auto-confirmed and unlocked');
      
      return res.json({
        success: true,
        message: 'Payment successful! Contact information unlocked.',
        data: {
          lead_id: leadId,
          amount: leadFee,
          amount_paid: leadFee,
          provider_name: providerDetails.rows[0]?.full_name || listing.provider_name,
          provider_contact: providerDetails.rows[0]?.phone || 'Contact unlocked',
          provider_email: providerDetails.rows[0]?.email || 'Email unlocked',
          status: 'successful',
          transaction_ref: transactionRef,
          is_contact_unlocked: true
        }
      });
    }
    
    // PRODUCTION MODE: Return pending for Intouch
    console.log('📱 Returning pending payment for Intouch');
    
    return res.json({
      success: true,
      message: 'Payment initiated. Please check your phone to complete payment.',
      data: {
        lead_id: leadId,
        amount: leadFee,
        status: 'processing',
        transaction_ref: transactionRef,
        payment_status: 'pending_confirmation'
      },
      instructions: {
        step1: `📱 Check your phone (${phone_number}) for a payment request`,
        step2: '🔐 Enter your Mobile Money PIN to authorize',
        step3: '⏳ Wait for confirmation - page will update automatically',
        amount: `${leadFee.toLocaleString()} RWF`
      }
    });
    
  } catch (error) {
    console.error('❌ Purchase lead error:', error);
    res.status(500).json({ 
      success: false, 
      message: 'Internal server error. Please try again.',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * GET /api/v1/payments/status/:reference
 * Check payment status - UNIFIED (works for lead purchases, listing fees, AND premium boosts)
 */
app.get('/api/v1/payments/status/:reference', protect, async (req, res) => {
  try {
    const { reference } = req.params;
    const userId = req.user.id;
    
    console.log('🔍 Payment status request:', { reference, userId });
    
    // First, get the payment record
    const paymentResult = await pool.query(`
      SELECT 
        p.id, 
        p.status, 
        p.amount, 
        p.paid_at, 
        p.created_at,
        p.tx_ref,
        p.user_id,
        p.listing_id,
        p.lead_id,
        p.payment_type
      FROM payments p
      WHERE p.tx_ref = $1
    `, [reference]);
    
    console.log('🔍 Found payment records:', paymentResult.rows.length);
    
    if (paymentResult.rows.length === 0) {
      return res.status(404).json({ 
        success: false, 
        message: 'Payment not found' 
      });
    }
    
    const payment = paymentResult.rows[0];
    
    // Verify the payment belongs to the requesting user
    if (payment.user_id !== userId) {
      console.log('⚠️ Payment belongs to different user:', payment.user_id, 'vs', userId);
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    
    // Build base response
    const responseData = {
      id: payment.id,
      status: payment.status,
      amount: parseFloat(payment.amount),
      paid_at: payment.paid_at,
      created_at: payment.created_at,
      tx_ref: payment.tx_ref,
      payment_type: payment.payment_type
    };
    
    // Handle different payment types
    const isPremiumPayment = payment.payment_type === 'premium_featured' || 
                            payment.payment_type === 'premium_top_placement' || 
                            payment.payment_type === 'premium_urgent';
    
    // If this is a lead payment (has lead_id), get lead-specific info
    if (payment.lead_id) {
      const leadResult = await pool.query(`
        SELECT lead_fee_paid, provider_contact_unlocked, status as lead_status
        FROM leads 
        WHERE id = $1
      `, [payment.lead_id]);
      
      if (leadResult.rows.length > 0) {
        responseData.is_contact_unlocked = leadResult.rows[0].provider_contact_unlocked === true;
        responseData.lead_status = leadResult.rows[0].lead_status;
        responseData.lead_fee_paid = leadResult.rows[0].lead_fee_paid;
      }
    }
    
    // If this is a premium boost payment, get boost-specific info
    if (isPremiumPayment && payment.listing_id) {
      const boostResult = await pool.query(`
        SELECT 
          is_featured,
          featured_expires_at,
          is_top_placement,
          top_placement_expires_at,
          has_urgent_badge,
          urgent_badge_expires_at
        FROM listings 
        WHERE id = $1
      `, [payment.listing_id]);
      
      if (boostResult.rows.length > 0) {
        const boost = boostResult.rows[0];
        
        // Determine which boost type was purchased
        if (payment.payment_type === 'premium_featured') {
          responseData.boost_type = 'featured';
          responseData.is_active = boost.is_featured;
          responseData.expires_at = boost.featured_expires_at;
        } else if (payment.payment_type === 'premium_top_placement') {
          responseData.boost_type = 'top_placement';
          responseData.is_active = boost.is_top_placement;
          responseData.expires_at = boost.top_placement_expires_at;
        } else if (payment.payment_type === 'premium_urgent') {
          responseData.boost_type = 'urgent';
          responseData.is_active = boost.has_urgent_badge;
          responseData.expires_at = boost.urgent_badge_expires_at;
        }
      }
    }
    
    res.json({
      success: true,
      payment: responseData
    });
    
  } catch (error) {
    console.error('❌ Payment status error:', error);
    res.status(500).json({ 
      success: false, 
      message: error.message 
    });
  }
});

/**
 * DELETE /api/v1/test/cleanup-leads
 * Cleanup endpoint for testing - removes pending leads for current user
 */
app.delete('/api/v1/test/cleanup-leads', protect, async (req, res) => {
  try {
    const userId = req.user.id;
    
    if (!userId) {
      return res.status(401).json({ success: false, message: 'Unauthorized' });
    }
    
    // Get pending leads count
    const pendingLeads = await pool.query(
      `SELECT id FROM leads WHERE buyer_id = $1 AND lead_fee_paid = false`,
      [userId]
    );
    
    if (pendingLeads.rows.length === 0) {
      return res.json({
        success: true,
        message: 'No pending leads to clean up',
        deleted_count: 0
      });
    }
    
    // Delete payments first (due to foreign key)
    await pool.query(
      `DELETE FROM payments WHERE lead_id IN (SELECT id FROM leads WHERE buyer_id = $1 AND lead_fee_paid = false)`,
      [userId]
    );
    
    // Delete pending leads
    const deleteResult = await pool.query(
      `DELETE FROM leads WHERE buyer_id = $1 AND lead_fee_paid = false RETURNING id`,
      [userId]
    );
    
    res.json({
      success: true,
      message: `Cleaned up ${deleteResult.rows.length} pending leads`,
      deleted_count: deleteResult.rows.length
    });
    
  } catch (error) {
    console.error('Cleanup error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});
/**
 * POST /api/v1/payments/intouch-webhook
 * Handle Intouch payment callbacks (including insufficient balance)
 */
app.post('/api/v1/payments/intouch-webhook', async (req, res) => {
  try {
    const webhookData = req.body;
    console.log('📞 Intouch webhook received:', JSON.stringify(webhookData, null, 2));
    
    const { 
      transaction_id, 
      reference, 
      status, 
      amount, 
      phone,
      message,
      code 
    } = webhookData;
    
    const paymentResult = await pool.query(
      `SELECT id, lead_id, listing_id, user_id FROM payments WHERE tx_ref = $1`,
      [reference]
    );
    
    if (paymentResult.rows.length === 0) {
      return res.status(200).json({ success: true, message: 'Payment not found' });
    }
    
    const payment = paymentResult.rows[0];
    
    // Check for insufficient balance specifically
    const isInsufficientBalance = 
      status === 'FAILED' && 
      (message?.toLowerCase().includes('insufficient') || 
       code === 'INSUFFICIENT_FUNDS');
    
    if (status === 'SUCCESS' || status === 'successful') {
      // Payment successful - unlock contact
      await pool.query(
        `UPDATE payments SET status = 'successful', paid_at = NOW(), transaction_id = $1 WHERE id = $2`,
        [transaction_id, payment.id]
      );
      
      await pool.query(
        `UPDATE leads 
         SET lead_fee_paid = true, 
             provider_contact_unlocked = true,
             contact_unlocked_at = NOW(),
             status = 'active'
         WHERE id = $1`,
        [payment.lead_id]
      );
      
      console.log(`✅ Payment successful for lead ${payment.lead_id}`);
      
    } else if (isInsufficientBalance) {
      // Insufficient balance - mark as failed with specific reason
      await pool.query(
        `UPDATE payments 
         SET status = 'failed', 
             flutterwave_response = $1 
         WHERE id = $2`,
        [JSON.stringify({ error: 'Insufficient balance', message }), payment.id]
      );
      
      await pool.query(
        `UPDATE leads SET status = 'payment_failed', payment_error = 'Insufficient balance' WHERE id = $1`,
        [payment.lead_id]
      );
      
      console.log(`❌ Payment failed - Insufficient balance for lead ${payment.lead_id}`);
      
      // Send notification to user
      await pool.query(
        `INSERT INTO notifications (user_id, type, title, message, data)
         VALUES ($1, 'payment_failed', 'Payment Failed - Insufficient Balance', 
                 'Your payment of ${amount} RWF could not be completed due to insufficient balance. Please add funds and try again.',
                 $2)`,
        [payment.user_id, JSON.stringify({ lead_id: payment.lead_id, reason: 'insufficient_balance' })]
      );
      
    } else if (status === 'FAILED' || status === 'failed') {
      // Other payment failures
      await pool.query(
        `UPDATE payments SET status = 'failed', flutterwave_response = $1 WHERE id = $2`,
        [JSON.stringify({ error: message }), payment.id]
      );
      
      await pool.query(
        `UPDATE leads SET status = 'payment_failed' WHERE id = $1`,
        [payment.lead_id]
      );
      
      console.log(`❌ Payment failed for lead ${payment.lead_id}: ${message}`);
    }
    
    res.status(200).json({ success: true, message: 'Webhook processed' });
    
  } catch (error) {
    console.error('Webhook error:', error);
    res.status(200).json({ success: false, message: error.message });
  }
});

app.get('/api/v1/leads/my', protect, async (req, res) => {
  try {
    const userId = req.user.id;
    
    const result = await pool.query(`
      SELECT 
        l.id,
        l.listing_id,
        l.lead_fee_amount,
        l.status,
        l.created_at,
        l.contact_unlocked_at,
        l.lead_fee_paid,
        l.provider_contact_unlocked,
        l.provider_contact,
        li.title as listing_title,
        li.price as listing_price,
        li.status as listing_status,
        u.full_name as provider_name,
        u.email as provider_email,
        u.phone as provider_phone
      FROM leads l
      JOIN listings li ON l.listing_id = li.id
      JOIN users u ON li.user_id = u.id
      WHERE l.buyer_id = $1
      ORDER BY l.created_at DESC
    `, [userId]);
    
    const leads = result.rows.map(lead => {
      const isContactUnlocked = lead.lead_fee_paid === true && lead.provider_contact_unlocked === true;
      
      return {
        id: lead.id,
        listing_id: lead.listing_id,
        listing_title: lead.listing_title,
        listing_price: parseFloat(lead.listing_price),
        listing_status: lead.listing_status,
        provider_name: lead.provider_name,
        provider_email: isContactUnlocked ? lead.provider_email : '********@*****.***',
        provider_contact: isContactUnlocked ? lead.provider_contact : '********',
        lead_fee_amount: parseFloat(lead.lead_fee_amount),
        amount_paid: lead.lead_fee_paid ? parseFloat(lead.lead_fee_amount) : 0,
        status: lead.status,
        payment_status: lead.lead_fee_paid ? 'confirmed' : 'pending',
        created_at: lead.created_at,
        contact_unlocked_at: lead.contact_unlocked_at,
        is_contact_unlocked: isContactUnlocked,
        status_message: isContactUnlocked 
          ? '✅ Contact unlocked - You can now contact the provider'
          : lead.lead_fee_paid 
            ? '⏳ Payment confirmed - Admin will unlock contact soon'
            : '💳 Payment pending - Complete payment to unlock contact'
      };
    });
    
    res.json({ success: true, leads: leads, count: leads.length });
  } catch (error) {
    console.error('Error fetching user leads:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================
// USER PROFILE ROUTES
// ============================================

app.get('/api/v1/users/:id/listings', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(`
      SELECT l.id, l.title, l.price, l.status, l.view_count, l.created_at,
             mc.name as category_name
      FROM listings l
      JOIN main_categories mc ON l.main_category_id = mc.id
      WHERE l.user_id = $1
      ORDER BY l.created_at DESC
    `, [id]);
    
    res.json({ success: true, listings: result.rows });
  } catch (error) {
    console.error('Error fetching user listings:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/v1/users/me', protect, async (req, res) => {
  try {
    const userId = req.user.id;
    
    const userResult = await pool.query(
      'SELECT id, email, phone, full_name, user_type, is_verified, created_at, account_number FROM users WHERE id = $1',
      [userId]
    );
    
    if (userResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    
    const user = userResult.rows[0];
    
    const profileResult = await pool.query(
      'SELECT bio, province_id, district_id, sector, village, latitude, longitude FROM user_profiles WHERE user_id = $1',
      [userId]
    );
    
    const profile = profileResult.rows[0] || {};
    const mergedUser = {
      ...user,
      bio: profile.bio || null,
      province_id: profile.province_id || null,
      district_id: profile.district_id || null,
      sector: profile.sector || null,
      village: profile.village || null,
      latitude: profile.latitude ? parseFloat(profile.latitude) : null,
      longitude: profile.longitude ? parseFloat(profile.longitude) : null,
    };
    
    res.json({ success: true, user: mergedUser });
  } catch (error) {
    console.error('Get profile error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.put('/api/v1/users/me', protect, async (req, res) => {
  try {
    const { full_name, phone, bio, province_id, district_id, sector, village, latitude, longitude } = req.body;
    
    if (full_name || phone) {
      await pool.query(
        'UPDATE users SET full_name = COALESCE($1, full_name), phone = COALESCE($2, phone), updated_at = NOW() WHERE id = $3',
        [full_name, phone, req.user.id]
      );
    }
    
    const profileExists = await pool.query('SELECT id FROM user_profiles WHERE user_id = $1', [req.user.id]);
    
    if (profileExists.rows.length === 0) {
      await pool.query(`
        INSERT INTO user_profiles (user_id, bio, province_id, district_id, sector, village, latitude, longitude)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `, [req.user.id, bio, province_id, district_id, sector, village, latitude, longitude]);
    } else {
      await pool.query(`
        UPDATE user_profiles 
        SET bio = COALESCE($1, bio),
            province_id = COALESCE($2, province_id),
            district_id = COALESCE($3, district_id),
            sector = COALESCE($4, sector),
            village = COALESCE($5, village),
            latitude = COALESCE($6, latitude),
            longitude = COALESCE($7, longitude),
            updated_at = NOW()
        WHERE user_id = $8
      `, [bio, province_id, district_id, sector, village, latitude, longitude, req.user.id]);
    }
    
    res.json({ success: true, message: 'Profile updated successfully' });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================
// PRICING ROUTES
// ============================================

app.get('/api/v1/pricing', async (req, res) => {
  try {
    const pricing = await pool.query(`
      SELECT 
        mc.id as category_id, 
        mc.name as category_name, 
        mc.slug,
        COALESCE(
          (SELECT fee_amount FROM category_pricing 
           WHERE main_category_id = mc.id AND pricing_type = 'listing_fee' AND is_active = true 
           ORDER BY id DESC LIMIT 1), 0) as listing_fee,
        COALESCE(
          (SELECT fee_amount FROM category_pricing 
           WHERE main_category_id = mc.id AND pricing_type = 'lead_fee' AND is_active = true 
           ORDER BY id DESC LIMIT 1), 0) as lead_fee,
        COALESCE(
          (SELECT duration_days FROM category_pricing 
           WHERE main_category_id = mc.id AND pricing_type = 'listing_fee' AND is_active = true 
           ORDER BY id DESC LIMIT 1), 14) as duration_days
      FROM main_categories mc
      WHERE mc.is_active = true
      ORDER BY mc.id
    `);
    res.json({ success: true, pricing: pricing.rows });
  } catch (error) {
    console.error('Pricing error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get boost pricing
app.get('/api/v1/admin/boost-pricing', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM premium_pricing WHERE is_active = true ORDER BY feature_type'
    );
    
    // Transform for frontend
    const boostPricing = result.rows.map(row => ({
      id: row.id,
      feature_type: row.feature_type === 'urgent_badge' ? 'urgent' : row.feature_type,
      fee_amount: parseFloat(row.fee_amount),
      duration_days: row.duration_days,
      is_active: row.is_active
    }));
    
    res.json({ success: true, boostPricing });
  } catch (error) {
    console.error('Error fetching boost pricing:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update boost pricing
app.put('/api/v1/admin/boost-pricing/:featureType', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const { featureType } = req.params;
    const { fee_amount, duration_days } = req.body;
    
    // Map frontend feature_type to database values
    let dbFeatureType = featureType;
    if (featureType === 'urgent') dbFeatureType = 'urgent_badge';
    
    const result = await pool.query(
      `UPDATE premium_pricing 
       SET fee_amount = $1, duration_days = $2, updated_at = NOW()
       WHERE feature_type = $3 AND is_active = true
       RETURNING *`,
      [fee_amount, duration_days, dbFeatureType]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Boost type not found' });
    }
    
    res.json({ success: true, boostPricing: result.rows[0] });
  } catch (error) {
    console.error('Error updating boost pricing:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================
// ADMIN ROUTES
// ============================================

app.get('/api/v1/admin/pending-listings', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const result = await pool.query(`SELECT id, title, price, created_at, user_id, status FROM listings WHERE status = 'pending_payment' ORDER BY created_at DESC`);
    res.json({ success: true, listings: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/v1/admin/confirm-listing-payment', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const { listing_id } = req.body;
    
    const result = await pool.query(
      `UPDATE listings SET status = 'active', payment_status = 'completed' WHERE id = $1 RETURNING *`,
      [listing_id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    res.json({ success: true, message: 'Payment confirmed! Listing is now live.', listing: result.rows[0] });
  } catch (error) {
    console.error('Confirm payment error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/v1/admin/payments', protect, restrictTo('super_admin', 'financial_admin'), async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        p.id,
        p.user_id,
        p.listing_id,
        p.lead_id,
        p.payment_type,
        p.amount::float as amount,
        p.phone_number,
        p.tx_ref,
        p.transaction_id,
        p.status,
        p.paid_at,
        p.created_at,
        u.full_name as user_name,
        u.email as user_email,
        l.title as listing_title
      FROM payments p
      LEFT JOIN users u ON p.user_id = u.id
      LEFT JOIN listings l ON p.listing_id = l.id
      ORDER BY p.created_at DESC
    `);
    
    res.json({
      success: true,
      payments: result.rows,
      count: result.rows.length
    });
    
  } catch (error) {
    console.error('Admin payments error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/v1/admin/payments/stats', protect, restrictTo('super_admin', 'financial_admin'), async (req, res) => {
  try {
    const stats = await pool.query(`
      SELECT 
        COUNT(*) as total_payments,
        SUM(CASE WHEN status = 'successful' THEN 1 ELSE 0 END) as successful_count,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending_count,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed_count,
        COALESCE(SUM(CASE WHEN status = 'successful' THEN amount::float ELSE 0 END), 0) as total_revenue,
        COALESCE(SUM(CASE WHEN payment_type = 'listing_fee' AND status = 'successful' THEN amount::float ELSE 0 END), 0) as listing_fee_revenue,
        COALESCE(SUM(CASE WHEN payment_type = 'lead_fee' AND status = 'successful' THEN amount::float ELSE 0 END), 0) as lead_fee_revenue
      FROM payments
    `);
    
    const monthlyRevenue = await pool.query(`
      SELECT 
        DATE_TRUNC('month', created_at) as month,
        COALESCE(SUM(CASE WHEN status = 'successful' THEN amount::float ELSE 0 END), 0) as revenue,
        COUNT(*) as payment_count
      FROM payments
      WHERE status = 'successful'
      GROUP BY DATE_TRUNC('month', created_at)
      ORDER BY month DESC
      LIMIT 6
    `);
    
    const formattedMonthlyRevenue = monthlyRevenue.rows.map(row => ({
      ...row,
      month: row.month ? new Date(row.month).toISOString() : null
    }));
    
    res.json({
      success: true,
      stats: {
        total_payments: parseInt(stats.rows[0].total_payments),
        successful_count: parseInt(stats.rows[0].successful_count),
        pending_count: parseInt(stats.rows[0].pending_count),
        failed_count: parseInt(stats.rows[0].failed_count),
        total_revenue: parseFloat(stats.rows[0].total_revenue),
        listing_fee_revenue: parseFloat(stats.rows[0].listing_fee_revenue),
        lead_fee_revenue: parseFloat(stats.rows[0].lead_fee_revenue)
      },
      monthly_revenue: formattedMonthlyRevenue
    });
    
  } catch (error) {
    console.error('Payment stats error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.put('/api/v1/admin/payments/:id/confirm', protect, restrictTo('super_admin', 'financial_admin'), async (req, res) => {
  try {
    const paymentId = req.params.id;
    
    const paymentResult = await pool.query(
      'SELECT * FROM payments WHERE id = $1',
      [paymentId]
    );
    
    if (paymentResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Payment not found' });
    }
    
    const payment = paymentResult.rows[0];
    
    if (payment.status !== 'pending') {
      return res.status(400).json({ success: false, message: `Payment already ${payment.status}` });
    }
    
    await pool.query(`
      UPDATE payments 
      SET status = 'successful', 
          paid_at = NOW(),
          updated_at = NOW()
      WHERE id = $1
    `, [paymentId]);
    
    res.json({
      success: true,
      message: 'Payment confirmed successfully',
      payment: {
        id: payment.id,
        status: 'successful',
        paid_at: new Date().toISOString()
      }
    });
    
  } catch (error) {
    console.error('Confirm payment error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update your existing admin dashboard stats endpoint
app.get('/api/v1/admin/dashboard/stats', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const userCount = await pool.query('SELECT COUNT(*) FROM users');
    const buyerCount = await pool.query("SELECT COUNT(*) FROM users WHERE user_type = 'buyer'");
    const providerCount = await pool.query("SELECT COUNT(*) FROM users WHERE user_type = 'service_provider'");
    const listingCount = await pool.query('SELECT COUNT(*) FROM listings');
    const activeListings = await pool.query("SELECT COUNT(*) FROM listings WHERE status = 'active'");
    const pendingListings = await pool.query("SELECT COUNT(*) FROM listings WHERE status = 'pending_activation'");
    const leadCount = await pool.query('SELECT COUNT(*) FROM leads');

    const leadRevenue = await pool.query(
      "SELECT COALESCE(SUM(amount),0) FROM payments WHERE payment_type = 'lead_fee' AND status = 'successful'"
    );

    const listingRevenue = await pool.query(
      "SELECT COALESCE(SUM(amount),0) FROM payments WHERE payment_type = 'listing_fee' AND status = 'successful'"
    );

    const refunds = await pool.query(
      "SELECT COALESCE(SUM(amount),0) FROM payments WHERE status = 'refunded'"
    );

    // NEW: Boost revenue stats
  const boostRevenue = await pool.query(`
      SELECT 
        COALESCE(SUM(CASE WHEN payment_type = 'premium_featured' THEN amount ELSE 0 END), 0) as featured_revenue,
        COALESCE(SUM(CASE WHEN payment_type = 'premium_top_placement' THEN amount ELSE 0 END), 0) as top_placement_revenue,
        COALESCE(SUM(CASE WHEN payment_type = 'premium_urgent' THEN amount ELSE 0 END), 0) as urgent_revenue,
        COUNT(CASE WHEN payment_type = 'premium_featured' THEN 1 END) as featured_count,
        COUNT(CASE WHEN payment_type = 'premium_top_placement' THEN 1 END) as top_placement_count,
        COUNT(CASE WHEN payment_type = 'premium_urgent' THEN 1 END) as urgent_count
      FROM payments 
      WHERE status = 'successful'
    `);

    // NEW: Active boosts count
    const activeBoosts = await pool.query(`
      SELECT COUNT(*) FROM listings 
      WHERE status = 'active' 
        AND (is_featured = true OR is_top_placement = true OR has_urgent_badge = true)
    `);

    const totalBoostRevenue = parseFloat(boostRevenue.rows[0].featured_revenue) + 
                              parseFloat(boostRevenue.rows[0].top_placement_revenue) + 
                              parseFloat(boostRevenue.rows[0].urgent_revenue);

    res.json({
      success: true,
      stats: {
        total_users: parseInt(userCount.rows[0].count),
        total_buyers: parseInt(buyerCount.rows[0].count),
        total_providers: parseInt(providerCount.rows[0].count),
        total_listings: parseInt(listingCount.rows[0].count),
        active_listings: parseInt(activeListings.rows[0].count),
        pending_listings: parseInt(pendingListings.rows[0].count),
        total_leads: parseInt(leadCount.rows[0].count),
        lead_revenue: parseFloat(leadRevenue.rows[0].coalesce),
        listing_revenue: parseFloat(listingRevenue.rows[0].coalesce),
        total_refunds: parseFloat(refunds.rows[0].coalesce),
        // NEW: Boost stats
        boost_revenue: totalBoostRevenue,
        total_featured_boosts: parseInt(boostRevenue.rows[0].featured_count),
        total_top_placement_boosts: parseInt(boostRevenue.rows[0].top_placement_count),
        total_urgent_boosts: parseInt(boostRevenue.rows[0].urgent_count),
        active_boosts: parseInt(activeBoosts.rows[0].count)
      }
    });

  } catch (error) {
    console.error('Stats error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/v1/admin/users', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        u.id,
        u.email,
        u.phone,
        u.full_name,
        u.user_type,
        u.is_verified,
        u.is_active,
        u.created_at,
        COUNT(l.id) as total_listings
      FROM users u
      LEFT JOIN listings l ON l.user_id = u.id
      GROUP BY u.id
      ORDER BY u.created_at DESC
    `);

    res.json({ success: true, users: result.rows });

  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/v1/admin/listings', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT l.*, u.full_name, u.email, mc.name as category_name
      FROM listings l
      JOIN users u ON l.user_id = u.id
      JOIN main_categories mc ON l.main_category_id = mc.id
      ORDER BY l.created_at DESC
    `);

    res.json({ success: true, listings: result.rows });

  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.put('/api/v1/admin/listings/:id/moderate', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const { status, admin_notes } = req.body;

    const result = await pool.query(`
      UPDATE listings
      SET status = $1,
          admin_notes = $2,
          updated_at = NOW()
      WHERE id = $3
      RETURNING *
    `, [status, admin_notes, req.params.id]);

    res.json({
      success: true,
      message: 'Listing updated',
      listing: result.rows[0]
    });

  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.put('/api/v1/admin/pricing/:categoryId', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const { listing_fee, lead_fee, duration_days } = req.body;

    if (listing_fee !== undefined) {
      await pool.query(`
        INSERT INTO category_pricing (main_category_id, pricing_type, fee_amount, duration_days, updated_by)
        VALUES ($1,'listing_fee',$2,$3,$4)
        ON CONFLICT DO NOTHING
      `, [req.params.categoryId, listing_fee, duration_days, req.user.id]);
    }

    if (lead_fee !== undefined) {
      await pool.query(`
        INSERT INTO category_pricing (main_category_id, pricing_type, fee_amount, updated_by)
        VALUES ($1,'lead_fee',$2,$3)
        ON CONFLICT DO NOTHING
      `, [req.params.categoryId, lead_fee, req.user.id]);
    }

    res.json({ success: true, message: 'Pricing updated' });

  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.put('/api/v1/admin/users/:id/verify', protect, restrictTo('super_admin'), async (req, res) => {
  await pool.query(
    'UPDATE users SET is_verified = true WHERE id = $1',
    [req.params.id]
  );

  res.json({ success: true, message: 'User verified' });
});

app.put('/api/v1/admin/users/:id/suspend', protect, restrictTo('super_admin'), async (req, res) => {
  await pool.query(
    'UPDATE users SET is_active = false WHERE id = $1',
    [req.params.id]
  );

  res.json({ success: true, message: 'User suspended' });
});

app.put('/api/v1/admin/users/:id/activate', protect, restrictTo('super_admin'), async (req, res) => {
  await pool.query(
    'UPDATE users SET is_active = true WHERE id = $1',
    [req.params.id]
  );

  res.json({ success: true, message: 'User activated' });
});

app.post('/api/v1/admin/create-admin', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const { email, phone, password, full_name, admin_role } = req.body;

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await pool.query(`
      INSERT INTO users (
        email, phone, password_hash, full_name, user_type, is_verified, is_active
      )
      VALUES ($1,$2,$3,$4,'commission_agent',true,true)
      RETURNING id
    `, [email, phone, hashedPassword, full_name]);

    await pool.query(`
      INSERT INTO user_roles (user_id, role, assigned_by)
      VALUES ($1,$2,$3)
    `, [user.rows[0].id, admin_role, req.user.id]);

    res.json({ success: true, message: 'Admin created' });

  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/api/v1/admin/payments-debug', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, amount, amount::text as amount_text, payment_type, status
      FROM payments 
      WHERE status = 'successful'
      LIMIT 10
    `);
    res.json({
      success: true,
      payments: result.rows
    });
  } catch (error) {
    res.json({ error: error.message });
  }
});
// Cancel a boost
app.post('/api/v1/admin/boosts/:id/cancel', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const boostId = req.params.id;
    
    // Get the boost details first
    const boostResult = await pool.query(
      `SELECT listing_id, is_featured, is_top_placement, has_urgent_badge 
       FROM listings WHERE id = $1`,
      [boostId]
    );
    
    if (boostResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    // Remove all boosts from the listing
    await pool.query(
      `UPDATE listings 
       SET is_featured = false, 
           featured_expires_at = NULL,
           is_top_placement = false,
           top_placement_expires_at = NULL,
           has_urgent_badge = false,
           urgent_badge_expires_at = NULL
       WHERE id = $1`,
      [boostId]
    );
    
    res.json({ success: true, message: 'Boost cancelled successfully' });
  } catch (error) {
    console.error('Error cancelling boost:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Extend a boost
app.post('/api/v1/admin/boosts/:id/extend', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const boostId = req.params.id;
    const { days } = req.body;
    
    // Get current boost info
    const boostResult = await pool.query(
      `SELECT is_featured, featured_expires_at, 
              is_top_placement, top_placement_expires_at,
              has_urgent_badge, urgent_badge_expires_at
       FROM listings WHERE id = $1`,
      [boostId]
    );
    
    if (boostResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    const listing = boostResult.rows[0];
    const updates = [];
    const values = [];
    let paramIndex = 1;
    
    if (listing.is_featured && listing.featured_expires_at) {
      const newExpiry = new Date(listing.featured_expires_at);
      newExpiry.setDate(newExpiry.getDate() + days);
      updates.push(`featured_expires_at = $${paramIndex}`);
      values.push(newExpiry);
      paramIndex++;
    }
    
    if (listing.is_top_placement && listing.top_placement_expires_at) {
      const newExpiry = new Date(listing.top_placement_expires_at);
      newExpiry.setDate(newExpiry.getDate() + days);
      updates.push(`top_placement_expires_at = $${paramIndex}`);
      values.push(newExpiry);
      paramIndex++;
    }
    
    if (listing.has_urgent_badge && listing.urgent_badge_expires_at) {
      const newExpiry = new Date(listing.urgent_badge_expires_at);
      newExpiry.setDate(newExpiry.getDate() + days);
      updates.push(`urgent_badge_expires_at = $${paramIndex}`);
      values.push(newExpiry);
      paramIndex++;
    }
    
    values.push(boostId);
    
    await pool.query(
      `UPDATE listings SET ${updates.join(', ')} WHERE id = $${paramIndex}`,
      values
    );
    
    res.json({ success: true, message: `Boost extended by ${days} days` });
  } catch (error) {
    console.error('Error extending boost:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get boost pricing
app.get('/api/v1/admin/boost-pricing', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT * FROM premium_pricing WHERE is_active = true ORDER BY 
        CASE feature_type
          WHEN 'featured' THEN 1
          WHEN 'top_placement' THEN 2
          WHEN 'urgent_badge' THEN 3
        END
    `);
    
    // Map urgent_badge to urgent for frontend
    const boostPricing = result.rows.map(row => ({
      id: row.id,
      feature_type: row.feature_type === 'urgent_badge' ? 'urgent' : row.feature_type,
      fee_amount: parseFloat(row.fee_amount),
      duration_days: row.duration_days,
      is_active: row.is_active
    }));
    
    res.json({ success: true, boostPricing });
  } catch (error) {
    console.error('Error fetching boost pricing:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update boost pricing
app.put('/api/v1/admin/boost-pricing/:featureType', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const { featureType } = req.params;
    const { fee_amount, duration_days } = req.body;
    
    console.log('Updating boost pricing:', { featureType, fee_amount, duration_days });
    
    const result = await pool.query(
      `UPDATE premium_pricing 
       SET fee_amount = $1, duration_days = $2, updated_at = NOW()
       WHERE feature_type = $3 AND is_active = true
       RETURNING *`,
      [fee_amount, duration_days, featureType]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Boost type not found' });
    }
    
    res.json({ success: true, boostPricing: result.rows[0] });
  } catch (error) {
    console.error('Error updating boost pricing:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Get boost analytics reports
app.get('/api/v1/admin/reports/boosts', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const { period = 'month' } = req.query;
    let interval;
    
    switch(period) {
      case 'day': interval = 'DAY'; break;
      case 'week': interval = 'WEEK'; break;
      case 'month': interval = 'MONTH'; break;
      case 'year': interval = 'YEAR'; break;
      default: interval = 'MONTH';
    }
    
    const query = `
      SELECT 
        DATE_TRUNC($1, p.created_at) as period,
        COUNT(CASE WHEN p.payment_type = 'premium_featured' THEN 1 END) as featured_count,
        COALESCE(SUM(CASE WHEN p.payment_type = 'premium_featured' THEN p.amount ELSE 0 END), 0) as featured_revenue,
        COUNT(CASE WHEN p.payment_type = 'premium_top_placement' THEN 1 END) as top_placement_count,
        COALESCE(SUM(CASE WHEN p.payment_type = 'premium_top_placement' THEN p.amount ELSE 0 END), 0) as top_placement_revenue,
        COUNT(CASE WHEN p.payment_type = 'premium_urgent' THEN 1 END) as urgent_count,
        COALESCE(SUM(CASE WHEN p.payment_type = 'premium_urgent' THEN p.amount ELSE 0 END), 0) as urgent_revenue,
        COUNT(*) as total_boost_count,
        COALESCE(SUM(p.amount), 0) as total_boost_revenue
      FROM payments p
      WHERE p.payment_type IN ('premium_featured', 'premium_top_placement', 'premium_urgent')
        AND p.status = 'successful'
      GROUP BY DATE_TRUNC($1, p.created_at)
      ORDER BY period DESC
    `;
    
    const result = await pool.query(query, [interval]);
    res.json({ success: true, reports: result.rows });
  } catch (error) {
    console.error('Error fetching boost reports:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update revenue reports to include boost revenue
app.get('/api/v1/admin/reports/revenue', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const { period = 'month' } = req.query;
    let interval;
    
    switch(period) {
      case 'day': interval = 'DAY'; break;
      case 'week': interval = 'WEEK'; break;
      case 'month': interval = 'MONTH'; break;
      case 'year': interval = 'YEAR'; break;
      default: interval = 'MONTH';
    }
    
    const query = `
      SELECT 
        DATE_TRUNC($1, created_at) as period,
        COUNT(*) as transaction_count,
        COALESCE(SUM(CASE WHEN payment_type = 'lead_fee' THEN amount ELSE 0 END), 0) as lead_revenue,
        COALESCE(SUM(CASE WHEN payment_type = 'listing_fee' THEN amount ELSE 0 END), 0) as listing_revenue,
        COALESCE(SUM(CASE WHEN payment_type IN ('premium_featured', 'premium_top_placement', 'premium_urgent') THEN amount ELSE 0 END), 0) as boost_revenue,
        COALESCE(SUM(amount), 0) as total_revenue
      FROM payments
      WHERE status = 'successful'
      GROUP BY DATE_TRUNC($1, created_at)
      ORDER BY period DESC
    `;
    
    const result = await pool.query(query, [interval]);
    res.json({ success: true, reports: result.rows });
  } catch (error) {
    console.error('Error fetching revenue reports:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Add to server.js for testing
app.get('/api/v1/test-intouch', async (req, res) => {
  try {
    const intouchService = require('./services/intouchService');
    intouchService.initialize();
    
    const balance = await intouchService.getBalance();
    
    res.json({
      success: true,
      message: 'Intouch service is working',
      balance: balance
    });
  } catch (error) {
    res.json({
      success: false,
      error: error.message
    });
  }
});
// Add this temporary debug endpoint
app.get('/api/v1/debug/payment-status/:reference', protect, async (req, res) => {
  try {
    const { reference } = req.params;
    
    const payment = await pool.query(
      `SELECT * FROM payments WHERE tx_ref = $1`,
      [reference]
    );
    
    res.json({
      success: true,
      payment: payment.rows[0] || null,
      message: payment.rows.length === 0 ? 'Payment not found' : 'Payment found'
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});
// ============================================
// 404 HANDLER
// ============================================

app.use('*', (req, res) => {
  res.status(404).json({ success: false, message: `Cannot ${req.method} ${req.url}` });
});

// ============================================
// START SERVER
// ============================================

app.listen(PORT, () => {
  console.log(`\n🚀 Server running on http://localhost:${PORT}`);
  console.log(`✅ Database: ${dbConnected ? 'Connected' : 'Disconnected'}\n`);
});