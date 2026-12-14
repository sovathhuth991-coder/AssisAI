/**
 * Search service for the document knowledge base.
 *
 * Primary strategy: TF-IDF cosine similarity — no external dependency, works
 * offline, and is surprisingly effective for factual company-doc questions.
 *
 * Optional strategy: if an OpenAI-compatible embeddings endpoint is
 * configured (EMBEDDING_BASE_URL + EMBEDDING_API_KEY), chunks are embedded
 * at processing time and cosine similarity is run over vectors instead.
 */
const config = require('../config');

const STOP_WORDS = new Set(
  (
    'the a an and or but if then else when while of in on at by for to with without ' +
    'is are was were be been being do does did can could should would may might will ' +
    'i you he she it we they me him her us them my your his its our their what which ' +
    'who whom how why this that these those not no nor so as from have has had get got ' +
    'about into over under again further once here there all any both each few more ' +
    'most other some such than too very just own same s t don now'
  ).split(/\s+/)
);

function tokenize(text) {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

/**
 * Build a TF-IDF index over chunks.
 * @param {Array} chunks - array of {id, text, ...}
 * @returns {{idf: Map<string, number>, vectors: Map<string, Map<string, number>>, norm: Map<string, number>}}
 */
function buildIndex(chunks) {
  const df = new Map(); // term -> number of chunks containing it
  const tfByChunk = new Map(); // chunkId -> Map(term -> tf)

  for (const chunk of chunks) {
    const terms = tokenize(chunk.text);
    const tf = new Map();
    for (const t of terms) tf.set(t, (tf.get(t) || 0) + 1);
    tfByChunk.set(chunk.id, tf);
    for (const t of new Set(terms)) {
      df.set(t, (df.get(t) || 0) + 1);
    }
  }

  const n = Math.max(chunks.length, 1);
  const idf = new Map();
  for (const [term, d] of df) {
    idf.set(term, Math.log((n + 1) / (d + 1)) + 1);
  }

  const vectors = new Map();
  const norm = new Map();
  for (const [chunkId, tf] of tfByChunk) {
    const vec = new Map();
    let sumSq = 0;
    for (const [term, f] of tf) {
      const w = f * (idf.get(term) || 0);
      vec.set(term, w);
      sumSq += w * w;
    }
    vectors.set(chunkId, vec);
    norm.set(chunkId, Math.sqrt(sumSq) || 1);
  }

  return { idf, vectors, norm };
}

function cosineSimilarity(queryVec, queryNorm, chunkVec, chunkNorm) {
  let dot = 0;
  const [small, big] = chunkVec.size < queryVec.size ? [chunkVec, queryVec] : [queryVec, chunkVec];
  for (const [term, w] of small) {
    const w2 = big.get(term);
    if (w2) dot += w * w2;
  }
  return dot / (queryNorm * chunkNorm);
}

/**
 * Search chunks for a query.
 * @returns {Array<{chunk, score}>} sorted desc by score
 */
function search(chunks, index, query, topK = config.search.topK) {
  const qTokens = tokenize(query);
  const qVec = new Map();
  for (const t of qTokens) qVec.set(t, (qVec.get(t) || 0) + 1);
  let qNorm = 0;
  for (const [t, f] of qVec) {
    const w = f * (index.idf.get(t) || 0);
    qVec.set(t, w);
    qNorm += w * w;
  }
  qNorm = Math.sqrt(qNorm) || 1;

  const results = [];
  for (const chunk of chunks) {
    const vec = index.vectors.get(chunk.id);
    if (!vec) continue;
    const score = cosineSimilarity(qVec, qNorm, vec, index.norm.get(chunk.id) || 1);
    if (score >= config.search.minScore) {
      results.push({ chunk, score });
    }
  }
  results.sort((a, b) => b.score - a.score);
  return results.slice(0, topK);
}

/**
 * Optional: fetch an embedding from an OpenAI-compatible /embeddings endpoint.
 * Returns null if not configured or on any error (callers fall back to TF-IDF).
 */
async function fetchEmbedding(text) {
  const { baseUrl, apiKey, model } = config.embedding;
  if (!baseUrl || !apiKey) return null;
  try {
    const res = await fetch(`${baseUrl}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model, input: text.slice(0, 8000) }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.data?.[0]?.embedding || null;
  } catch {
    return null;
  }
}

module.exports = { buildIndex, search, fetchEmbedding, tokenize };
