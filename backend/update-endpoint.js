// Find and replace the confirm payment endpoint
const fs = require('fs');
let content = fs.readFileSync('src/server.js', 'utf8');

// Replace the confirm payment endpoint
const newEndpoint = `
// Confirm payment and activate listing
app.post('/api/v1/admin/confirm-listing-payment', protect, restrictTo('super_admin'), async (req, res) => {
  try {
    const { listing_id } = req.body;
    
    const result = await pool.query(
      \`UPDATE listings 
       SET status = 'active', 
           payment_status = 'completed'
       WHERE id = $1
       RETURNING *\`,
      [listing_id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Listing not found' });
    }
    
    res.json({ 
      success: true, 
      message: 'Payment confirmed! Listing is now live.',
      listing: result.rows[0]
    });
  } catch (error) {
    console.error('Confirm payment error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});
`;

// Find the old endpoint and replace it
const oldPattern = /app\.post\('\/api\/v1\/admin\/confirm-listing-payment'.*?\n\}\]\);?\n/gs;
content = content.replace(oldPattern, newEndpoint);

fs.writeFileSync('src/server.js', content);
console.log('✅ Updated confirm payment endpoint');
