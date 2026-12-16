/**
 * AI service: generates grounded answers using retrieved document chunks.
 * Works with any OpenAI-compatible chat-completions endpoint:
 *   - OpenAI, OpenRouter (free LLM API), Groq, Together, local Ollama, etc.
 *
 * Configuration comes from two places, in priority order:
 *   1. Per-user AI settings (the Settings page — bring your own API or local AI)
 *   2. Server-wide .env defaults: LLM_API_KEY, LLM_BASE_URL, LLM_MODEL
 *
 * If no usable endpoint is configured, falls back to a keyword-based
 * extraction mode so the app still demonstrates the workflow end-to-end.
 */
const config = require('../config');
const { tokenize } = require('./searchService');

/**
 * Merge per-user AI settings over the server defaults.
 * @param {object|null} aiSettings - {apiKey, baseUrl, model, temperature} from the database
 * @returns {{apiKey, baseUrl, model, temperature, source: string}}
 */
function resolveLlmConfig(aiSettings) {
  const env = config.llm;
  const s = aiSettings || {};
  const baseUrl = (s.baseUrl || env.baseUrl || '').replace(/\/+$/, '');
  const apiKey = s.apiKey || env.apiKey || '';
  const model = s.model || env.model || '';
  const temperature = s.temperature !== undefined ? s.temperature : env.temperature;
  const source = s.baseUrl || s.apiKey ? 'user settings' : '.env defaults';
  return { apiKey, baseUrl, model, temperature, source };
}

/**
 * Verify that an AI endpoint works: send a 1-token chat completion.
 * Used by the Settings page's "Test connection" button.
 * @param {{apiKey?: string, baseUrl?: string, model?: string}} settings - settings to test (already merged or raw)
 * @returns {Promise<{ok: boolean, message: string, model?: string, latencyMs?: number}>}
 */
async function testConnection(settings) {
  const env = config.llm;
  const baseUrl = (settings.baseUrl || env.baseUrl || '').replace(/\/+$/, '');
  const apiKey = settings.apiKey || env.apiKey || '';
  const model = settings.model || env.model || '';

  if (!baseUrl) {
    return { ok: false, message: 'No base URL set. Add your provider URL (e.g. http://localhost:11434/v1 for local Ollama).' };
  }

  const body = JSON.stringify({
    model,
    messages: [{ role: 'user', content: 'Say "pong".' }],
    max_tokens: 5,
    temperature: 0,
  });
  const started = Date.now();
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body,
      signal: AbortSignal.timeout ? AbortSignal.timeout(30000) : undefined,
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const hint =
        res.status === 401 || res.status === 403
          ? ' The API key was rejected — check it, or leave it empty for providers that need no key.'
          : res.status === 404
            ? ' The endpoint or model name was not found — check the model name.'
            : '';
      return { ok: false, message: `HTTP ${res.status}${hint} ${errText.slice(0, 200)}`, latencyMs };
    }
    const data = await res.json();
    const reply = data.choices?.[0]?.message?.content?.trim() || '';
    return {
      ok: true,
      message: `Connected. Model responded in ${latencyMs}ms${reply ? `: "${reply.slice(0, 60)}"` : '.'}`,
      latencyMs,
    };
  } catch (err) {
    return {
      ok: false,
      message:
        `Could not reach ${baseUrl} — ${err.message}. ` +
        (baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1')
          ? 'If this is a local AI (Ollama, LM Studio, ...), it only works from machines where it is running.'
          : 'Check that the URL is reachable from this server and that the service is running.'),
    };
  }
}

/**
 * Decide whether to attempt an LLM call for this user/config.
 *
 * The default base URL (OpenAI) is NOT a usable endpoint on its own:
 * with no API key it would always fail and get mislabeled as an
 * "AI error" even though nothing is actually configured. So:
 *   - key present            -> attempt LLM
 *   - keyless custom endpoint -> attempt LLM (e.g. local Ollama)
 *   - default URL, no key     -> clean keyword mode (no fake error)
 */
function llmUsable(cfg) {
  if (!cfg.baseUrl) return false;
  if (cfg.apiKey) return true;
  return cfg.baseUrl !== 'https://api.openai.com/v1';
}

function normalize(token) {
  // crude singular/plural fold so "meals" matches "meal"
  if (token.length > 3 && token.endsWith('s')) return token.slice(0, -1);
  return token;
}

function buildSystemPrompt() {
  return [
    'You are a precise AI business document assistant for a company.',
    'You answer employee questions ONLY using the provided company document excerpts.',
    'Rules:',
    '1. Base every answer on the excerpts below. Do not invent company policies, numbers, or rules.',
    '2. If the answer is not in the excerpts, say exactly: "I could not find this information in the available company documents. Please contact the appropriate department for confirmation."',
    '3. Cite your sources at the end using the format: "Source: <document name> - <section>".',
    '4. Be concise: 2-5 sentences unless the question requires detail.',
    '5. If the question is unclear, state what you understood and ask one clarifying question.',
  ].join('\n');
}

function buildContext(chunks) {
  return chunks
    .map((r) => {
      const c = r.chunk;
      return `--- Excerpt [${c.docName} :: ${c.section}] ---\n${c.text}`;
    })
    .join('\n\n');
}

async function callOpenAICompatible(messages, maxTokensOverride, llmCfg) {
  const cfg = llmCfg || resolveLlmConfig(null);
  const { apiKey, baseUrl, model, temperature } = cfg;
  const maxTokens = config.llm.maxTokens;
  if (!apiKey || !baseUrl) throw new Error('No usable AI endpoint configured (set a base URL and key in Settings or .env).');

  const body = JSON.stringify({
    model,
    messages,
    temperature,
    max_tokens: maxTokensOverride || maxTokens,
  });

  // Retry transient provider errors (rate limits / 503s / 5xx) with backoff,
  // so a short "no providers available" window doesn't break the demo.
  const attempts = 3;
  const delays = [3000, 8000, 15000];
  let lastError = null;

  for (let i = 0; i < attempts; i++) {
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body,
      // Local models can be slow; allow up to 2 minutes per attempt.
      signal: AbortSignal.timeout ? AbortSignal.timeout(120000) : undefined,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      lastError = new Error(`LLM API error ${res.status}: ${errText.slice(0, 500)}`);
      const isTransient = res.status === 429 || res.status === 503 || res.status >= 500;
      if (isTransient && i < attempts - 1) {
        console.warn(`[llm] transient ${res.status}, retrying in ${delays[i]}ms...`);
        await new Promise((r) => setTimeout(r, delays[i]));
        continue;
      }
      throw lastError;
    }

    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || '';
  }
  throw lastError;
}

/**
 * Offline fallback: extract the most relevant sentences from top chunks
 * and present them as a "documented" answer. Clearly labeled so users
 * understand it is not a full LLM generation.
 */
/**
 * Split text into sentences without breaking on decimal numbers
 * ("1.5 times" must stay one sentence).
 */
function splitSentences(text) {
  const map = new Map();
  let n = 0;
  const protectedText = (text || '').replace(/\d+(?:\.\d+)+/g, (m) => {
    const token = `\u0001${n++}\u0001`;
    map.set(token, m);
    return token;
  });
  const parts = protectedText.match(/[^.!?]+[.!?]+/g) || [protectedText];
  return parts
    .map((p) => p.replace(/\u0001(\d+)\u0001/g, (_, i) => map.get('\u0001' + i + '\u0001') || ''))
    .map((p) => p.trim())
    .filter((p) => p.length > 3);
}

function extractAnswer(question, results) {
  const qTokens = tokenize(question || '')
    .map(normalize)
    .filter((t) => t.length > 2);

  const scored = [];
  for (const r of results) {
    const sentences = splitSentences(r.chunk.text);
    for (const s of sentences) {
      const sTokens = new Set(
        tokenize(s)
          .map(normalize)
      );
      let hits = 0;
      for (const qt of qTokens) if (sTokens.has(qt)) hits++;
      scored.push({ sentence: s.trim(), hits, score: r.score, chunk: r.chunk });
    }
  }
  scored.sort((a, b) => b.hits - a.hits || b.score - a.score);

  // Relevance gate: unless the top sentences actually match enough of the
  // question's content words, treat it as "not found" rather than surfacing
  // an unrelated sentence.
  const minHits = Math.max(2, Math.ceil(qTokens.length * 0.4));
  const top = scored.filter((s) => s.hits >= minHits).slice(0, 4);

  if (top.length === 0) {
    return {
      answer:
        "I could not find this information in the available company documents. Please contact the appropriate department for confirmation.",
      sources: [],
      mode: 'not_found',
    };
  }

  const sources = [...new Set(top.map((s) => s.chunk))];
  const sourcesList = sources
    .map((c) => `Source: ${c.docName} - ${c.section}`)
    .join('\n');

  return {
    answer:
      `Based on the company documents:\n\n${top.map((t) => t.sentence).join('\n')}\n\n${sourcesList}`,
    sources: top.map((t) => ({ docName: t.chunk.docName, section: t.chunk.section, text: t.sentence })),
    mode: 'extracted',
  };
}

/**
 * @param {string} question
 * @param {Array} results - search results [{chunk, score}]
 * @returns {Promise<{answer: string, sources: Array, mode: string}>}
 */
async function answerQuestion(question, results, aiSettings = null) {
  if (!results || results.length === 0) {
    return {
      answer:
        "I could not find this information in the available company documents. Please contact the appropriate department for confirmation.",
      sources: [],
      mode: 'not_found',
    };
  }

  const llmCfg = resolveLlmConfig(aiSettings);
  if (!llmUsable(llmCfg)) {
    // Clean keyword mode — nothing was configured, so there is no error.
    return extractAnswer(question, results);
  }

  const messages = [
    { role: 'system', content: buildSystemPrompt() },
    {
      role: 'user',
      content:
        `Company document excerpts:\n${buildContext(results)}\n\nEmployee question: "${question}"\n\n` +
        'Answer the question using only the excerpts above, and end with the source citation(s).',
    },
  ];

  try {
    const answer = await callOpenAICompatible(messages, null, llmCfg);
    if (!answer) throw new Error('Empty response from LLM');
    const sources = results.map((r) => ({
      docName: r.chunk.docName,
      section: r.chunk.section,
      excerpt: r.chunk.text.slice(0, 400),
    }));
    return { answer, sources, mode: 'llm' };
  } catch (err) {
    const fallback = extractAnswer(question, results);
    fallback.mode = 'extracted_llm_error';
    fallback.llmError = err.message;
    return fallback;
  }
}

async function researchTopic(topic, results, scope = {}, aiSettings = null) {
  if (!results || results.length === 0) {
    return {
      report:
        "No relevant information was found in the available company documents for this topic. " +
        'The research brief below lists what was checked and where the gaps are.',
      sources: [],
      mode: 'not_found',
      topic,
    };
  }

  const llmCfg = resolveLlmConfig(aiSettings);
  if (!llmUsable(llmCfg)) {
    // Clean keyword mode — nothing was configured, so there is no error.
    return extractResearch(topic, results, scope);
  }

  const scopeNote = scope.docName
    ? `Scope: use ONLY excerpts from the document "${scope.docName}". `
    : '';
  const messages = [
    {
      role: 'system',
      content:
        'You are a research assistant for a company knowledge base. ' +
        'You produce structured research briefings strictly from the provided document excerpts. ' +
        'Never invent policies, figures, or rules. If something is not covered, list it under Gaps. ' +
        'Write in markdown using exactly these headings: "## Summary", "## Key findings", ' +
        '"## Details by section", "## Gaps and unverified". Keep the briefing under 400 words. ' +
        'Under "## Key findings" use a markdown bullet list. Each bullet must end with its source in the form " (Source: Doc - Section)".',
    },
    {
      role: 'user',
      content:
        `${scopeNote}Company document excerpts:\n${buildContext(results)}\n\n` +
        `Research topic: "${topic}"\n\n` +
        'Write the research briefing now, following the required structure.',
    },
  ];

  try {
    const report = await callOpenAICompatible(messages, 1800, llmCfg);
    if (!report) throw new Error('Empty response from LLM');
    const sources = results.map((r) => ({
      docName: r.chunk.docName,
      section: r.chunk.section,
      excerpt: r.chunk.text.slice(0, 400),
    }));
    return { report, sources, mode: 'llm', topic };
  } catch (err) {
    const fallback = extractResearch(topic, results, scope);
    fallback.mode = 'extracted_llm_error';
    fallback.llmError = err.message;
    return fallback;
  }
}

/**
 * Offline research fallback: group the best-matching sentences per section
 * into a structured brief. Mirrors the research output shape without an LLM.
 */
function extractResearch(topic, results, scope) {
  const topicTokens = tokenize(topic || '')
    .map(normalize)
    .filter((t) => t.length > 2);

  const bySection = new Map();
  for (const r of results) {
    for (const s of splitSentences(r.chunk.text)) {
      const sTokens = new Set(tokenize(s).map(normalize));
      let hits = 0;
      for (const t of topicTokens) if (sTokens.has(t)) hits++;
      if (hits === 0) continue;
      const key = `${r.chunk.docName} :: ${r.chunk.section}`;
      if (!bySection.has(key)) bySection.set(key, []);
      const list = bySection.get(key);
      if (!list.some((e) => e.sentence === s)) {
        list.push({ sentence: s, hits, score: r.score });
      }
    }
  }

  const minHits = Math.max(1, Math.ceil(topicTokens.length * 0.3));
  const relevant = [...bySection.entries()].filter(([, list]) => list.some((e) => e.hits >= minHits));

  const sources = [...new Set(results.map((r) => r.chunk))];
  const sourceLines = sources.map((c) => `Source: ${c.docName} - ${c.section}`).join('\n');

  if (relevant.length === 0) {
    return {
      report:
        `## Summary\nNo relevant information was found in the available company documents for "${topic}".\n\n` +
        `## Gaps and unverified\nThe topic is not covered by the current knowledge base. Ask the administrator to upload the relevant document.\n\n${sourceLines}`,
      sources: [],
      mode: 'not_found',
      topic,
    };
  }

  const findings = [];
  let details = '';
  for (const [key, list] of relevant) {
    const [docName, section] = key.split(' :: ');
    const top = list.sort((a, b) => b.hits - a.hits || b.score - a.score).slice(0, 3);
    for (const e of top) {
      findings.push(`- ${e.sentence} (Source: ${docName} - ${section})`);
    }
    details += `\n**${docName} · ${section}**\n${top.map((e) => e.sentence).join('\n')}\n`;
  }

  const report =
    `## Summary\n${scope.docName ? `Briefing scoped to "${scope.docName}". ` : ''}` +
    `The company documents contain ${findings.length} relevant point${findings.length > 1 ? 's' : ''} about "${topic}".\n\n` +
    `## Key findings\n${findings.join('\n')}\n\n` +
    `## Details by section\n${details.trim()}\n\n` +
    `## Gaps and unverified\nItems not covered above are not in the available documents; verify with the responsible department.\n\n${sourceLines}`;

  return {
    report,
    sources: findings.map((f) => {
      const m = f.match(/Source: (.+)$/);
      const [docName, section] = m ? m[1].split(' - ') : ['', ''];
      return { docName, section, excerpt: f.replace(/^\- /, '') };
    }),
    mode: 'extracted',
    topic,
  };
}

module.exports = {
  answerQuestion,
  researchTopic,
  testConnection,
  resolveLlmConfig,
  config,
};
