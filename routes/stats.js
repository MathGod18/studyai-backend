const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const StudySession = require('../models/StudySession');
const Document = require('../models/Document');
const Conversation = require('../models/Conversation');

// @route   POST api/stats/session  — log a study activity
router.post('/session', auth, async (req, res) => {
  try {
    const { activityType, documentId } = req.body;
    await StudySession.create({ user: req.user.id, document: documentId || null, activityType });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ msg: 'Server Error' });
  }
});

// @route   GET api/stats/dashboard  — all analytics for the dashboard
router.get('/dashboard', auth, async (req, res) => {
  try {
    const userId = req.user.id;

    // ── Fetch raw data in parallel ─────────────────────────────────────────
    const [rawDocuments, conversations, sessions] = await Promise.all([
      Document.find({ user: userId }).sort({ createdAt: -1 }).select('createdAt flashcardsCache quizCache notesCache fileName'),
      Conversation.find({ user: userId }).select('createdAt updatedAt messages document'),
      StudySession.find({ user: userId }).select('activityType date'),
    ]);

    // Deduplicate documents by fileName
    const uniqueDocsMap = new Map();
    for (const doc of rawDocuments) {
      if (!uniqueDocsMap.has(doc.fileName)) {
        uniqueDocsMap.set(doc.fileName, doc);
      }
    }
    const documents = Array.from(uniqueDocsMap.values());

    const totalDocuments = documents.length;
    const docsWithFlashcards = documents.filter(d => d.flashcardsCache).length;
    const docsWithNotes      = documents.filter(d => d.notesCache).length;
    const docsWithQuiz       = documents.filter(d => d.quizCache).length;
    const totalConversations  = conversations.length;
    // Count only user-sent messages (not assistant replies)
    const totalMessages = conversations.reduce(
      (sum, c) => sum + c.messages.filter(m => m.role === 'user').length,
      0
    ) + sessions.filter(s => s.activityType === 'chat').length;

    // ── Activity over last 7 days ─────────────────────────────────────────
    // Combine: document uploads + conversation messages + study sessions per day
    const activityByDay = [];
    for (let i = 6; i >= 0; i--) {
      const day = new Date();
      day.setDate(day.getDate() - i);
      const dayStr = day.toDateString();

      // Count all uploads for historical activity graph
      const docUploads = rawDocuments.filter(d => new Date(d.createdAt).toDateString() === dayStr).length;
      const convActivity = conversations.filter(c => new Date(c.updatedAt).toDateString() === dayStr).length;
      const sessionActivity = sessions.filter(s => new Date(s.date).toDateString() === dayStr).length;

      activityByDay.push({
        day: day.toLocaleDateString('en-US', { weekday: 'short' }),
        sessions: docUploads + convActivity + sessionActivity,
      });
    }

    // ── Activity breakdown by type (Pie chart) ────────────────────────────
    // Use real counts: cached content + conversations + sessions
    const breakdown = [
      { name: 'Chat',       value: totalConversations },
      { name: 'Flashcards', value: docsWithFlashcards + sessions.filter(s => s.activityType === 'flashcards').length },
      { name: 'Quiz',       value: docsWithQuiz + sessions.filter(s => s.activityType === 'quiz').length },
      { name: 'Notes',      value: docsWithNotes + sessions.filter(s => s.activityType === 'notes').length },
      { name: 'Uploads',    value: totalDocuments },
    ].filter(b => b.value > 0);

    const activityBreakdown = breakdown.length > 0 ? breakdown : [
      { name: 'No activity yet', value: 1 }
    ];

    // ── Feature usage — bar chart (all time) ─────────────────────────────
    const featureProgress = [
      { feature: 'Upload',     count: totalDocuments },
      { feature: 'Chat',       count: totalConversations },
      { feature: 'Flashcards', count: docsWithFlashcards + sessions.filter(s => s.activityType === 'flashcards').length },
      { feature: 'Notes',      count: docsWithNotes + sessions.filter(s => s.activityType === 'notes').length },
      { feature: 'Quiz',       count: docsWithQuiz + sessions.filter(s => s.activityType === 'quiz').length },
    ];

    // ── Study progress bars (% of docs with each feature done) ───────────
    const pct = (n) => totalDocuments > 0 ? Math.round((Math.min(n, totalDocuments) / totalDocuments) * 100) : 0;
    const studyProgress = [
      { label: 'Flashcards Generated', value: pct(docsWithFlashcards),  color: '#f97316' },
      { label: 'Notes Generated',      value: pct(docsWithNotes),       color: '#10b981' },
      { label: 'Quizzes Taken',        value: pct(docsWithQuiz),        color: '#ef4444' },
      { label: 'Documents Chatted',    value: pct(Math.min(totalConversations, totalDocuments)), color: '#8b5cf6' },
    ];

    // ── Streak — count consecutive active days (don't penalize for today not done yet) ──
    // Build a Set of all active date strings across all data sources
    const activeDates = new Set([
      ...rawDocuments.map(d => new Date(d.createdAt).toDateString()),
      ...conversations.map(c => new Date(c.updatedAt).toDateString()),
      ...sessions.map(s => new Date(s.date).toDateString()),
    ]);

    let streak = 0;
    // Start from today; if today has no activity, start from yesterday
    // (give the user the rest of the day to maintain their streak)
    const today = new Date().toDateString();
    const startOffset = activeDates.has(today) ? 0 : 1;

    for (let i = startOffset; i <= 30; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      if (activeDates.has(d.toDateString())) {
        streak++;
      } else {
        break; // streak broken
      }
    }

    res.json({
      activityByDay,
      activityBreakdown,
      featureProgress,
      studyProgress,
      summary: {
        totalDocuments,
        totalConversations,
        totalSessions: sessions.length + totalConversations + totalDocuments,
        docsWithNotes,
        streak,
        totalMessages,
      },
    });
  } catch (err) {
    console.error('[Stats Error]', err);
    res.status(500).json({ msg: 'Server Error' });
  }
});

module.exports = router;
