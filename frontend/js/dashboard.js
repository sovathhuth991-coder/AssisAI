/**
 * Dashboard: overview of documents, system status, and AI-model setup.
 */
(function dashboard() {
  const main = document.getElementById('mainPage');
  const user = API.user();

  main.innerHTML = `
    <div class="page-head">
      <h1>Dashboard</h1>
      <p class="lede">
        An overview of the company knowledge base and the assistant's status.
        ${user.role === 'admin'
          ? 'As an administrator you can upload, update, and remove documents.'
          : 'Ask questions about any company policy, procedure, or FAQ.'}
      </p>
    </div>

    <div class="panel" id="statusPanel">
      <div class="panel-title">System status</div>
      <div id="statusBody" class="typing">Checking…</div>
    </div>

    <div class="panel">
      <div class="panel-title">Documents in the knowledge base</div>
      <div id="docSummary" class="typing">Loading…</div>
    </div>

    <div class="panel" id="aiPanel">
      <div class="panel-title">AI model</div>
      <div id="aiBody"></div>
    </div>

    <div class="chat-suggestions" style="margin-top:0.25rem;">
      <a class="btn btn-seal" href="chat.html">Ask a question</a>
      <a class="btn btn-ghost" href="documents.html">Browse documents</a>
      <a class="btn btn-ghost" href="feedback.html">View feedback</a>
    </div>
  `;

  // ---- System status + document summary ----
  Promise.all([API.get('/api/health'), API.get('/api/documents')])
    .then(([health, docs]) => {
      const statusBody = document.getElementById('statusBody');
      const lines = [];
      if (health.llmEnabled) {
        lines.push(`<span class="badge ok">AI model connected</span> &nbsp; ${esc(health.model || 'configured model')}`);
      } else {
        lines.push(
          `<span class="badge processing">AI model not configured</span> &nbsp; Answers currently use keyword extraction. Set a model below for full AI generation.`
        );
      }
      statusBody.innerHTML = lines.join('<br />');

      const active = docs.documents.filter((d) => d.active);
      const errors = docs.documents.filter((d) => d.status === 'error');
      const totalChunks = active.reduce((s, d) => s + (d.chunkCount || 0), 0);

      const docSummary = document.getElementById('docSummary');
      if (active.length === 0) {
        docSummary.innerHTML =
          '<div class="empty"><div><strong>No documents uploaded yet.</strong><div class="empty-hint">' +
          (user.role === 'admin'
            ? 'Upload your first company document to build the knowledge base.'
            : 'Ask an administrator to upload company documents.') +
          '</div></div></div>';
      } else {
        let html = `<p>${active.length} active document${active.length > 1 ? 's' : ''} · ${totalChunks} searchable sections</p>`;
        if (errors.length) {
          html += `<p class="notice error" style="margin-top:0.75rem;">${errors.length} document(s) failed to process. Check the Documents page for details.</p>`;
        }
        docSummary.innerHTML = html;
      }
    })
    .catch((err) => {
      document.getElementById('statusBody').innerHTML =
        '<span class="badge error">Unable to reach the server</span> &nbsp; ' + esc(err.message);
    });

  // ---- AI model setup ----
  renderAiPanel();
})();

/**
 * Render the AI-model setup panel. Loads the current per-user settings,
 * offers provider presets, a test-connection button, and save.
 */
function renderAiPanel() {
  const aiBody = document.getElementById('aiBody');
  if (!aiBody) return;

  const presets = [
    { label: 'OpenAI (GPT-4o mini)', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', needsKey: true },
    { label: 'Groq (free)', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.1-8b-instant', needsKey: true },
    { label: 'OpenRouter (free models)', baseUrl: 'https://openrouter.ai/api/v1', model: 'meta-llama/llama-3.1-8b-instruct', needsKey: true },
    { label: 'Ollama (local)', baseUrl: 'http://localhost:11434/v1', model: 'llama3.1', needsKey: false },
  ];

  aiBody.innerHTML = `
    <p class="lede" style="margin:0 0 0.75rem;">
      Connect a model to turn keyword-extracted answers into full AI-generated responses.
      This is saved for <strong>${esc((API.user() || {}).username || 'you')}</strong>.
    </p>
    <div class="ai-setup">
      <label class="field">
        <span>Provider preset</span>
        <select id="aiPreset">
          <option value="">Custom / keep current</option>
          ${presets.map((p, i) => `<option value="${i}">${esc(p.label)}</option>`).join('')}
        </select>
      </label>
      <label class="field">
        <span>Base URL</span>
        <input id="aiBaseUrl" type="text" placeholder="https://api.openai.com/v1" autocomplete="off" />
      </label>
      <label class="field">
        <span>Model</span>
        <input id="aiModel" type="text" placeholder="gpt-4o-mini" autocomplete="off" />
      </label>
      <label class="field">
        <span>API key ${'<span class="hint">(optional for local models)</span>'}</span>
        <input id="aiKey" type="password" placeholder="sk-…" autocomplete="off" />
        <span class="hint">Kept on the server, never sent to the browser again. Leave blank to use the server default.</span>
      </label>
      <label class="field">
        <span>Temperature <span class="hint" id="aiTempVal">0.1</span></span>
        <input id="aiTemp" type="number" step="0.1" min="0" max="2" value="0.1" />
      </label>
      <div class="ai-actions">
        <button id="aiTest" class="btn btn-ghost">Test connection</button>
        <button id="aiSave" class="btn btn-seal">Save AI settings</button>
      </div>
      <div id="aiMsg"></div>
    </div>
  `;

  const $ = (id) => document.getElementById(id);
  const presetSel = $('aiPreset');
  const baseUrlEl = $('aiBaseUrl');
  const modelEl = $('aiModel');
  const keyEl = $('aiKey');
  const tempEl = $('aiTemp');
  const tempVal = $('aiTempVal');
  const msg = $('aiMsg');

  tempEl.addEventListener('input', () => { tempVal.textContent = tempEl.value; });

  presetSel.addEventListener('change', () => {
    const i = presetSel.value;
    if (i === '') return;
    const p = presets[i];
    baseUrlEl.value = p.baseUrl;
    modelEl.value = p.model;
    keyEl.value = '';
    if (!p.needsKey) keyEl.placeholder = '(not needed)';
  });

  function collect() {
    return {
      baseUrl: baseUrlEl.value.trim(),
      model: modelEl.value.trim(),
      apiKey: keyEl.value.trim(),
      temperature: parseFloat(tempEl.value) || 0.1,
    };
  }

  $('aiTest').addEventListener('click', async () => {
    msg.innerHTML = '<div class="typing">Testing…</div>';
    try {
      const r = await API.post('/api/settings/ai/test', collect());
      msg.innerHTML = r.ok
        ? `<div class="notice ok">Connected. ${esc(r.message || '')}</div>`
        : `<div class="notice error">${esc(r.message || 'Connection failed.')}</div>`;
    } catch (e) {
      msg.innerHTML = `<div class="notice error">${esc(e.message || 'Test request failed.')}</div>`;
    }
  });

  $('aiSave').addEventListener('click', async () => {
    const s = collect();
    if (!s.baseUrl) {
      msg.innerHTML = '<div class="notice error">Enter a base URL (or pick a preset) before saving.</div>';
      return;
    }
    $('aiSave').disabled = true;
    try {
      const r = await API.post('/api/settings/ai', s);
      msg.innerHTML = '<div class="notice ok">AI settings saved. Try a question on the chat page.</div>';
      keyEl.value = ''; // don't linger the key in the field
      refreshStatusBadge();
    } catch (e) {
      msg.innerHTML = `<div class="notice error">${esc(e.message || 'Could not save settings.')}</div>`;
    } finally {
      $('aiSave').disabled = false;
    }
  });

  // Load current settings (mask the key; empty field means "use server default").
  API.get('/api/settings/ai')
    .then((r) => {
      const s = r.settings || {};
      const d = r.defaults || {};
      if (s.baseUrl) baseUrlEl.value = s.baseUrl;
      if (s.model) modelEl.value = s.model;
      if (s.apiKey) keyEl.value = ''; // presence known; user re-enters if changing
      if (s.temperature !== undefined) { tempEl.value = s.temperature; tempVal.textContent = s.temperature; }
      const hasUserCfg = s.baseUrl || s.apiKey;
      const line = document.createElement('div');
      line.className = 'ai-current';
      line.innerHTML = hasUserCfg
        ? `<span class="badge ok">Personal AI configured</span> &nbsp; ${esc(s.model || d.model || '')}`
        : `<span class="badge ${d.apiKey ? 'ok' : 'processing'}">Using ${d.apiKey ? 'server default' : 'keyword extraction'}</span>`;
      msg.appendChild(line);
    })
    .catch(() => { /* ignore; user can still configure manually */ });
}

/** Refresh the top "System status" badge to reflect a freshly-saved AI config. */
function refreshStatusBadge() {
  API.get('/api/settings/ai')
    .then((r) => {
      const body = document.getElementById('statusBody');
      if (!body) return;
      const s = r.settings || {};
      const d = r.defaults || {};
      const activeUrl = s.baseUrl || d.baseUrl;
      const activeKey = s.apiKey || d.apiKey;
      const activeModel = s.model || d.model;
      body.innerHTML = activeKey || activeUrl
        ? `<span class="badge ok">AI model configured</span> &nbsp; ${esc(activeModel || 'custom model')}`
        : `<span class="badge processing">AI model not configured</span> &nbsp; Answers use keyword extraction.`;
    })
    .catch(() => { /* leave as-is */ });
}
