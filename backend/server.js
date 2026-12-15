const path = require('path');
const fs = require('fs');
const express = require('express');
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
// The cors package does not expand wildcards in string entries, so use a
// predicate: echo the origin back if it matches a known host, else block.
function isAllowedOrigin(origin) {
  if (!origin) return true; // same-origin or non-browser clients
  const patterns = [
    /^https:\/\/[a-z0-9-]+\.firebaseapp\.com$/i,
    /^https:\/\/[a-z0-9-]+\.firebase\.com$/i,
    /^https:\/\/[a-z0-9-]+\.web\.app$/i,
    /^https:\/\/[a-z0-9-]+\.onrender\.com$/i,
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i,
  ];
  return patterns.some((re) => re.test(origin));
}

app.use(require('cors')({
  origin: (origin, cb) => cb(null, isAllowedOrigin(origin) ? origin || true : false),
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Session-Token'],
  credentials: true
}));

app.use('/api/auth', authRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/research', researchRoutes);

app.get('/api/settings/ai', requireAuth, async (req, res) => {
  const s = await dataStore.getAiSettings(req.user.id);
  const resolved = resolveLlmConfig(s);
  res.json({ settings: s, defaults: config.llm, resolved: { ...resolved, apiKey: resolved.apiKey ? '********' : '' } });
});

app.post('/api/settings/ai', requireAuth, async (req, res) => {
  const s = await dataStore.saveAiSettings(req.user.id, req.body);
  res.json({ ok: true, settings: s });
});

app.post('/api/settings/ai/test', requireAuth, async (req, res) => {
  const body = { ...req.body };
  if (body.apiKey === '********') { const s = await dataStore.getAiSettings(req.user.id); body.apiKey = s ? s.apiKey : ''; }
  const result = await testConnection(body);
  res.json(result);
});

app.get('/api/health', async (req, res) => {
  const docs = await dataStore.all('documents');
  res.json({ ok: true, cloud: config.cloud, llmEnabled: Boolean(config.llm.apiKey), model: config.llm.model, documents: docs.filter((d) => d.active !== false).length });
});

const frontendDir = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendDir));
app.get(/^\/(?!api\/).*/, (req, res) => { const idx = path.join(frontendDir, 'index.html'); if (fs.existsSync(idx)) return res.sendFile(idx); res.send('Frontend not found.'); });
app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found.' }));
app.use((err, req, res, next) => { console.error('Unhandled error:', err); res.status(500).json({ error: 'Internal server error: ' + err.message }); });

const config = require('./config');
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
      console.log('Default logins: admin / admin123, employee / employee123\n');
    });
  } catch (err) { console.error('CRITICAL: App failed to start:', err); process.exit(1); }
}
start();
