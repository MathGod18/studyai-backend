const mongoose = require('mongoose');

// Tracks each time a user generates AI content for a document
const StudySessionSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  document: { type: mongoose.Schema.Types.ObjectId, ref: 'Document' },
  activityType: { 
    type: String, 
    enum: ['chat', 'flashcards', 'quiz', 'notes', 'upload'],
    required: true 
  },
  date: { type: Date, default: Date.now },
});

module.exports = mongoose.model('StudySession', StudySessionSchema);
