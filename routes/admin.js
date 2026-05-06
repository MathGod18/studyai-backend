const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const auth = require('../middleware/auth');
const admin = require('../middleware/admin');
const User = require('../models/User');
const Document = require('../models/Document');
const Conversation = require('../models/Conversation');
const ActivityLog = require('../models/ActivityLog');

// @route   GET api/admin/users
// @desc    Get all users
// @access  Private/Admin
router.get('/users', [auth, admin], async (req, res) => {
  try {
    const users = await User.find().select('-password').sort({ createdAt: -1 });
    res.json(users);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   DELETE api/admin/users/:id
// @desc    Delete a user
// @access  Private/Admin
router.delete('/users/:id', [auth, admin], async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ msg: 'User not found' });
    
    // Prevent deleting self
    if (user.id === req.user.id) return res.status(400).json({ msg: 'You cannot delete yourself' });

    // Clean up user data
    await Document.deleteMany({ user: user.id });
    await Conversation.deleteMany({ user: user.id });
    await User.findByIdAndDelete(req.params.id);

    res.json({ msg: 'User and all associated data deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   PATCH api/admin/users/:id/role
// @desc    Update user role
// @access  Private/Admin
router.patch('/users/:id/role', [auth, admin], async (req, res) => {
  const { role } = req.body;
  try {
    let user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ msg: 'User not found' });

    user.role = role;
    await user.save();
    res.json(user);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   PATCH api/admin/users/:id/password
// @desc    Change user password (Admin only)
// @access  Private/Admin
router.patch('/users/:id/password', [auth, admin], async (req, res) => {
  const { newPassword } = req.body;
  
  // Complexity check
  const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
  if (!passwordRegex.test(newPassword)) {
    return res.status(400).json({ msg: 'Password must be 8+ chars, with uppercase, lowercase, number, and special char.' });
  }

  try {
    let user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ msg: 'User not found' });

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(newPassword, salt);
    await user.save();

    res.json({ msg: 'Password updated successfully' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   GET api/admin/stats
// @desc    Get platform stats
// @access  Private/Admin
router.get('/stats', [auth, admin], async (req, res) => {
  try {
    const totalUsers = await User.countDocuments();
    const totalDocs = await Document.countDocuments();
    const totalConvs = await Conversation.countDocuments();
    
    const recentUsers = await User.find().select('name email createdAt').sort({ createdAt: -1 }).limit(5);

    res.json({
      totalUsers,
      totalDocs,
      totalConvs,
      recentUsers
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   GET api/admin/logs
// @desc    Get recent activity logs
// @access  Private/Admin
router.get('/logs', [auth, admin], async (req, res) => {
  try {
    const logs = await ActivityLog.find()
      .populate('user', 'name email')
      .sort({ createdAt: -1 })
      .limit(50);
    res.json(logs);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

module.exports = router;
