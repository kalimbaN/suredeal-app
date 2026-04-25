# Replace users/me endpoint
sed -i '/app.get('\''\/api\/v1\/users\/me'\'', protect, async (req, res) => {/,/});/c\
app.get('\''/api/v1/users/me'\'', protect, async (req, res) => {\
  try {\
    const result = await pool.query(`\
      SELECT u.id, u.email, u.phone, u.full_name, u.user_type, u.is_verified,\
             u.created_at\
      FROM users u\
      WHERE u.id = $1\
    `, [req.user.id]);\
    \
    if (result.rows.length === 0) {\
      return res.status(404).json({ success: false, message: '\''User not found'\'' });\
    }\
    \
    res.json({ success: true, user: result.rows[0] });\
  } catch (error) {\
    res.status(500).json({ success: false, message: error.message });\
  }\
});' src/server.js
