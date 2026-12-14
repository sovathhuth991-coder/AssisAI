const express = require('express');
const dataStore = require('../dataStore');
const { requireAuth, requireAdmin } = require('../middleware/authentication');

const router = express.Router();

const FEEDBACK_TYPES = ['correct', 'incorrect', 'wrong_source', 'missing_info', 'outdated_document', 'other'];

// POST /api/feedback - any authenticated user
router.post('/', requireAuth, async (req, res) => {
  const { conversationId, type, comment } = req.body || {};
  if (!type || !FEEDBACK_TYPES.includes(type)) {
    return res.status(400).json({ error: 'Invalid feedback type. Allowed: ' + FEEDBACK_TYPES.join(', ') });
  }
  const item = await dataStore.insert('feedback', {
    id: dataStore.uid('fb'),
    userId: req.user.id,
    username: req.user.username,
    conversationId: conversationId || null,
    type,
    comment: String(comment || '').slice(0, 2000),
    reviewed: false,
    createdAt: new Date().toISOString(),
  });
  res.status(201).json({
    message:
      type === 'correct'
        ? 'Thanks! We recorded your positive feedback.'
        : 'Thanks for the report. An administrator will review this.',
    feedback: item,
  });
});

// GET /api/feedback - admin sees all, users see only their own
router.get('/', requireAuth, async (req, res) => {
  let items = await dataStore.all('feedback');
  items = items.slice(-100).reverse();
  if (req.user.role !== 'admin') {
    items = items.filter((f) => f.userId === req.user.id);
  }
  res.json({ feedback: items });
});

// POST /api/feedback/:id/review - admin marks feedback as reviewed
router.post('/:id/review', requireAdmin, async (req, res) => {
  const item = await dataStore.update('feedback', req.params.id, {
    reviewed: true,
    reviewedBy: req.user.username,
    reviewNote: String((req.body || {}).reviewNote || '').slice(0, 500),
  });
  if (!item) return res.status(404).json({ error: 'Feedback item not found.' });
  res.json({ ok: true, feedback: item });
});

module.exports = router;
