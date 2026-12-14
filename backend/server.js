/**
 * AssisAI — backend server.
 * Serves the frontend static files and the /api routes.
 */
const path = require('path');
const fs = require('fs');
const express = require('express');

const config = require('./config');
const dataStore = require('./dataStore');
const { testConnection, resolveLlmConfig } = require('./services/aiService');
const { requireAuth } = require('./middleware/authentication');

const authRoutes = require('./routes/authRoutes');
const documentRoutes = require('./routes/documentRoutes');
const chatRoutes = require('./routes/chatRoutes');
const feedbackRoutes = require('./routes/feedbackRoutes');
const researchRoutes = require('./routes/researchRoutes');

const app = express();
app.use(express.json({ limit: '2mb' }));

// --- API routes ---
app.use('/api/auth', authRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/research', researchRoutes);

// AI settings (bring-your-own API / local AI)
app.get('/api/settings/ai', requireAuth, async (req, res) => {
  const s = await dataStore.getAiSettings(req.user.id);
  const resolved = resolveLlmConfig(s);
  res.json({
    settings: s,
    defaults: config.llm,
    resolved: { ...resolved, apiKey: resolved.apiKey ? '********' : '' },
  });
});

app.post('/api/settings/ai', requireAuth, async (req, res) => {
  const s = await dataStore.saveAiSettings(req.user.id, req.body);
  res.json({ ok: true, settings: s });
});

app.post('/api/settings/ai/test', requireAuth, async (req, res) => {
  // if apiKey is "********", use the existing saved key
  const body = { ...req.body };
  if (body.apiKey === '********') {
    const s = await dataStore.getAiSettings(req.user.id);
    body.apiKey = s ? s.apiKey : '';
  }
  const result = await testConnection(body);
  res.json(result);
});

// Health / status endpoint
app.get('/api/health', async (req, res) => {
  const docs = await dataStore.all('documents');
  res.json({
    ok: true,
    cloud: config.cloud,
    llmEnabled: Boolean(config.llm.apiKey),
    model: config.llm.model,
    documents: docs.filter((d) => d.active !== false).length,
  });
});

// --- Frontend hosting ---
const frontendDir = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendDir));

// SPA-ish fallback
app.get(/^\/(?!api\/).*/, (req, res) => {
  const idx = path.join(frontendDir, 'index.html');
  if (fs.existsSync(idx)) return res.sendFile(idx);
  res.send('Frontend not found. Please build the frontend folder.');
});

// 404 for unknown API routes
app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found.' }));

// Error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error: ' + err.message });
});

// Start-up sequence: init database -> seed users -> listen
async function start() {
  try {
    const adapter = await dataStore.init();
    const users = await dataStore.seedUsers();
    console.log(`[db] mode: ${adapter.name} — seeded: ${users.length} users`);

    const llm = config.llm;
    const llmMode = llm.apiKey ? `LLM enabled: ${llm.baseUrl} / ${llm.model}` : 'LLM offline — running in keyword-extraction fallback mode';
    console.log(`[llm] ${llmMode}`);

    app.listen(config.port, () => {
      console.log(`\nAssisAI running at http://localhost:${config.port}`);
      console.log('Default logins (admin / admin123, employee / employee123)\n');
    });
  } catch (err) {
    console.error('CRITICAL: App failed to start:', err);
    process.exit(1);
  }
}

start();
