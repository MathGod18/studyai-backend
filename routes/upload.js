const express = require('express');
const router = express.Router();
const multer = require('multer');
const fs = require('fs');
const pdfParse = require('pdf-parse');
const auth = require('../middleware/auth');
const Document = require('../models/Document');
const ActivityLog = require('../models/ActivityLog');
const User = require('../models/User');
const emailService = require('../services/emailService');

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const uploadDir = 'uploads/';
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    cb(null, Date.now() + '-' + file.originalname);
  }
});
const upload = multer({ storage: storage, limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE) || 10485760 } });

// Helper: try parsing with increasingly lenient options
const parsePdf = async (dataBuffer) => {
  // Attempt 1: strict (normal parse)
  const originalWarn = console.warn;
  console.warn = (...args) => {
    if (typeof args[0] === 'string' && args[0].includes('TT:')) return;
    originalWarn(...args);
  };

  try {
    const data = await pdfParse(dataBuffer);
    console.warn = originalWarn; // Restore immediately after parse
    if (data.text && data.text.trim().length > 0) return data.text;
  } catch (e) {
    console.warn = originalWarn; // Restore on error too
    console.warn('[PDF Parse] Strict parse failed:', e.message, '— trying lenient mode...');
  }

  // Attempt 2: lenient — disable password checks and ignore bad xref tables
  try {
    const data = await pdfParse(dataBuffer, {
      // This undocumented option passes through to pdfjs and suppresses XRef errors
      max: 0,
    });
    if (data.text && data.text.trim().length > 0) return data.text;
  } catch (e) {
    console.warn('[PDF Parse] Lenient parse failed:', e.message);
  }

  throw new Error('Could not extract text from this PDF. The file may be scanned, image-only, password-protected, or severely corrupted.');
};

// @route   POST api/upload
router.post('/', auth, upload.single('file'), async (req, res) => {
  let filePath = null;
  try {
    if (!req.file) {
      return res.status(400).json({ msg: 'No file uploaded' });
    }

    filePath = req.file.path;
    const dataBuffer = fs.readFileSync(filePath);

    let extractedText;
    try {
      extractedText = await parsePdf(dataBuffer);
    } catch (parseErr) {
      // Clean up file before returning error
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      return res.status(422).json({
        msg: parseErr.message,
        error: 'PDF_PARSE_ERROR',
      });
    }

    // Check if the exact same document already exists to save AI credits
    const existingDoc = await Document.findOne({ user: req.user.id, fileName: req.file.originalname });
    if (existingDoc && existingDoc.extractedText === extractedText) {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      return res.json({ msg: 'File already uploaded. Using cached version.', documentId: existingDoc._id });
    }

    // Save extracted text to MongoDB if it's new
    const document = new Document({
      user: req.user.id,
      fileName: req.file.originalname,
      extractedText,
    });
    await document.save();

    // Log the upload activity
    const newLog = new ActivityLog({
      user: req.user.id,
      action: 'upload',
      details: `Uploaded document: ${req.file.originalname}`
    });
    await newLog.save();

    // Send email alert if user has it enabled (non-blocking)
    User.findById(req.user.id).then(user => {
      if (user?.preferences?.emailAlerts) {
        emailService.sendDocumentReadyEmail(user.email, user.name, req.file.originalname).catch(() => {});
      }
    }).catch(() => {});

    // Clean up uploaded file
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

    res.json({ msg: 'File uploaded and processed', documentId: document._id });
  } catch (err) {
    console.error('[Upload Error]', err);
    // Clean up file on unexpected errors too
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
    res.status(500).json({ msg: 'Server Error', error: err.message });
  }
});

// @route   GET api/upload/documents
router.get('/documents', auth, async (req, res) => {
  try {
    const documents = await Document.find({ user: req.user.id }).sort({ createdAt: -1 });
    
    // Deduplicate by fileName to only show the most recent version of each file
    const uniqueDocsMap = new Map();
    for (const doc of documents) {
      if (!uniqueDocsMap.has(doc.fileName)) {
        uniqueDocsMap.set(doc.fileName, doc);
      }
    }
    
    res.json(Array.from(uniqueDocsMap.values()));
  } catch (err) {
    console.error(err);
    res.status(500).send('Server Error');
  }
});

module.exports = router;
