const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
  preferences: {
    theme: { type: String, default: 'light' },
    emailAlerts: { type: Boolean, default: true },
    weeklyReport: { type: Boolean, default: false }
  },
  avatar: { type: String, default: null }, // base64 encoded image
  resetPasswordToken: { type: String },
  resetPasswordExpire: { type: Date },
  isVerified: { type: Boolean, default: false },
  authOtp: { type: String },
  authOtpExpire: { type: Date },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
});

module.exports = mongoose.model('User', UserSchema);
