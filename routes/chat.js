const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const Conversation = require('../models/Conversation');
const Document = require('../models/Document');

// @route   GET api/chat/conversations
// Returns a list of all conversations for sidebar (no messages, just metadata)
router.get('/conversations', auth, async (req, res) => {
  try {
    const conversations = await Conversation.find({ user: req.user.id })
      .select('-messages')
      .sort({ updatedAt: -1 });
    res.json(conversations);
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server Error' });
  }
});

// @route   GET api/chat/:conversationId
// Returns full conversation with messages
router.get('/:conversationId', auth, async (req, res) => {
  try {
    const conversation = await Conversation.findOne({
      _id: req.params.conversationId,
      user: req.user.id,
    });
    if (!conversation) return res.status(404).json({ msg: 'Conversation not found' });
    res.json(conversation);
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server Error' });
  }
});

// @route   POST api/chat/conversations
// Create a new conversation (optionally tied to a document)
router.post('/conversations', auth, async (req, res) => {
  try {
    const { documentId } = req.body;
    let documentName = 'General Chat';

    if (documentId) {
      const doc = await Document.findOne({ _id: documentId, user: req.user.id });
      if (doc) documentName = doc.fileName;
    }

    const conversation = new Conversation({
      user: req.user.id,
      document: documentId || null,
      documentName,
      messages: [],
    });
    await conversation.save();
    res.json(conversation);
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server Error' });
  }
});

// @route   POST api/chat/:conversationId/messages
// Append a user+assistant message pair to an existing conversation
router.post('/:conversationId/messages', auth, async (req, res) => {
  try {
    const { userMessage, assistantMessage } = req.body;
    if (!userMessage || !assistantMessage) {
      return res.status(400).json({ msg: 'Both userMessage and assistantMessage are required' });
    }

    const conversation = await Conversation.findOneAndUpdate(
      { _id: req.params.conversationId, user: req.user.id },
      {
        $push: {
          messages: {
            $each: [
              { role: 'user', content: userMessage },
              { role: 'assistant', content: assistantMessage },
            ],
          },
        },
        $set: { updatedAt: new Date() },
      },
      { returnDocument: 'after' }
    );

    if (!conversation) return res.status(404).json({ msg: 'Conversation not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server Error' });
  }
});

// @route   DELETE api/chat/:conversationId
// Delete a conversation
router.delete('/:conversationId', auth, async (req, res) => {
  try {
    await Conversation.findOneAndDelete({ _id: req.params.conversationId, user: req.user.id });
    res.json({ msg: 'Conversation deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server Error' });
  }
});

module.exports = router;
