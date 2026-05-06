require('dotenv').config({ path: '.env' });
const mongoose = require('mongoose');
const User = require('../models/User');

const email = process.argv[2];

if (!email) {
  console.log('Usage: node makeAdmin.js <email>');
  process.exit(1);
}

mongoose.connect(process.env.MONGODB_URI)
  .then(async () => {
    const user = await User.findOneAndUpdate({ email }, { role: 'admin', isVerified: true }, { new: true });
    if (user) {
      console.log(`✅ Success: ${user.name} (${user.email}) is now an admin and verified.`);
    } else {
      console.log('❌ Error: User not found.');
    }
    process.exit(0);
  })
  .catch(err => {
    console.error('Connection error:', err);
    process.exit(1);
  });
