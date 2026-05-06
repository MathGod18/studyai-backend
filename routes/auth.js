const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const auth = require('../middleware/auth');
const emailService = require('../services/emailService');
const { OAuth2Client } = require('google-auth-library');
const ActivityLog = require('../models/ActivityLog');

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const isValidPassword = (password) => {
  const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
  return passwordRegex.test(password);
};

// @route   POST api/auth/register
router.post('/register', async (req, res) => {
  const { name, email, password } = req.body;
  
  if (!isValidPassword(password)) {
    return res.status(400).json({ msg: 'Password must be at least 8 characters long, include an uppercase letter, a lowercase letter, a number, and a special character (@$!%*?&).' });
  }
  try {
    let user = await User.findOne({ email });
    if (user) return res.status(400).json({ msg: 'User already exists' });

    user = new User({ name, email, password });
    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(password, salt);
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const hashedOtp = await bcrypt.hash(otp, 10);
    
    user.authOtp = hashedOtp;
    user.authOtpExpire = Date.now() + 10 * 60 * 1000;
    await user.save();

    console.log(`[Register OTP] ${user.email}: ${otp}`);
    emailService.sendAuthOtpEmail(user.email, user.name, otp, 'register').catch(() => {});

    res.json({ msg: 'Please verify your email with the OTP sent.', requiresOtp: true, email: user.email });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error', error: err.message, stack: err.stack });
  }
});

// @route   POST api/auth/google
router.post('/google', async (req, res) => {
  const { credential } = req.body;
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    const { email, name, picture } = payload;
    
    let user = await User.findOne({ email });
    if (!user) {
      // Create new user if they don't exist
      const password = Math.random().toString(36).slice(-8) + Math.random().toString(36).slice(-8); // Random placeholder password
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(password, salt);
      user = new User({ 
        name, 
        email, 
        password: hashedPassword, 
        avatar: picture,
        isVerified: true // Mark as verified immediately
      });
      await user.save();
    } else if (!user.isVerified) {
      // If user exists but wasn't verified, mark them verified now
      user.isVerified = true;
      if (picture) user.avatar = picture;
      await user.save();
    }
    
    const jwtPayload = { user: { id: user.id } };
    jwt.sign(jwtPayload, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRE || '7d' }, (err, token) => {
      if (err) throw err;
      res.json({ token, user: { id: user.id, name: user.name, email: user.email, avatar: user.avatar } });
    });
  } catch (err) {
    console.error('[Google Auth Error]:', err);
    res.status(500).json({ msg: 'Google Authentication Failed', error: err.message });
  }
});

// @route   POST api/auth/login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    let user = await User.findOne({ email });
    if (!user) return res.status(400).json({ msg: 'Invalid Credentials' });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ msg: 'Invalid Credentials' });

    // Auto-verify user on successful login
    user.isVerified = true;
    user.authOtp = undefined;
    user.authOtpExpire = undefined;
    await user.save();

    // Log the login activity
    const newLog = new ActivityLog({
      user: user.id,
      action: 'login',
      details: 'User logged in via Password'
    });
    await newLog.save();

    const payload = { user: { id: user.id } };
    jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRE || '7d' }, (err, token) => {
      if (err) throw err;
      res.json({ token, user: { id: user.id, name: user.name, email: user.email, avatar: user.avatar } });
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error', error: err.message, stack: err.stack });
  }
});

// @route   POST api/auth/verify-otp
router.post('/verify-otp', async (req, res) => {
  const { email, otp } = req.body;
  try {
    const user = await User.findOne({ email, authOtpExpire: { $gt: Date.now() } });
    if (!user) return res.status(400).json({ msg: 'Invalid or expired OTP.' });

    const isMatch = await bcrypt.compare(otp, user.authOtp);
    if (!isMatch) return res.status(400).json({ msg: 'Incorrect OTP.' });

    const wasVerified = user.isVerified;
    user.isVerified = true;
    user.authOtp = undefined;
    user.authOtpExpire = undefined;
    await user.save();

    // Log the login activity
    const newLog = new ActivityLog({
      user: user.id,
      action: 'login',
      details: `User logged in via ${user.avatar ? 'Google' : 'OTP'}`
    });
    await newLog.save();

    const payload = { user: { id: user.id } };
    jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRE || '7d' }, (err, token) => {
      if (err) throw err;
      if (!wasVerified) {
         // Send welcome email on first verification
         emailService.sendWelcomeEmail(user.email, user.name).catch(() => {});
      }
      res.json({ token, user: { id: user.id, name: user.name, email: user.email, avatar: user.avatar } });
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server Error' });
  }
});

// @route   GET api/auth/user
router.get('/user', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    res.json(user);
  } catch (err) {
    res.status(500).send('Server Error');
  }
});

// @route   PUT api/auth/profile
router.put('/profile', auth, async (req, res) => {
  const { name, email, currentPassword, newPassword, preferences } = req.body;
  try {
    let user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ msg: 'User not found' });

    // Update name and email
    if (name) user.name = name;
    if (email && email !== user.email) {
      const existingEmail = await User.findOne({ email });
      if (existingEmail) return res.status(400).json({ msg: 'Email is already in use' });
      user.email = email;
    }

    // Update preferences
    if (preferences) {
      user.preferences = { ...user.preferences, ...preferences };
    }

    // Update password if requested
    if (currentPassword && newPassword) {
      if (!isValidPassword(newPassword)) {
        return res.status(400).json({ msg: 'New password must be at least 8 characters long, include an uppercase letter, a lowercase letter, a number, and a special character (@$!%*?&).' });
      }

      const isMatch = await bcrypt.compare(currentPassword, user.password);
      if (!isMatch) return res.status(400).json({ msg: 'Incorrect current password' });
      
      const salt = await bcrypt.genSalt(10);
      user.password = await bcrypt.hash(newPassword, salt);
    }

    await user.save();
    res.json({ msg: 'Profile updated successfully', user: { id: user.id, name: user.name, email: user.email, avatar: user.avatar, preferences: user.preferences } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server Error' });
  }
});

// @route   PUT api/auth/avatar
router.put('/avatar', auth, async (req, res) => {
  const { avatar } = req.body; // base64 string
  try {
    if (!avatar) return res.status(400).json({ msg: 'No image data provided' });
    // Limit avatar size to ~1MB base64
    if (avatar.length > 1400000) return res.status(400).json({ msg: 'Image too large. Please use an image smaller than 1MB.' });
    
    const user = await User.findByIdAndUpdate(
      req.user.id,
      { avatar },
      { returnDocument: 'after' }
    ).select('-password');
    
    res.json({ msg: 'Avatar updated', avatar: user.avatar });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server Error' });
  }
});

// @route   POST api/auth/forgot-password
router.post('/forgot-password', async (req, res) => {
  const { email } = req.body;
  try {
    const user = await User.findOne({ email });
    if (!user) return res.status(404).json({ msg: 'No account found with that email address.' });

    // Generate a secure reset token
    const crypto = require('crypto');
    const resetToken = crypto.randomBytes(32).toString('hex');
    const hashedToken = await bcrypt.hash(resetToken, 10);

    await User.findByIdAndUpdate(user._id, {
      resetPasswordToken: hashedToken,
      resetPasswordExpire: Date.now() + 15 * 60 * 1000, // 15 minutes
    });

    const clientUrl = req.headers.origin || 'http://localhost:5173';
    const resetLink = `${clientUrl}/reset-password?token=${resetToken}&email=${encodeURIComponent(email)}`;
    console.log(`[Password Reset] Link for ${email}: ${resetLink}`);
    // Send real email (non-blocking — works if email is configured)
    emailService.sendPasswordResetEmail(email, user.name, resetLink).catch(() => {});
    res.json({ 
      msg: 'Password reset link sent! Check your email.'
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server Error' });
  }
});

// @route   POST api/auth/reset-password
router.post('/reset-password', async (req, res) => {
  const { email, token, newPassword } = req.body;

  if (!isValidPassword(newPassword)) {
    return res.status(400).json({ msg: 'Password must be at least 8 characters long, include an uppercase letter, a lowercase letter, a number, and a special character (@$!%*?&).' });
  }
  try {
    const user = await User.findOne({ 
      email,
      resetPasswordExpire: { $gt: Date.now() } // Token must not be expired
    });
    if (!user) return res.status(400).json({ msg: 'Invalid or expired reset link. Please request a new one.' });

    const isMatch = await bcrypt.compare(token, user.resetPasswordToken);
    if (!isMatch) return res.status(400).json({ msg: 'Invalid reset link. Please try again.' });

    // Set new password and clear token
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    await User.findByIdAndUpdate(user._id, {
      password: hashedPassword,
      resetPasswordToken: null,
      resetPasswordExpire: null,
    });

    res.json({ msg: 'Password reset successfully! You can now log in.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server Error' });
  }
});

module.exports = router;
