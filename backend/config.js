/**
 * Central configuration.
 *
 * Reads an optional .env file from the project root (simple key=value parser,
 * no dependencies). Real environment variables always win over .env.
 *
 * LLM settings (defaults — can be overridden at runtime via the Settings page,
 * which stores them in the database so each user can bring their own API
 * or local AI):
 *   LLM_API_KEY, LLM_BASE_URL, LLM_MODEL
 *
 * Cloud mode:
 *   CLOUD=true            - use Firestore + GCS instead of local JSON files/disk
 *   GCS_BUCKET            - bucket name for uploaded documents
 *   FIRESTORE_PROJECT     - Firestore project id
 *   CLOUDRUN_SERVICE_ID   - (informational, used in docs)
 */
const fs = require('fs');
const path = require('path');

function loadEnvFile() {
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const [, key, rawValue] = m;
    if (process.env[key] !== undefined) continue; // real env wins
    const value = rawValue.replace(/^["']|["']$/g, '');
    process.env[key] = value;
  }
}

loadEnvFile();

const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  cloud: process.env.CLOUD === 'true',
  gcsBucket: process.env.GCS_BUCKET || '',
  firestoreProject: process.env.FIRESTORE_PROJECT || process.env.GCLOUD_PROJECT || '',
  uploadsDir: path.join(__dirname, '..', 'uploads', 'company-documents'),
  sampleDocsDir: path.join(__dirname, '..', 'uploads', 'sample-documents'),
  llm: {
    apiKey: process.env.LLM_API_KEY || '',
    baseUrl: (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    model: process.env.LLM_MODEL || 'gpt-4o-mini',
    temperature: 0.1,
    maxTokens: 1024,
  },
  embedding: {
    baseUrl: process.env.EMBEDDING_BASE_URL ? process.env.EMBEDDING_BASE_URL.replace(/\/+$/, '') : '',
    apiKey: process.env.EMBEDDING_API_KEY || process.env.LLM_API_KEY || '',
    model: process.env.EMBEDDING_MODEL || 'text-embedding-3-small',
  },
  search: {
    topK: 4,
    minScore: 0.05,
  },
  chunker: {
    maxWords: 350,
    overlapWords: 40,
  },
};

module.exports = config;
