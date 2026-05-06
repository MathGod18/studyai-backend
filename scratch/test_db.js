require('dotenv').config();
const mongoose = require('mongoose');

console.log('URI:', process.env.MONGODB_URI);

mongoose.connect(process.env.MONGODB_URI)
  .then(() => {
    console.log('Connected!');
    process.exit(0);
  })
  .catch(err => {
    console.error('Error:', err);
    process.exit(1);
  });

setTimeout(() => {
  console.log('Timeout after 10s');
  process.exit(1);
}, 10000);
