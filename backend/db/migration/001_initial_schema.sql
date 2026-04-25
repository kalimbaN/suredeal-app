-- ============================================
-- USERS & AUTHENTICATION
-- ============================================

DROP TABLE IF EXISTS users CASCADE;

CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    phone VARCHAR(20) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    user_type VARCHAR(50) NOT NULL CHECK (user_type IN ('commission_agent', 'service_provider', 'individual_seller', 'buyer')),
    -- Location fields (denormalized for performance)
    province_id INT,
    district_id INT,
    sector_id INT,
    village_id INT,
    location_details TEXT,
    latitude DECIMAL(10, 8),
    longitude DECIMAL(11, 8),
    -- Status fields
    is_verified BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    is_suspended BOOLEAN DEFAULT FALSE,
    suspension_reason TEXT,
    suspended_at TIMESTAMP,
    suspended_by INT,
    -- Verification timestamps
    email_verified_at TIMESTAMP,
    phone_verified_at TIMESTAMP,
    id_verified_at TIMESTAMP,
    -- Activity tracking
    last_login_at TIMESTAMP,
    login_count INT DEFAULT 0,
    failed_login_attempts INT DEFAULT 0,
    locked_until TIMESTAMP,
    -- Referral system
    referral_code VARCHAR(50) UNIQUE,
    referred_by INT,
    -- Timestamps
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP,
    FOREIGN KEY (suspended_by) REFERENCES users(id),
    FOREIGN KEY (referred_by) REFERENCES users(id)
);

CREATE TABLE user_roles (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    role VARCHAR(50) NOT NULL CHECK (role IN ('super_admin', 'regional_admin', 'verification_officer', 'content_moderator', 'customer_support', 'financial_admin', 'user')),
    assigned_by INT,
    assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    expires_at TIMESTAMP,
    is_active BOOLEAN DEFAULT TRUE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE(user_id, role)
);

CREATE TABLE regional_admin_assignments (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    province_id INT NOT NULL,
    district_id INT,
    assigned_by INT NOT NULL,
    assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    is_active BOOLEAN DEFAULT TRUE,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (province_id) REFERENCES provinces(id),
    FOREIGN KEY (district_id) REFERENCES districts(id),
    FOREIGN KEY (assigned_by) REFERENCES users(id),
    UNIQUE(user_id, province_id, district_id)
);

CREATE TABLE user_profiles (
    id SERIAL PRIMARY KEY,
    user_id INT UNIQUE NOT NULL,
    bio TEXT,
    avatar_url VARCHAR(255),
    cover_image_url VARCHAR(255),
    professional_title VARCHAR(100),
    years_experience DECIMAL(3,1),
    hourly_rate DECIMAL(10,2),
    service_radius_km INT,
    services_offered TEXT[],
    business_name VARCHAR(255),
    business_registration_number VARCHAR(100),
    tax_id VARCHAR(100),
    -- Business profile (premium feature)
    has_business_profile BOOLEAN DEFAULT FALSE,
    business_profile_expires_at TIMESTAMP,
    business_profile_tier VARCHAR(20) DEFAULT 'basic' CHECK (business_profile_tier IN ('basic', 'premium', 'enterprise')),
    -- Location preferences
    province_id INT,
    district_id INT,
    sector_id INT,
    village_id INT,
    location_details TEXT,
    -- Trust metrics
    rating DECIMAL(2,1) DEFAULT 0,
    total_transactions INT DEFAULT 0,
    total_reviews INT DEFAULT 0,
    response_rate INT DEFAULT 0,
    response_time_hours INT DEFAULT 0,
    completion_rate INT DEFAULT 0,
    -- Verification
    id_card_url VARCHAR(255),
    verification_status VARCHAR(50) DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected', 'suspended')),
    verified_at TIMESTAMP,
    verified_by INT,
    verification_notes TEXT,
    -- Settings
    notification_enabled BOOLEAN DEFAULT TRUE,
    language VARCHAR(10) DEFAULT 'en',
    currency VARCHAR(3) DEFAULT 'RWF',
    timezone VARCHAR(50) DEFAULT 'Africa/Kigali',
    -- Timestamps
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (verified_by) REFERENCES users(id)
);

CREATE TABLE sessions (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    token VARCHAR(500) UNIQUE NOT NULL,
    refresh_token VARCHAR(500),
    device_info TEXT,
    ip_address INET,
    user_agent TEXT,
    expires_at TIMESTAMP NOT NULL,
    last_activity_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    is_revoked BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE password_resets (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    token VARCHAR(255) UNIQUE NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    used_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE email_verifications (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    token VARCHAR(255) UNIQUE NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    verified_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- ============================================
-- LOCATION HIERARCHY (Rwanda-specific)
-- ============================================

CREATE TABLE provinces (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) UNIQUE NOT NULL,
    name_fr VARCHAR(100),
    code VARCHAR(10) UNIQUE,
    capital VARCHAR(100),
    area_km2 DECIMAL(10,2),
    population INT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE districts (
    id SERIAL PRIMARY KEY,
    province_id INT NOT NULL,
    name VARCHAR(100) NOT NULL,
    name_fr VARCHAR(100),
    code VARCHAR(10) UNIQUE,
    capital VARCHAR(100),
    area_km2 DECIMAL(10,2),
    population INT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (province_id) REFERENCES provinces(id) ON DELETE CASCADE,
    UNIQUE(province_id, name)
);

CREATE TABLE sectors (
    id SERIAL PRIMARY KEY,
    district_id INT NOT NULL,
    name VARCHAR(100) NOT NULL,
    name_fr VARCHAR(100),
    code VARCHAR(10),
    area_km2 DECIMAL(10,2),
    population INT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (district_id) REFERENCES districts(id) ON DELETE CASCADE,
    UNIQUE(district_id, name)
);

CREATE TABLE villages (
    id SERIAL PRIMARY KEY,
    sector_id INT NOT NULL,
    name VARCHAR(100) NOT NULL,
    name_fr VARCHAR(100),
    code VARCHAR(10),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (sector_id) REFERENCES sectors(id) ON DELETE CASCADE,
    UNIQUE(sector_id, name)
);

-- ============================================
-- CATEGORIES & DYNAMIC PRICING
-- ============================================

CREATE TABLE main_categories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) UNIQUE NOT NULL,
    slug VARCHAR(100) UNIQUE NOT NULL,
    description TEXT,
    icon VARCHAR(50),
    cover_image VARCHAR(255),
    display_order INT DEFAULT 0,
    is_featured BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE subcategories (
    id SERIAL PRIMARY KEY,
    main_category_id INT NOT NULL,
    name VARCHAR(100) NOT NULL,
    slug VARCHAR(100) NOT NULL,
    description TEXT,
    icon VARCHAR(50),
    display_order INT DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (main_category_id) REFERENCES main_categories(id) ON DELETE CASCADE,
    UNIQUE(main_category_id, slug)
);

CREATE TABLE category_pricing (
    id SERIAL PRIMARY KEY,
    main_category_id INT NOT NULL,
    subcategory_id INT,
    pricing_type VARCHAR(50) NOT NULL CHECK (pricing_type IN ('listing_fee', 'lead_fee', 'premium_featured', 'premium_top_placement', 'premium_urgent', 'business_profile', 'advertisement')),
    fee_amount DECIMAL(10,2) NOT NULL,
    duration_days INT,
    is_optional BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    valid_from TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    valid_to TIMESTAMP,
    updated_by INT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (main_category_id) REFERENCES main_categories(id),
    FOREIGN KEY (subcategory_id) REFERENCES subcategories(id),
    FOREIGN KEY (updated_by) REFERENCES users(id)
);

CREATE TABLE pricing_history (
    id SERIAL PRIMARY KEY,
    category_pricing_id INT NOT NULL,
    old_fee_amount DECIMAL(10,2),
    new_fee_amount DECIMAL(10,2),
    changed_by INT NOT NULL,
    change_reason TEXT,
    changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (category_pricing_id) REFERENCES category_pricing(id),
    FOREIGN KEY (changed_by) REFERENCES users(id)
);

CREATE TABLE category_rules (
    id SERIAL PRIMARY KEY,
    main_category_id INT NOT NULL,
    subcategory_id INT,
    -- Listing rules
    requires_lead_fee BOOLEAN DEFAULT FALSE,
    lead_fee_amount DECIMAL(10,2),
    max_leads_per_listing INT,
    lead_protection_days INT DEFAULT 7,
    auto_refund_if_no_response BOOLEAN DEFAULT TRUE,
    response_timeout_hours INT DEFAULT 48,
    -- Fulfillment rules
    requires_fulfillment BOOLEAN DEFAULT TRUE,
    fulfillment_deadline_days INT,
    auto_close_on_fulfillment BOOLEAN DEFAULT TRUE,
    -- Duration rules
    default_duration_days INT NOT NULL,
    max_duration_days INT,
    allows_extensions BOOLEAN DEFAULT FALSE,
    extension_fee_percent DECIMAL(5,2),
    -- Premium features
    allows_featured BOOLEAN DEFAULT TRUE,
    allows_urgent BOOLEAN DEFAULT TRUE,
    allows_top_placement BOOLEAN DEFAULT TRUE,
    -- Commission
    commission_percentage DECIMAL(5,2) DEFAULT 0,
    commission_fixed DECIMAL(10,2) DEFAULT 0,
    -- Status
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (main_category_id) REFERENCES main_categories(id),
    FOREIGN KEY (subcategory_id) REFERENCES subcategories(id),
    UNIQUE(main_category_id, subcategory_id)
);

-- ============================================
-- LISTINGS & LEADS
-- ============================================

CREATE TABLE listings (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    main_category_id INT NOT NULL,
    subcategory_id INT,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    images TEXT[],
    videos TEXT[],
    documents TEXT[],
    custom_fields JSONB DEFAULT '{}',
    -- Location
    province_id INT NOT NULL,
    district_id INT NOT NULL,
    sector_id INT,
    village_id INT,
    location_details TEXT,
    latitude DECIMAL(10, 8),
    longitude DECIMAL(11, 8),
    service_radius_km INT,
    -- Pricing & duration
    duration_days INT NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    auto_close_at TIMESTAMP,
    max_leads INT,
    current_leads INT DEFAULT 0,
    price DECIMAL(10,2),
    negotiable BOOLEAN DEFAULT FALSE,
    budget_min DECIMAL(10,2),
    budget_max DECIMAL(10,2),
    -- Fees tracking
    listing_fee_paid BOOLEAN DEFAULT FALSE,
    listing_fee_amount DECIMAL(10,2),
    listing_fee_paid_at TIMESTAMP,
    listing_fee_transaction_id INT,
    -- Premium visibility
    visibility_level VARCHAR(50) DEFAULT 'basic' CHECK (visibility_level IN ('basic', 'featured', 'top_placement', 'urgent')),
    is_featured BOOLEAN DEFAULT FALSE,
    featured_expires_at TIMESTAMP,
    featured_fee_paid DECIMAL(10,2),
    is_top_placement BOOLEAN DEFAULT FALSE,
    top_placement_expires_at TIMESTAMP,
    top_placement_fee_paid DECIMAL(10,2),
    has_urgent_badge BOOLEAN DEFAULT FALSE,
    urgent_badge_expires_at TIMESTAMP,
    urgent_badge_fee_paid DECIMAL(10,2),
    total_premium_fees DECIMAL(10,2),
    -- Status tracking
    status VARCHAR(50) DEFAULT 'pending_payment' CHECK (status IN ('draft', 'pending_payment', 'active', 'pending_closure', 'fulfilled', 'expired', 'cancelled', 'suspended')),
    fulfillment_status VARCHAR(50) DEFAULT 'pending' CHECK (fulfillment_status IN ('pending', 'in_progress', 'completed', 'failed', 'not_applicable')),
    fulfilled_at TIMESTAMP,
    fulfillment_confirmed_by INT,
    success_outcome VARCHAR(100),
    success_value DECIMAL(10,2),
    -- Analytics
    view_count INT DEFAULT 0,
    share_count INT DEFAULT 0,
    save_count INT DEFAULT 0,
    lead_count INT DEFAULT 0,
    paid_lead_count INT DEFAULT 0,
    -- Flagging
    flagged_count INT DEFAULT 0,
    is_flagged BOOLEAN DEFAULT FALSE,
    flag_reason TEXT,
    admin_notes TEXT,
    -- Timestamps
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (main_category_id) REFERENCES main_categories(id),
    FOREIGN KEY (subcategory_id) REFERENCES subcategories(id),
    FOREIGN KEY (province_id) REFERENCES provinces(id),
    FOREIGN KEY (district_id) REFERENCES districts(id),
    FOREIGN KEY (sector_id) REFERENCES sectors(id),
    FOREIGN KEY (village_id) REFERENCES villages(id),
    FOREIGN KEY (fulfillment_confirmed_by) REFERENCES users(id),
    FOREIGN KEY (listing_fee_transaction_id) REFERENCES transactions(id)
);

CREATE TABLE leads (
    id SERIAL PRIMARY KEY,
    listing_id INT NOT NULL,
    buyer_id INT NOT NULL,
    provider_id INT NOT NULL,
    -- Fee tracking
    lead_fee_paid BOOLEAN DEFAULT FALSE,
    lead_fee_amount DECIMAL(10,2),
    lead_fee_paid_at TIMESTAMP,
    lead_fee_transaction_id INT,
    -- Contact info
    provider_contact TEXT,
    provider_contact_unlocked BOOLEAN DEFAULT FALSE,
    contact_unlocked_at TIMESTAMP,
    -- Lead protection
    is_validated BOOLEAN DEFAULT FALSE,
    validated_at TIMESTAMP,
    response_received BOOLEAN DEFAULT FALSE,
    response_received_at TIMESTAMP,
    response_time_hours INT,
    -- Status
    status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending', 'contact_unlocked', 'responded', 'completed', 'refund_requested', 'refunded', 'expired')),
    -- Refund tracking
    is_refunded BOOLEAN DEFAULT FALSE,
    refund_reason TEXT,
    refunded_at TIMESTAMP,
    refunded_by INT,
    refund_transaction_id INT,
    -- Dispute tracking
    is_disputed BOOLEAN DEFAULT FALSE,
    dispute_id INT,
    -- Messaging
    messages_exchanged INT DEFAULT 0,
    last_message_at TIMESTAMP,
    -- Timestamps
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (listing_id) REFERENCES listings(id),
    FOREIGN KEY (buyer_id) REFERENCES users(id),
    FOREIGN KEY (provider_id) REFERENCES users(id),
    FOREIGN KEY (refunded_by) REFERENCES users(id),
    FOREIGN KEY (lead_fee_transaction_id) REFERENCES transactions(id),
    FOREIGN KEY (refund_transaction_id) REFERENCES transactions(id)
);

CREATE TABLE listing_responses (
    id SERIAL PRIMARY KEY,
    listing_id INT NOT NULL,
    responder_id INT NOT NULL,
    message TEXT,
    proposed_price DECIMAL(10,2),
    proposed_date DATE,
    custom_data JSONB,
    attachments TEXT[],
    status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'withdrawn', 'completed', 'cancelled')),
    contact_unlocked BOOLEAN DEFAULT FALSE,
    contact_unlocked_at TIMESTAMP,
    messages_exchanged INT DEFAULT 0,
    responded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    accepted_at TIMESTAMP,
    completed_at TIMESTAMP,
    cancelled_at TIMESTAMP,
    rating_given BOOLEAN DEFAULT FALSE,
    rating_value INT,
    rating_review TEXT,
    FOREIGN KEY (listing_id) REFERENCES listings(id) ON DELETE CASCADE,
    FOREIGN KEY (responder_id) REFERENCES users(id)
);

CREATE TABLE fulfillments (
    id SERIAL PRIMARY KEY,
    listing_id INT NOT NULL,
    lead_id INT,
    response_id INT,
    fulfillment_type VARCHAR(50) NOT NULL CHECK (fulfillment_type IN ('item_sold', 'job_filled', 'booking_made', 'service_completed', 'tender_awarded', 'position_filled', 'project_completed')),
    evidence TEXT,
    evidence_images TEXT[],
    evidence_documents TEXT[],
    final_amount DECIMAL(10,2),
    -- Commission tracking
    platform_commission DECIMAL(10,2),
    commission_rate DECIMAL(5,2),
    payout_amount DECIMAL(10,2),
    payout_status VARCHAR(50) DEFAULT 'pending' CHECK (payout_status IN ('pending', 'processing', 'completed', 'failed')),
    -- Verification
    status VARCHAR(50) DEFAULT 'pending_verification' CHECK (status IN ('pending_verification', 'verified', 'disputed', 'cancelled')),
    verified_by INT,
    verified_at TIMESTAMP,
    verification_notes TEXT,
    -- Dispute
    is_disputed BOOLEAN DEFAULT FALSE,
    dispute_reason TEXT,
    resolved_at TIMESTAMP,
    -- Timestamps
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (listing_id) REFERENCES listings(id),
    FOREIGN KEY (lead_id) REFERENCES leads(id),
    FOREIGN KEY (response_id) REFERENCES listing_responses(id),
    FOREIGN KEY (verified_by) REFERENCES users(id)
);

-- ============================================
-- PREMIUM BOOSTS & VISIBILITY
-- ============================================

CREATE TABLE listing_boosts (
    id SERIAL PRIMARY KEY,
    listing_id INT NOT NULL,
    boost_type VARCHAR(50) NOT NULL CHECK (boost_type IN ('featured', 'top_placement', 'urgent_badge')),
    duration_days INT NOT NULL,
    fee_amount DECIMAL(10,2) NOT NULL,
    starts_at TIMESTAMP NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    transaction_id INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (listing_id) REFERENCES listings(id),
    FOREIGN KEY (transaction_id) REFERENCES transactions(id)
);

CREATE TABLE business_profiles (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    business_name VARCHAR(255) NOT NULL,
    registration_number VARCHAR(100),
    tax_id VARCHAR(100),
    website VARCHAR(255),
    logo_url VARCHAR(255),
    cover_image_url VARCHAR(255),
    description TEXT,
    categories INT[],
    services TEXT[],
    operating_hours JSONB,
    contact_email VARCHAR(255),
    contact_phone VARCHAR(20),
    social_links JSONB,
    -- Premium features
    tier VARCHAR(20) DEFAULT 'basic' CHECK (tier IN ('basic', 'premium', 'enterprise')),
    expires_at TIMESTAMP NOT NULL,
    auto_renew BOOLEAN DEFAULT FALSE,
    is_verified BOOLEAN DEFAULT FALSE,
    verified_at TIMESTAMP,
    verified_by INT,
    -- Analytics
    profile_views INT DEFAULT 0,
    contact_clicks INT DEFAULT 0,
    -- Status
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (verified_by) REFERENCES users(id)
);

CREATE TABLE advertisements (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    image_url VARCHAR(255),
    target_url VARCHAR(500),
    placement VARCHAR(50) CHECK (placement IN ('homepage', 'category_page', 'search_results', 'sidebar')),
    duration_days INT NOT NULL,
    fee_amount DECIMAL(10,2) NOT NULL,
    starts_at TIMESTAMP NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    impressions_target INT,
    clicks_target INT,
    current_impressions INT DEFAULT 0,
    current_clicks INT DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    transaction_id INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
);

-- ============================================
-- PAYMENTS & FINANCIALS
-- ============================================

CREATE TABLE transactions (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    listing_id INT,
    lead_id INT,
    fulfillment_id INT,
    boost_id INT,
    business_profile_id INT,
    ad_id INT,
    transaction_type VARCHAR(50) NOT NULL CHECK (transaction_type IN ('listing_fee', 'lead_fee', 'premium_featured', 'premium_top_placement', 'premium_urgent', 'business_profile', 'advertisement', 'commission', 'payout', 'refund', 'credit_purchase')),
    amount DECIMAL(10,2) NOT NULL,
    fee_amount DECIMAL(10,2) DEFAULT 0,
    tax_amount DECIMAL(10,2) DEFAULT 0,
    net_amount DECIMAL(10,2),
    payment_method VARCHAR(50) CHECK (payment_method IN ('credit_card', 'mobile_money', 'bank_transfer', 'cash', 'wallet', 'credit')),
    payment_provider VARCHAR(50),
    payment_reference VARCHAR(255),
    provider_transaction_id VARCHAR(255),
    -- Escrow for lead protection
    is_escrow BOOLEAN DEFAULT FALSE,
    escrow_released_at TIMESTAMP,
    -- Status
    status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'refunded', 'cancelled', 'disputed')),
    -- Metadata
    metadata JSONB,
    error_message TEXT,
    retry_count INT DEFAULT 0,
    -- Timestamps
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    processed_at TIMESTAMP,
    completed_at TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (listing_id) REFERENCES listings(id),
    FOREIGN KEY (lead_id) REFERENCES leads(id),
    FOREIGN KEY (fulfillment_id) REFERENCES fulfillments(id),
    FOREIGN KEY (boost_id) REFERENCES listing_boosts(id),
    FOREIGN KEY (business_profile_id) REFERENCES business_profiles(id),
    FOREIGN KEY (ad_id) REFERENCES advertisements(id)
);

CREATE TABLE wallets (
    id SERIAL PRIMARY KEY,
    user_id INT UNIQUE NOT NULL,
    balance DECIMAL(10,2) DEFAULT 0,
    pending_balance DECIMAL(10,2) DEFAULT 0,
    credit_balance DECIMAL(10,2) DEFAULT 0,
    total_earned DECIMAL(10,2) DEFAULT 0,
    total_spent DECIMAL(10,2) DEFAULT 0,
    total_withdrawn DECIMAL(10,2) DEFAULT 0,
    currency VARCHAR(3) DEFAULT 'RWF',
    is_active BOOLEAN DEFAULT TRUE,
    last_transaction_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE wallet_transactions (
    id SERIAL PRIMARY KEY,
    wallet_id INT NOT NULL,
    transaction_id INT,
    type VARCHAR(50) NOT NULL CHECK (type IN ('credit', 'debit', 'hold', 'release', 'credit_refund')),
    amount DECIMAL(10,2) NOT NULL,
    balance_before DECIMAL(10,2),
    balance_after DECIMAL(10,2),
    description TEXT,
    reference VARCHAR(255),
    status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'failed', 'cancelled')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP,
    FOREIGN KEY (wallet_id) REFERENCES wallets(id),
    FOREIGN KEY (transaction_id) REFERENCES transactions(id)
);

CREATE TABLE withdrawals (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    wallet_id INT NOT NULL,
    amount DECIMAL(10,2) NOT NULL,
    fee_amount DECIMAL(10,2) DEFAULT 0,
    net_amount DECIMAL(10,2),
    payment_method VARCHAR(50) NOT NULL CHECK (payment_method IN ('bank_transfer', 'mobile_money', 'paypal')),
    account_details JSONB NOT NULL,
    status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'cancelled')),
    processed_by INT,
    processed_at TIMESTAMP,
    rejection_reason TEXT,
    reference VARCHAR(255),
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (wallet_id) REFERENCES wallets(id),
    FOREIGN KEY (processed_by) REFERENCES users(id)
);

CREATE TABLE refund_credits (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    original_transaction_id INT,
    lead_id INT,
    credit_amount DECIMAL(10,2) NOT NULL,
    remaining_amount DECIMAL(10,2) NOT NULL,
    reason TEXT,
    expires_at TIMESTAMP,
    used_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (original_transaction_id) REFERENCES transactions(id),
    FOREIGN KEY (lead_id) REFERENCES leads(id)
);

-- ============================================
-- DISPUTES & LEAD PROTECTION
-- ============================================

CREATE TABLE disputes (
    id SERIAL PRIMARY KEY,
    lead_id INT NOT NULL,
    raised_by INT NOT NULL,
    dispute_type VARCHAR(50) CHECK (dispute_type IN ('no_response', 'invalid_contact', 'unresponsive_provider', 'wrong_info', 'fraud', 'other')),
    description TEXT,
    evidence TEXT[],
    status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending', 'investigating', 'resolved_provider', 'resolved_buyer', 'refunded', 'dismissed')),
    resolution_notes TEXT,
    refund_amount DECIMAL(10,2),
    resolved_by INT,
    resolved_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (lead_id) REFERENCES leads(id),
    FOREIGN KEY (raised_by) REFERENCES users(id),
    FOREIGN KEY (resolved_by) REFERENCES users(id)
);

-- ============================================
-- REVIEWS & RATINGS
-- ============================================

CREATE TABLE reviews (
    id SERIAL PRIMARY KEY,
    reviewer_id INT NOT NULL,
    reviewee_id INT NOT NULL,
    listing_id INT,
    lead_id INT,
    fulfillment_id INT,
    rating INT NOT NULL CHECK (rating >= 1 AND rating <= 5),
    title VARCHAR(255),
    comment TEXT,
    images TEXT[],
    response_text TEXT,
    responded_at TIMESTAMP,
    status VARCHAR(50) DEFAULT 'published' CHECK (status IN ('published', 'flagged', 'hidden', 'deleted')),
    helpful_count INT DEFAULT 0,
    not_helpful_count INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (reviewer_id) REFERENCES users(id),
    FOREIGN KEY (reviewee_id) REFERENCES users(id),
    FOREIGN KEY (listing_id) REFERENCES listings(id),
    FOREIGN KEY (lead_id) REFERENCES leads(id),
    FOREIGN KEY (fulfillment_id) REFERENCES fulfillments(id),
    UNIQUE(reviewer_id, reviewee_id, listing_id, lead_id)
);

-- ============================================
-- NOTIFICATIONS
-- ============================================

CREATE TABLE notifications (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    type VARCHAR(50) NOT NULL CHECK (type IN ('lead_unlocked', 'lead_response', 'lead_refund', 'listing_active', 'listing_expired', 'listing_fulfilled', 'payment_received', 'withdrawal_processed', 'dispute_resolved', 'review_received', 'system_alert', 'promotion')),
    title VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    data JSONB,
    action_url VARCHAR(500),
    image_url VARCHAR(255),
    is_read BOOLEAN DEFAULT FALSE,
    is_archived BOOLEAN DEFAULT FALSE,
    read_at TIMESTAMP,
    priority VARCHAR(20) DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
    channels JSONB DEFAULT '{"in_app": true, "email": false, "sms": false}',
    sent_via_email BOOLEAN DEFAULT FALSE,
    sent_via_sms BOOLEAN DEFAULT FALSE,
    sent_via_push BOOLEAN DEFAULT FALSE,
    email_sent_at TIMESTAMP,
    sms_sent_at TIMESTAMP,
    push_sent_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- ============================================
-- BOOKINGS (For event spaces)
-- ============================================

CREATE TABLE bookings (
    id SERIAL PRIMARY KEY,
    listing_id INT NOT NULL,
    user_id INT NOT NULL,
    start_date TIMESTAMP NOT NULL,
    end_date TIMESTAMP NOT NULL,
    total_amount DECIMAL(10,2),
    status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled', 'completed')),
    payment_status VARCHAR(50) DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'refunded')),
    special_requests TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (listing_id) REFERENCES listings(id),
    FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE availability (
    id SERIAL PRIMARY KEY,
    listing_id INT NOT NULL,
    date DATE NOT NULL,
    is_available BOOLEAN DEFAULT TRUE,
    time_slots JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (listing_id) REFERENCES listings(id),
    UNIQUE(listing_id, date)
);

-- ============================================
-- ADMIN & SYSTEM TABLES
-- ============================================

CREATE TABLE system_settings (
    id SERIAL PRIMARY KEY,
    setting_key VARCHAR(100) UNIQUE NOT NULL,
    setting_value TEXT,
    setting_type VARCHAR(50) DEFAULT 'string',
    description TEXT,
    is_public BOOLEAN DEFAULT FALSE,
    updated_by INT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (updated_by) REFERENCES users(id)
);

CREATE TABLE feature_flags (
    id SERIAL PRIMARY KEY,
    flag_key VARCHAR(100) UNIQUE NOT NULL,
    is_enabled BOOLEAN DEFAULT FALSE,
    description TEXT,
    updated_by INT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (updated_by) REFERENCES users(id)
);

CREATE TABLE admin_logs (
    id SERIAL PRIMARY KEY,
    admin_id INT NOT NULL,
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(50),
    entity_id INT,
    old_data JSONB,
    new_data JSONB,
    ip_address INET,
    user_agent TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (admin_id) REFERENCES users(id)
);

CREATE TABLE audit_logs (
    id SERIAL PRIMARY KEY,
    user_id INT,
    action VARCHAR(100) NOT NULL,
    table_name VARCHAR(100),
    record_id INT,
    old_values JSONB,
    new_values JSONB,
    ip_address INET,
    user_agent TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE reports (
    id SERIAL PRIMARY KEY,
    reporter_id INT NOT NULL,
    reported_user_id INT,
    reported_listing_id INT,
    reported_review_id INT,
    reason VARCHAR(100) NOT NULL,
    description TEXT,
    evidence TEXT[],
    status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending', 'investigating', 'resolved', 'dismissed')),
    resolved_by INT,
    resolved_at TIMESTAMP,
    resolution_notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (reporter_id) REFERENCES users(id),
    FOREIGN KEY (reported_user_id) REFERENCES users(id),
    FOREIGN KEY (reported_listing_id) REFERENCES listings(id),
    FOREIGN KEY (reported_review_id) REFERENCES reviews(id),
    FOREIGN KEY (resolved_by) REFERENCES users(id)
);

CREATE TABLE daily_analytics (
    id SERIAL PRIMARY KEY,
    date DATE UNIQUE NOT NULL,
    -- Users
    new_users INT DEFAULT 0,
    active_users INT DEFAULT 0,
    verified_users INT DEFAULT 0,
    -- Listings
    new_listings INT DEFAULT 0,
    active_listings INT DEFAULT 0,
    completed_listings INT DEFAULT 0,
    -- Leads
    total_leads INT DEFAULT 0,
    paid_leads INT DEFAULT 0,
    refunded_leads INT DEFAULT 0,
    successful_leads INT DEFAULT 0,
    -- Revenue breakdown
    listing_fee_revenue DECIMAL(15,2) DEFAULT 0,
    lead_fee_revenue DECIMAL(15,2) DEFAULT 0,
    premium_visibility_revenue DECIMAL(15,2) DEFAULT 0,
    business_profile_revenue DECIMAL(15,2) DEFAULT 0,
    ad_revenue DECIMAL(15,2) DEFAULT 0,
    commission_revenue DECIMAL(15,2) DEFAULT 0,
    total_revenue DECIMAL(15,2) DEFAULT 0,
    -- Expenses
    refunds_issued DECIMAL(15,2) DEFAULT 0,
    payout_amount DECIMAL(15,2) DEFAULT 0,
    net_revenue DECIMAL(15,2) DEFAULT 0,
    -- Ads
    ad_impressions INT DEFAULT 0,
    ad_clicks INT DEFAULT 0,
    -- Created
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================
-- INDEXES FOR PERFORMANCE
-- ============================================

-- Users indexes
CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_phone ON users(phone);
CREATE INDEX idx_users_user_type ON users(user_type);
CREATE INDEX idx_users_location ON users(province_id, district_id);
CREATE INDEX idx_users_referral ON users(referral_code);
CREATE INDEX idx_users_suspended ON users(is_suspended);

-- Listings indexes
CREATE INDEX idx_listings_user ON listings(user_id);
CREATE INDEX idx_listings_status ON listings(status);
CREATE INDEX idx_listings_category ON listings(main_category_id, subcategory_id);
CREATE INDEX idx_listings_location ON listings(province_id, district_id);
CREATE INDEX idx_listings_expires ON listings(expires_at) WHERE status = 'active';
CREATE INDEX idx_listings_visibility ON listings(visibility_level, is_featured);
CREATE INDEX idx_listings_search ON listings USING GIN(to_tsvector('english', title || ' ' || COALESCE(description, '')));
CREATE INDEX idx_listings_search_composite ON listings(main_category_id, status, expires_at) WHERE status = 'active';

-- Leads indexes
CREATE INDEX idx_leads_listing ON leads(listing_id);
CREATE INDEX idx_leads_buyer ON leads(buyer_id);
CREATE INDEX idx_leads_provider ON leads(provider_id);
CREATE INDEX idx_leads_status ON leads(status);
CREATE INDEX idx_leads_unlocked ON leads(contact_unlocked_at) WHERE contact_unlocked = true;
CREATE INDEX idx_leads_composite ON leads(listing_id, status, created_at DESC);

-- Transactions indexes
CREATE INDEX idx_transactions_user ON transactions(user_id);
CREATE INDEX idx_transactions_status ON transactions(status);
CREATE INDEX idx_transactions_type ON transactions(transaction_type);
CREATE INDEX idx_transactions_created ON transactions(created_at);
CREATE INDEX idx_transactions_composite ON transactions(user_id, transaction_type, created_at DESC);

-- Disputes indexes
CREATE INDEX idx_disputes_lead_id ON disputes(lead_id);
CREATE INDEX idx_disputes_status ON disputes(status);
CREATE INDEX idx_disputes_created ON disputes(created_at);

-- Bookings indexes
CREATE INDEX idx_bookings_listing ON bookings(listing_id, start_date, end_date);
CREATE INDEX idx_bookings_user ON bookings(user_id, status);
CREATE INDEX idx_availability_date ON availability(date, is_available);

-- Business profiles indexes
CREATE INDEX idx_business_profiles_user ON business_profiles(user_id);
CREATE INDEX idx_business_profiles_tier ON business_profiles(tier, expires_at);

-- Advertisements indexes
CREATE INDEX idx_advertisements_placement ON advertisements(placement, is_active, expires_at);
CREATE INDEX idx_advertisements_user ON advertisements(user_id);

-- Notifications indexes
CREATE INDEX idx_notifications_user ON notifications(user_id, is_read);
CREATE INDEX idx_notifications_created ON notifications(created_at DESC);

-- Analytics indexes
CREATE INDEX idx_analytics_date ON daily_analytics(date);

-- Audit indexes
CREATE INDEX idx_audit_user ON audit_logs(user_id);
CREATE INDEX idx_audit_entity ON audit_logs(table_name, record_id);
CREATE INDEX idx_audit_created ON audit_logs(created_at);

-- ============================================
-- TRIGGERS & FUNCTIONS
-- ============================================

-- Update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Apply to all tables with updated_at
CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_listings_updated_at BEFORE UPDATE ON listings FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON user_profiles FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_category_pricing_updated_at BEFORE UPDATE ON category_pricing FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_wallets_updated_at BEFORE UPDATE ON wallets FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Check lead limit before inserting
CREATE OR REPLACE FUNCTION check_lead_limit()
RETURNS TRIGGER AS $$
DECLARE
    listing_max_leads INT;
BEGIN
    SELECT max_leads INTO listing_max_leads 
    FROM listings WHERE id = NEW.listing_id;
    
    IF listing_max_leads IS NOT NULL THEN
        IF (SELECT current_leads FROM listings WHERE id = NEW.listing_id) >= listing_max_leads THEN
            RAISE EXCEPTION 'Lead limit reached for this listing';
        END IF;
    END IF;
    
    UPDATE listings 
    SET current_leads = current_leads + 1 
    WHERE id = NEW.listing_id;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER check_lead_limit_trigger
BEFORE INSERT ON leads
FOR EACH ROW
EXECUTE FUNCTION check_lead_limit();

-- Prevent duplicate leads
CREATE OR REPLACE FUNCTION prevent_duplicate_leads()
RETURNS TRIGGER AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM leads 
        WHERE listing_id = NEW.listing_id 
          AND buyer_id = NEW.buyer_id
          AND status NOT IN ('refunded', 'expired')
    ) THEN
        RAISE EXCEPTION 'User already purchased a lead for this listing';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER prevent_duplicate_leads_trigger
BEFORE INSERT ON leads
FOR EACH ROW
EXECUTE FUNCTION prevent_duplicate_leads();

-- Auto-update listing status
CREATE OR REPLACE FUNCTION check_and_update_listing_status()
RETURNS TRIGGER AS $$
BEGIN
    UPDATE listings 
    SET status = 'expired' 
    WHERE expires_at < NOW() 
      AND status NOT IN ('fulfilled', 'cancelled', 'expired');
    
    UPDATE listings 
    SET is_featured = FALSE, 
        visibility_level = 'basic'
    WHERE featured_expires_at < NOW() 
      AND is_featured = TRUE;
    
    UPDATE listings 
    SET is_top_placement = FALSE
    WHERE top_placement_expires_at < NOW() 
      AND is_top_placement = TRUE;
    
    UPDATE listings 
    SET has_urgent_badge = FALSE
    WHERE urgent_badge_expires_at < NOW() 
      AND has_urgent_badge = TRUE;
    
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Update provider rating automatically
CREATE OR REPLACE FUNCTION update_provider_rating()
RETURNS TRIGGER AS $$
BEGIN
    UPDATE user_profiles
    SET 
        rating = (
            SELECT COALESCE(AVG(rating), 0)::DECIMAL(2,1)
            FROM reviews
            WHERE reviewee_id = NEW.reviewee_id
              AND status = 'published'
        ),
        total_reviews = (
            SELECT COUNT(*)
            FROM reviews
            WHERE reviewee_id = NEW.reviewee_id
              AND status = 'published'
        )
    WHERE user_id = NEW.reviewee_id;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_provider_rating_trigger
AFTER INSERT OR UPDATE OF rating, status ON reviews
FOR EACH ROW
EXECUTE FUNCTION update_provider_rating();

-- Check wallet balance before transactions
CREATE OR REPLACE FUNCTION check_wallet_balance()
RETURNS TRIGGER AS $$
DECLARE
    current_balance DECIMAL(10,2);
BEGIN
    IF NEW.type IN ('debit', 'hold') THEN
        SELECT balance INTO current_balance 
        FROM wallets 
        WHERE id = NEW.wallet_id;
        
        IF current_balance < NEW.amount THEN
            RAISE EXCEPTION 'Insufficient wallet balance';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER check_wallet_balance_trigger
BEFORE INSERT ON wallet_transactions
FOR EACH ROW
EXECUTE FUNCTION check_wallet_balance();

-- ============================================
-- VIEWS FOR REPORTING
-- ============================================

-- Admin revenue summary view
CREATE OR REPLACE VIEW admin_revenue_summary AS
SELECT 
    DATE_TRUNC('month', created_at) as month,
    COUNT(DISTINCT user_id) as paying_users,
    SUM(CASE WHEN transaction_type = 'listing_fee' THEN amount ELSE 0 END) as listing_revenue,
    SUM(CASE WHEN transaction_type = 'lead_fee' THEN amount ELSE 0 END) as lead_revenue,
    SUM(CASE WHEN transaction_type LIKE 'premium_%' THEN amount ELSE 0 END) as premium_revenue,
    SUM(CASE WHEN transaction_type = 'business_profile' THEN amount ELSE 0 END) as business_revenue,
    SUM(CASE WHEN transaction_type = 'advertisement' THEN amount ELSE 0 END) as ad_revenue,
    SUM(amount) as total_revenue,
    SUM(CASE WHEN status = 'refunded' THEN amount ELSE 0 END) as total_refunds,
    SUM(amount) - SUM(CASE WHEN status = 'refunded' THEN amount ELSE 0 END) as net_revenue
FROM transactions
WHERE status = 'completed'
GROUP BY DATE_TRUNC('month', created_at)
ORDER BY month DESC;

-- Listing performance view
CREATE OR REPLACE VIEW listing_performance AS
SELECT 
    l.id,
    l.title,
    mc.name as category,
    u.full_name as provider,
    l.view_count,
    l.lead_count,
    l.paid_lead_count,
    COUNT(DISTINCT ld.id) as actual_leads,
    COUNT(DISTINCT CASE WHEN ld.lead_fee_paid THEN ld.id END) as paid_leads,
    COUNT(DISTINCT CASE WHEN ld.is_refunded THEN ld.id END) as refunded_leads,
    COUNT(DISTINCT f.id) as successful_fulfillments,
    CASE 
        WHEN l.view_count > 0 THEN (l.lead_count::FLOAT / l.view_count * 100)
        ELSE 0 
    END as conversion_rate
FROM listings l
JOIN main_categories mc ON l.main_category_id = mc.id
JOIN users u ON l.user_id = u.id
LEFT JOIN leads ld ON l.id = ld.listing_id
LEFT JOIN fulfillments f ON l.id = f.listing_id AND f.status = 'verified'
WHERE l.status = 'active'
GROUP BY l.id, mc.name, u.full_name;

-- ============================================
-- INITIAL DATA SEEDS
-- ============================================

-- Provinces
INSERT INTO provinces (name, name_fr, code) VALUES
('Kigali City', 'Ville de Kigali', 'KG'),
('Southern Province', 'Province du Sud', 'SO'),
('Western Province', 'Province de l''Ouest', 'OU'),
('Northern Province', 'Province du Nord', 'NO'),
('Eastern Province', 'Province de l''Est', 'ES')
ON CONFLICT (name) DO NOTHING;

-- Districts for Kigali
INSERT INTO districts (province_id, name, name_fr, code) VALUES
((SELECT id FROM provinces WHERE code = 'KG'), 'Gasabo', 'Gasabo', 'KG01'),
((SELECT id FROM provinces WHERE code = 'KG'), 'Kicukiro', 'Kicukiro', 'KG02'),
((SELECT id FROM provinces WHERE code = 'KG'), 'Nyarugenge', 'Nyarugenge', 'KG03')
ON CONFLICT (code) DO NOTHING;

-- Main Categories
INSERT INTO main_categories (name, slug, icon, display_order, is_featured) VALUES
('Services', 'services', '🔧', 1, true),
('Used Items', 'used-items', '📱', 2, true),
('Properties', 'properties', '🏠', 3, true),
('Tenders', 'tenders', '📢', 4, false),
('Jobs', 'jobs', '💼', 5, true),
('Event Spaces', 'event-spaces', '🎉', 6, false),
('Volunteers', 'volunteers', '🤝', 7, false),
('Artists & Creators', 'artists', '🎨', 8, false)
ON CONFLICT (name) DO NOTHING;

-- Category Pricing
INSERT INTO category_pricing (main_category_id, pricing_type, fee_amount, duration_days, is_optional) VALUES
-- Services
((SELECT id FROM main_categories WHERE slug = 'services'), 'listing_fee', 2000, 14, false),
((SELECT id FROM main_categories WHERE slug = 'services'), 'lead_fee', 500, NULL, false),
-- Used Items
((SELECT id FROM main_categories WHERE slug = 'used-items'), 'listing_fee', 10000, 30, false),
((SELECT id FROM main_categories WHERE slug = 'used-items'), 'lead_fee', 0, NULL, true),
-- Properties
((SELECT id FROM main_categories WHERE slug = 'properties'), 'listing_fee', 10000, 60, false),
((SELECT id FROM main_categories WHERE slug = 'properties'), 'lead_fee', 20000, NULL, false),
-- Tenders
((SELECT id FROM main_categories WHERE slug = 'tenders'), 'listing_fee', 5000, NULL, false),
((SELECT id FROM main_categories WHERE slug = 'tenders'), 'lead_fee', 5000, NULL, false),
-- Event Spaces
((SELECT id FROM main_categories WHERE slug = 'event-spaces'), 'listing_fee', 20000, 30, false),
((SELECT id FROM main_categories WHERE slug = 'event-spaces'), 'lead_fee', 0, NULL, true),
-- Artists
((SELECT id FROM main_categories WHERE slug = 'artists'), 'listing_fee', 3000, 30, false),
((SELECT id FROM main_categories WHERE slug = 'artists'), 'lead_fee', 1000, NULL, true),
-- Volunteers
((SELECT id FROM main_categories WHERE slug = 'volunteers'), 'listing_fee', 2000, 30, false),
((SELECT id FROM main_categories WHERE slug = 'volunteers'), 'lead_fee', 0, NULL, true)
ON CONFLICT DO NOTHING;

-- Premium visibility pricing
INSERT INTO category_pricing (main_category_id, pricing_type, fee_amount, duration_days, is_optional) VALUES
(NULL, 'premium_featured', 5000, 30, true),
(NULL, 'premium_top_placement', 3000, 30, true),
(NULL, 'premium_urgent', 2000, 7, true),
(NULL, 'business_profile', 900000, 90, true),
(NULL, 'advertisement', 500000, 30, true)
ON CONFLICT DO NOTHING;

-- Category Rules
INSERT INTO category_rules (main_category_id, requires_lead_fee, lead_fee_amount, max_leads_per_listing, lead_protection_days, response_timeout_hours, default_duration_days, allows_featured, allows_urgent, allows_top_placement, commission_percentage) VALUES
((SELECT id FROM main_categories WHERE slug = 'services'), true, 500, 10, 7, 48, 14, true, true, true, 10.00),
((SELECT id FROM main_categories WHERE slug = 'used-items'), false, 0, NULL, NULL, NULL, 30, true, true, true, 5.00),
((SELECT id FROM main_categories WHERE slug = 'properties'), true, 20000, 5, 30, 72, 60, true, true, true, 15.00),
((SELECT id FROM main_categories WHERE slug = 'tenders'), true, 5000, NULL, 14, 120, NULL, true, true, true, 12.00),
((SELECT id FROM main_categories WHERE slug = 'event-spaces'), false, 0, NULL, NULL, NULL, 30, true, true, true, 10.00),
((SELECT id FROM main_categories WHERE slug = 'artists'), false, 1000, NULL, NULL, NULL, 30, true, true, true, 8.00),
((SELECT id FROM main_categories WHERE slug = 'volunteers'), false, 0, NULL, NULL, NULL, 30, true, true, true, 0.00)
ON CONFLICT DO NOTHING;

-- System Settings
INSERT INTO system_settings (setting_key, setting_value, setting_type, description) VALUES
('platform_name', 'Connect250.rw', 'string', 'Platform display name'),
('default_currency', 'RWF', 'string', 'Default currency'),
('lead_protection_days', '7', 'integer', 'Days to request refund after lead unlock'),
('auto_refund_hours', '48', 'integer', 'Hours to auto-refund if no response'),
('min_withdrawal_amount', '5000', 'integer', 'Minimum withdrawal amount'),
('max_listing_images', '10', 'integer', 'Maximum images per listing'),
('support_email', 'support@connect250.rw', 'string', 'Customer support email'),
('support_phone', '+250788888888', 'string', 'Customer support phone')
ON CONFLICT (setting_key) DO NOTHING;

-- Feature Flags
INSERT INTO feature_flags (flag_key, is_enabled, description) VALUES
('lead_protection', true, 'Enable lead protection and refunds'),
('escrow_payments', true, 'Hold payments in escrow'),
('business_profiles', true, 'Enable premium business profiles'),
('advertisements', true, 'Enable advertisement placements'),
('referral_system', false, 'Enable referral program'),
('booking_system', true, 'Enable booking system for event spaces')
ON CONFLICT (flag_key) DO NOTHING;

-- Default Super Admin (CHANGE THIS PASSWORD HASH! Use bcrypt hash for 'Admin@123456')
INSERT INTO users (email, phone, password_hash, full_name, user_type, is_verified, is_active)
VALUES ('admin@connect250.rw', '+250788888888', '$2b$10$YourHashedPasswordHere', 'System Administrator', 'commission_agent', true, true)
ON CONFLICT (email) DO NOTHING;

-- Assign Super Admin role
INSERT INTO user_roles (user_id, role, assigned_by)
SELECT id, 'super_admin', id FROM users WHERE email = 'admin@connect250.rw'
ON CONFLICT DO NOTHING;

-- Create wallet for super admin
INSERT INTO wallets (user_id, balance)
SELECT id, 0 FROM users WHERE email = 'admin@connect250.rw'
ON CONFLICT DO NOTHING;

-- ============================================
-- VERIFICATION
-- ============================================

SELECT '✅ Database schema created successfully for Connect250.rw!' as status;
SELECT COUNT(*) as total_tables FROM information_schema.tables WHERE table_schema = 'public';
SELECT COUNT(*) as total_views FROM information_schema.views WHERE table_schema = 'public';
SELECT COUNT(*) as total_indexes FROM pg_indexes WHERE schemaname = 'public';
