const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const Document = require('../models/Document');
const ActivityLog = require('../models/ActivityLog');
const StudySession = require('../models/StudySession');
const OpenAI = require('openai');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const Groq = require('groq-sdk');

// --- Groq (Primary - Free, 30 RPM, Llama 3.3 70B) ---
let groq = null;
try {
  if (process.env.GROQ_API_KEY) {
    groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
    console.log('[AI] Groq provider initialized ✓');
  } else {
    console.warn('[AI] GROQ_API_KEY not found in .env');
  }
} catch (e) {
  console.error('[AI] Failed to initialize Groq SDK:', e.message);
}

// --- OpenAI (Secondary fallback) ---
const openai = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;

// --- Gemini (Final fallback, multiple keys) ---
const geminiKeys = (process.env.GEMINI_API_KEY || '').split(',').map(k => k.trim()).filter(k => k);
let geminiKeyIndex = 0;

// ==========================================
// Multi-Provider Generator: Groq → OpenAI → Gemini
// ==========================================
const generateWithRetry = async (openaiMessages, geminiPrompt) => {
  // --- 1. Try Groq first (free, fast, Llama 3.3 70B) ---
  if (groq) {
    try {
      const completion = await groq.chat.completions.create({
        model: 'llama-3.3-70b-versatile',
        messages: openaiMessages, // Groq uses same OpenAI message format
        temperature: 0.7,
      });
      console.log('[AI] Served by Groq (llama-3.3-70b-versatile)');
      return completion.choices[0].message.content;
    } catch (err) {
      if (err.status === 429 || err.status === 503) {
        console.warn(`[Groq] Rate limit/unavailable (${err.status}). Falling back to OpenAI...`);
      } else {
        console.warn(`[Groq] Error ${err.status || err.message}. Falling back to OpenAI...`);
      }
    }
  }

  // --- 2. Try OpenAI ---
  if (openai) {
    try {
      const completion = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: openaiMessages,
        temperature: 0.7,
      });
      console.log('[AI] Served by OpenAI gpt-4o-mini');
      return completion.choices[0].message.content;
    } catch (err) {
      if (err.status === 429 || err.status === 503) {
        console.warn(`[OpenAI] Rate limit/unavailable (${err.status}). Falling back to Gemini...`);
      } else {
        console.warn(`[OpenAI] Error ${err.status || err.message}. Falling back to Gemini...`);
      }
    }
  }

  // --- 3. Final fallback: Gemini keys ---
  if (geminiKeys.length === 0) {
    throw Object.assign(new Error('No AI provider available. Add GROQ_API_KEY, OPENAI_API_KEY, or GEMINI_API_KEY to .env'), { status: 503 });
  }

  for (let i = 0; i < geminiKeys.length; i++) {
    const keyIndex = (geminiKeyIndex + i) % geminiKeys.length;
    try {
      const genAI = new GoogleGenerativeAI(geminiKeys[keyIndex]);
      const modelsToTry = ['gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-1.5-flash-latest', 'gemini-1.0-pro', 'gemini-pro'];
      let result = null;
      let lastErr = null;

      for (const modelName of modelsToTry) {
        try {
          const model = genAI.getGenerativeModel({ model: modelName });
          result = await model.generateContent(geminiPrompt);
          console.log(`[AI] Served by Gemini (${modelName}) key #${keyIndex + 1}`);
          break; // Success!
        } catch (err) {
          if (err.status === 404) {
            console.warn(`[Gemini] ${modelName} not found on key #${keyIndex + 1}.`);
            lastErr = err;
            continue; // Try next model
          }
          throw err; // Re-throw rate limits or Auth errors immediately to outer catch
        }
      }

      if (!result) {
        throw Object.assign(new Error(`No valid models found on key #${keyIndex + 1}. ${lastErr?.message}`), { status: 404 });
      }

      const response = await result.response;
      return response.text();
    } catch (err) {
      if (err.status === 429 || err.status === 503) {
        console.warn(`[Gemini] Key #${keyIndex + 1} rate limited. Trying next...`);
        geminiKeyIndex = (keyIndex + 1) % geminiKeys.length;
        continue;
      }
      if (err.status === 404) {
        console.warn(`[Gemini] Models completely not found on key #${keyIndex + 1}. Skipping key.`);
        continue;
      }
      if (err.status === 400 && (err.message?.includes('API_KEY_INVALID') || err.message?.includes('API key expired'))) {
        console.warn(`[Gemini] Key #${keyIndex + 1} is invalid/expired. Skipping key.`);
        continue;
      }
      throw err;
    }
  }

  throw Object.assign(new Error('All AI providers are rate-limited. Please wait a minute and try again.'), { status: 429 });
};

const handleAIError = (res, err) => {
  console.error('[AI Route Error]:', err.message || err);
  if (err.status === 429) {
    return res.status(429).json({
      error: 'All AI providers are currently rate-limited. Please wait a moment and try again.',
      isRateLimit: true,
    });
  }
  if (err.status === 401) {
    return res.status(401).json({ error: 'Invalid OpenAI API key. Please check your .env file.' });
  }
  res.status(500).json({ error: 'Failed to generate AI content', details: err.message });
};


// ==========================================
// ROUTES
// ==========================================

// @route   POST api/ai/chat
router.post('/chat', auth, async (req, res) => {
  try {
    const { message, documentId } = req.body;
    let contextText = '';

    if (documentId) {
      const document = await Document.findOne({ _id: documentId, user: req.user.id });
      if (document) {
        contextText = document.extractedText.substring(0, 15000);
      }
    }

    const systemPrompt = contextText
      ? `You are a helpful AI study assistant. Answer the user's questions based on the following study material. 
      
      IMPORTANT: If the study material includes page numbers or clear section headers, you MUST cite them in your response (e.g., "According to page 4..." or "As mentioned in the 'Introduction' section..."). 
      
      If the answer is not in the material, use your general knowledge but explicitly mention that it's not in the provided material.\n\nStudy Material:\n${contextText}`
      : 'You are a helpful AI study assistant. Answer the user\'s questions clearly and concisely.';

    const openaiMessages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: message },
    ];
    const geminiPrompt = `${systemPrompt}\n\nUser Question: ${message}`;

    const text = await generateWithRetry(openaiMessages, geminiPrompt);

    // Log the chat activity
    await new ActivityLog({
      user: req.user.id,
      action: 'chat',
      details: `Chatted about ${documentId ? 'document' : 'general topics'}`
    }).save();

    // Log study activity (non-blocking)
    StudySession.create({ user: req.user.id, activityType: 'chat', document: documentId || null }).catch(() => {});
    res.json({ text });
  } catch (err) {
    handleAIError(res, err);
  }
});

// @route   POST api/ai/flashcards
router.post('/flashcards', auth, async (req, res) => {
  try {
    let { documentId, numFlashcards = 5 } = req.body;
    if (!documentId) return res.status(400).json({ error: 'Document ID required' });
    numFlashcards = Math.min(Math.max(parseInt(numFlashcards) || 5, 1), 10);

    const document = await Document.findOne({ _id: documentId, user: req.user.id });
    if (!document) return res.status(404).json({ error: 'Document not found' });

    const isDefault = numFlashcards === 5;
    // Cache check only for default settings
    if (isDefault && document.flashcardsCache) {
      console.log(`[Cache Hit] Returning cached flashcards for doc ${documentId}`);
      return res.json(document.flashcardsCache);
    }

    const contextText = document.extractedText.substring(0, 15000);
    const flashcardUserPrompt = `Based on the following study material, generate ${numFlashcards} flashcards as a JSON array. Each object must have "front" (question/term) and "back" (answer/definition) keys. Respond ONLY with a valid JSON array, no markdown or code blocks.\n\nText:\n${contextText}`;
    const openaiMessages = [
      { role: 'system', content: 'You are a study assistant that creates flashcards. Respond ONLY with a valid JSON array. No markdown, no code blocks, no explanation.' },
      { role: 'user', content: flashcardUserPrompt },
    ];
    const geminiPrompt = flashcardUserPrompt;

    let text = await generateWithRetry(openaiMessages, geminiPrompt);
    text = text.replace(/```json/g, '').replace(/```/g, '').trim();
    const flashcards = JSON.parse(text);

    if (isDefault) {
      // Use findByIdAndUpdate to avoid Mongoose version conflicts
      await Document.findByIdAndUpdate(documentId, { flashcardsCache: flashcards });

      // Log the activity
      await new ActivityLog({
        user: req.user.id,
        action: 'generate_flashcards',
        details: `Generated ${numFlashcards} flashcards for: ${document.fileName}`
      }).save();
    }
    // Log study activity (non-blocking)
    StudySession.create({ user: req.user.id, activityType: 'flashcards', document: documentId }).catch(() => {});
    res.json(flashcards);
  } catch (err) {
    handleAIError(res, err);
  }
});

// @route   POST api/ai/quiz
router.post('/quiz', auth, async (req, res) => {
  try {
    const { documentId, numQuestions = 5, difficulty = 'medium' } = req.body;
    if (!documentId) return res.status(400).json({ error: 'Document ID required' });

    const document = await Document.findOne({ _id: documentId, user: req.user.id });
    if (!document) return res.status(404).json({ error: 'Document not found' });

    // Cache only for default settings
    const isDefault = numQuestions === 5 && difficulty === 'medium';
    if (isDefault && document.quizCache) {
      console.log(`[Cache Hit] Returning cached quiz for doc ${documentId}`);
      return res.json(document.quizCache);
    }

    const difficultyGuide = {
      easy: 'Generate simple questions testing basic recall and definitions. Use straightforward language.',
      medium: 'Generate moderate questions testing understanding and application of concepts.',
      hard: 'Generate challenging questions requiring analysis, synthesis, and critical thinking. Include nuanced answer options.',
    };

    const contextText = document.extractedText.substring(0, 15000);
    const quizUserPrompt = `Based on the following study material, generate exactly ${numQuestions} multiple-choice quiz questions at ${difficulty.toUpperCase()} difficulty. ${difficultyGuide[difficulty]}\n\nEach question in the JSON array must have:\n- "id": number starting from 1\n- "question": string\n- "options": array of 4 objects, each with "id" ("a", "b", "c", "d") and "text"\n- "correctAnswer": the id of the correct option ("a", "b", "c", or "d")\n\nRespond ONLY with a valid JSON array. No markdown, no code blocks.\n\nText:\n${contextText}`;
    const openaiMessages = [
      { role: 'system', content: 'You are a quiz generator. Respond ONLY with a valid JSON array. No markdown, no code blocks, no explanation.' },
      { role: 'user', content: quizUserPrompt },
    ];
    const geminiPrompt = quizUserPrompt;

    let text = await generateWithRetry(openaiMessages, geminiPrompt);
    text = text.replace(/```json/g, '').replace(/```/g, '').trim();
    const quiz = JSON.parse(text);

    if (isDefault) {
      // Use findByIdAndUpdate to avoid Mongoose version conflicts
      await Document.findByIdAndUpdate(documentId, { quizCache: quiz });

      // Log the activity
      await new ActivityLog({
        user: req.user.id,
        action: 'generate_quiz',
        details: `Generated ${difficulty} quiz for: ${document.fileName}`
      }).save();
    }
    // Log study activity (non-blocking)
    StudySession.create({ user: req.user.id, activityType: 'quiz', document: documentId }).catch(() => {});
    res.json(quiz);
  } catch (err) {
    handleAIError(res, err);
  }
});

// @route   POST api/ai/important-questions
router.post('/important-questions', auth, async (req, res) => {
  try {
    const { documentId } = req.body;
    if (!documentId) return res.status(400).json({ error: 'Document ID required' });

    const document = await Document.findOne({ _id: documentId, user: req.user.id });
    if (!document) return res.status(404).json({ error: 'Document not found' });

    // Cache check
    if (document.importantQuestionsCache) {
      console.log(`[Cache Hit] Returning cached important questions for doc ${documentId}`);
      return res.json(document.importantQuestionsCache);
    }

    const contextText = document.extractedText.substring(0, 15000);
    const questionsUserPrompt = `Based on the following study material, generate a list of important probable exam questions. Divide the questions strictly into three categories: "2 marks", "5 marks", and "8 marks". Return a JSON object with three keys: "twoMarks", "fiveMarks", and "eightMarks", each containing an array of string questions. Respond ONLY with valid JSON. No markdown or code blocks.\n\nText:\n${contextText}`;
    const openaiMessages = [
      { role: 'system', content: 'You are an exam question generator. Respond ONLY with a valid JSON object containing keys "twoMarks", "fiveMarks", and "eightMarks". No markdown, no code blocks.' },
      { role: 'user', content: questionsUserPrompt },
    ];
    const geminiPrompt = questionsUserPrompt;

    let text = await generateWithRetry(openaiMessages, geminiPrompt);
    text = text.replace(/```json/g, '').replace(/```/g, '').trim();
    const questions = JSON.parse(text);

    // Update cache
    await Document.findByIdAndUpdate(documentId, { importantQuestionsCache: questions });

    // Log study activity (non-blocking)
    StudySession.create({ user: req.user.id, activityType: 'important-questions', document: documentId }).catch(() => {});
    res.json(questions);
  } catch (err) {
    handleAIError(res, err);
  }
});

// @route   POST api/ai/notes
router.post('/notes', auth, async (req, res) => {
  try {
    const { documentId } = req.body;
    if (!documentId) return res.status(400).json({ error: 'Document ID required' });

    const document = await Document.findOne({ _id: documentId, user: req.user.id });
    if (!document) return res.status(404).json({ error: 'Document not found' });

    // Cache check
    if (document.notesCache) {
      console.log(`[Cache Hit] Returning cached notes for doc ${documentId}`);
      return res.json({ notes: document.notesCache });
    }

    const contextText = document.extractedText.substring(0, 15000);
    const notesUserPrompt = `Generate comprehensive, well-structured study notes from the following text that would help a student prepare for an exam. Use Markdown formatting with headings, bullet points, and bold for key terms.\n\n${contextText}`;
    const openaiMessages = [
      { role: 'system', content: 'You are an expert study notes writer. Format your notes in clean Markdown using headings (##, ###), bullet points, bold for key terms, and tables where appropriate.' },
      { role: 'user', content: notesUserPrompt },
    ];
    const geminiPrompt = notesUserPrompt;

    const notes = await generateWithRetry(openaiMessages, geminiPrompt);

    // Use findByIdAndUpdate to avoid Mongoose version conflicts
    await Document.findByIdAndUpdate(documentId, { notesCache: notes });

    // Log the activity
    await new ActivityLog({
      user: req.user.id,
      action: 'generate_notes',
      details: `Generated study notes for: ${document.fileName}`
    }).save();

    // Log study activity (non-blocking)
    StudySession.create({ user: req.user.id, activityType: 'notes', document: documentId }).catch(() => {});
    res.json({ notes });
  } catch (err) {
    handleAIError(res, err);
  }
});

module.exports = router;
