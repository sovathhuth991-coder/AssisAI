const express = require('express');
const dataStore = require('../dataStore');
const { requireAuth } = require('../middleware/authentication');
const { buildIndex, search } = require('../services/searchService');
const { activeChunks } = require('../services/documentProcessor');
const { answerQuestion } = require('../services/aiService');

const router = express.Router();

let indexCache = null;
let indexKey = '';

async function getIndex() {
  const chunks = await activeChunks();
  const key = chunks.map((c) => c.id + c.text.length).join('|');
  if (key !== indexKey || !indexCache) {
    indexCache = buildIndex(chunks);
    indexKey = key;
  }
  return { chunks, index: indexCache };
}

// POST /api/chat - ask a question
router.post('/', requireAuth, async (req, res) => {
  const { question } = req.body || {};
  if (!question || !String(question).trim()) {
    return res.status(400).json({ error: 'Question is required.' });
  }
  const q = String(question).trim();

  try {
    const { chunks, index } = await getIndex();
    if (chunks.length === 0) {
      return res.json({
        answer:
          'No company documents have been uploaded yet. Please ask the administrator to add documents to the knowledge base.',
        sources: [],
        mode: 'no_documents',
        question: q,
      });
    }

    const aiSettings = await dataStore.getAiSettings(req.user.id);
    const results = search(chunks, index, q);
    const result = await answerQuestion(q, results, aiSettings);

    const conv = await dataStore.insert('conversations', {
      id: dataStore.uid('conv'),
      userId: req.user.id,
      username: req.user.username,
      question: q,
      answer: result.answer,
      mode: result.mode,
      sources: (result.sources || []).map((s) => ({
        docName: s.docName,
        section: s.section,
        excerpt: s.excerpt || s.text ? String(s.excerpt || s.text).slice(0, 400) : undefined,
      })),
      retrieval: results.map((r) => ({
        docName: r.chunk.docName,
        section: r.chunk.section,
        score: Number(r.score.toFixed(4)),
      })),
      createdAt: new Date().toISOString(),
    });

    res.json({
      answer: result.answer,
      sources: result.sources || [],
      mode: result.mode,
      llmError: result.llmError,
      retrieval: conv.retrieval,
      conversationId: conv.id,
      question: q,
    });
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ error: 'Something went wrong processing the question: ' + err.message });
  }
});

// GET /api/chat/history
router.get('/history', requireAuth, async (req, res) => {
  const allConvs = await dataStore.all('conversations');
  const convs = allConvs
    .filter((c) => c.userId === req.user.id && !c.kind)
    .slice(-50)
    .reverse();
  res.json({ conversations: convs });
});

module.exports = router;
