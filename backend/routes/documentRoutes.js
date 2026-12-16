const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const dataStore = require('../dataStore');
const objectStore = require('../objectStore');
const { requireAuth, requireAdmin } = require('../middleware/authentication');
const config = require('../config');
const { processDocument, clearChunks } = require('../services/documentProcessor');

const router = express.Router();

// Upload storage: local disk for local mode; memory buffer for GCS mode
const ALLOWED = ['.pdf', '.docx', '.txt', '.md'];

const storage = multer.memoryStorage(); // keep file in memory so we can write to local disk or GCS

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED.includes(ext)) {
      return cb(new Error('Unsupported file type. Allowed: PDF, DOCX, TXT, MD'));
    }
    cb(null, true);
  },
  limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB
});

// GET /api/documents - list documents (all users)
router.get('/', requireAuth, async (req, res) => {
  const docs = await dataStore.all('documents');
  res.json({
    documents: docs.map((d) => ({
      id: d.id,
      name: d.name,
      category: d.category,
      sizeBytes: d.sizeBytes,
      chunkCount: d.chunkCount || 0,
      status: d.status,
      error: d.error,
      active: d.active !== false,
      uploadedBy: d.uploadedBy,
      createdAt: d.createdAt,
      version: d.version || 1,
    })),
  });
});

// POST /api/documents/upload - admin only
router.post('/upload', requireAdmin, upload.single('file'), async (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'No file uploaded.' });

  const { category } = req.body || {};
  const docName = file.originalname;

  // Re-upload of same original name -> bump version
  const existing = (await dataStore.all('documents'))
    .filter((d) => d.name === docName && d.active !== false);
  const version = existing.length ? Math.max(...existing.map((d) => d.version || 1)) + 1 : 1;

  if (existing.length > 0) {
    for (const old of existing) {
      await dataStore.update('documents', old.id, { active: false, supersededBy: 'v' + version });
      await clearChunks(old.id);
    }
  }

  // store raw bytes: local disk in local mode; Cloud Storage bucket in cloud mode
  const safeName = docName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const uniqueName = `${Date.now()}-${safeName}`;
  try {
    const stored = await objectStore.store(file.buffer, uniqueName);
    // logical name shown to users: original file name
  } catch (err) {
    return res.status(500).json({ error: 'Failed to store document: ' + err.message });
  }

  const doc = await dataStore.insert('documents', {
    id: dataStore.uid('doc'),
    name: docName,
    category: category || 'General',
    storedFile: uniqueName,
    sizeBytes: file.size,
    version,
    active: true,
    uploadedBy: req.user.username,
    status: 'processing',
    createdAt: new Date().toISOString(),
  });

  try {
    const storedContent = await objectStore.read(uniqueName);
    const { chunksCreated, pages } = await processDocument(storedContent, docName, {
      id: doc.id,
      name: docName,
      category: doc.category,
      uploadedBy: req.user.username,
    });
    await dataStore.update('documents', doc.id, {
      status: 'ready',
      chunkCount: chunksCreated,
      pages,
      processedAt: new Date().toISOString(),
    });
  } catch (err) {
    await dataStore.update('documents', doc.id, {
      status: 'error',
      error: err.message,
      processedAt: new Date().toISOString(),
    });
  }

  res.status(202).json({
    message: 'Document received and is being processed.',
    document: { id: doc.id, name: docName, version },
  });
});

// GET /api/documents/:id - details
router.get('/:id', requireAuth, async (req, res) => {
  const docs = await dataStore.all('documents');
  const doc = docs.find((d) => d.id === req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  res.json({ document: doc });
});

// GET /api/documents/:id/download - retrieve the original file so a user can
// verify an answer against its source. Active only.
router.get('/:id/download', requireAuth, async (req, res) => {
  const docs = await dataStore.all('documents');
  const doc = docs.find((d) => d.id === req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  if (doc.active === false) return res.status(410).json({ error: 'This document version has been retired.' });
  if (!doc.storedFile) return res.status(404).json({ error: 'No file is stored for this document.' });
  try {
    const buf = await objectStore.read(doc.storedFile);
    const ext = path.extname(doc.name).toLowerCase();
    const type = { '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8' }[ext] || 'application/octet-stream';
    res.setHeader('Content-Type', type);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.name)}"`);
    return res.send(buf);
  } catch (err) {
    console.error('Download error:', err);
    res.status(500).json({ error: 'Could not read the stored file: ' + err.message });
  }
});

// DELETE /api/documents/:id - admin only (soft delete: mark inactive)
router.delete('/:id', requireAdmin, async (req, res) => {
  const docs = await dataStore.all('documents');
  const doc = docs.find((d) => d.id === req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found.' });
  await dataStore.update('documents', doc.id, { active: false, removedAt: new Date().toISOString() });
  await clearChunks(doc.id);
  try {
    await objectStore.delete(doc.storedFile);
  } catch {
    /* ignore — soft delete keeps DB record anyway */
  }
  res.json({ ok: true, message: `Document "${doc.name}" removed from the knowledge base.` });
});

module.exports = router;
