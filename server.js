require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();

// Middleware
app.use(cors({
  origin: [
    'http://localhost:5173', 
    process.env.FRONTEND_URL, // You'll add this in Render dashboard
  ].filter(Boolean),
  credentials: true
}));
app.use(express.json());

// Health Check for Hosting Providers
app.get('/health', (req, res) => res.json({ status: 'ok', uptime: process.uptime() }));

// Check database connection status before handling requests
app.use((req, res, next) => {
    // readyState 1 means connected
    if (mongoose.connection.readyState !== 1 && mongoose.connection.readyState !== 2) {
        return res.status(503).json({ 
            msg: 'Backend Error: Database connection failed. Please whitelist your current IP address in MongoDB Atlas.' 
        });
    }
    next();
});

if (!process.env.MONGODB_URI) {
    console.error('❌ FATAL ERROR: MONGODB_URI is not defined in .env');
    process.exit(1);
}

// Serve static files for uploaded documents
app.use('/uploads', express.static('uploads'));

// Connect Database
mongoose.connect(process.env.MONGODB_URI)
    .then(() => console.log('MongoDB Connected'))
    .catch(err => console.error('MongoDB Connection Error:', err));

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/upload', require('./routes/upload'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/stats', require('./routes/stats'));
app.use('/api/admin', require('./routes/admin'));

const PORT = process.env.PORT || 8000;

app.listen(PORT, () => console.log(`Server started on port ${PORT}`));
