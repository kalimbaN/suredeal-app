#!/bin/bash

# Create a backup
cp src/server.js src/server.js.backup

# Remove the bad admin payment endpoints (the one with triple quotes)
sed -i '/\/\/ Admin payment endpoints/,/\/\/ 404 HANDLER/d' src/server.js

# Remove the duplicate good section that appears later
sed -i '/\/\/ ============================================\/\/ ADMIN PAYMENT ENDPOINTS/,/console.log('\''   GET    \/api\/v1\/admin\/pending-listings'\'')/d' src/server.js

echo "Fixed! Now restart the server."
