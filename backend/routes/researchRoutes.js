const express = require('express');
const dataStore = require('../dataStore');
const { requireAuth } = require('../middleware/authentication');
const { buildIndex, search } = require('../services/searchService');
const { activeChunks } = require('../services/documentProcessor');
const { researchTopic } = require('../services/aiService');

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

// POST /api/research - run a research briefing on a topic
router.post('/', requireAuth, async (req, res) => {
  const { topic, documentName } = req.body || {};
  if (!topic || !String(topic).trim()) {
    return res.status(400).json({ error: 'Topic is required.' });
  }
  const t = String(topic).trim();
  const scope = documentName ? { docName: String(documentName).trim() } : {};

  try {
    const { chunks, index } = await getIndex();
    if (chunks.length === 0) {
      return res.json({
        report: 'No company documents have been uploaded yet. Ask an administrator to add documents to the knowledge base before running research.',
        sources: [],
        mode: 'no_documents',
        topic: t,
      });
    }

    let pool = chunks;
    if (scope.docName) {
      pool = chunks.filter((c) => c.docName === scope.docName);
      if (pool.length === 0) {
        return res.json({
          report: `No active document named "${scope.docName}" is in the knowledge base. Choose an existing document or search all of them.`,
          sources: [],
          mode: 'no_documents',
          topic: t,
        });
      }
    }

    const originalTopK = 8;
    const results = search(pool, index, t, originalTopK);

    const aiSettings = await dataStore.getAiSettings(req.user.id);
    const result = await researchTopic(t, results, scope, aiSettings);
    result.topic = t;
    result.scope = scope.docName || null;

    const conv = await dataStore.insert('conversations', {
      id: dataStore.uid('conv'),
      userId: req.user.id,
      username: req.user.username,
      kind: 'research',
      question: t,
      answer: result.report,
      mode: result.mode,
      scope: scope.docName || null,
      sources: (result.sources || []).map((s) => ({
        docName: s.docName,
        section: s.section,
        excerpt: s.excerpt ? String(s.excerpt).slice(0, 400) : undefined,
      })),
      retrieval: results.map((r) => ({
        docName: r.chunk.docName,
        section: r.chunk.section,
        score: Number(r.score.toFixed(4)),
      })),
      createdAt: new Date().toISOString(),
    });

    res.json({
      report: result.report,
      sources: result.sources || [],
      mode: result.mode,
      llmError: result.llmError,
      topic: t,
      scope: scope.docName || null,
      researchId: conv.id,
    });
  } catch (err) {
    console.error('Research error:', err);
    res.status(500).json({ error: 'Something went wrong generating the research: ' + err.message });
  }
});

// GET /api/research/history
router.get('/history', requireAuth, async (req, res) => {
  const allConvs = await dataStore.all('conversations');
  const items = allConvs
    .filter((c) => c.userId === req.user.id && c.kind === 'research')
    .slice(-20)
    .reverse();
  res.json({ researches: items });
});

module.exports = router;
