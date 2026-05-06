const mongoose = require('mongoose');

const DocumentSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  fileName: { type: String, required: true },
  extractedText: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
  // Caching fields to prevent repetitive API calls
  flashcardsCache: { type: mongoose.Schema.Types.Mixed, default: null },
  quizCache: { type: mongoose.Schema.Types.Mixed, default: null },
  notesCache: { type: String, default: null },
  importantQuestionsCache: { type: mongoose.Schema.Types.Mixed, default: null },
});

module.exports = mongoose.model('Document', DocumentSchema);
