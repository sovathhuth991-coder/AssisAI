/**
 * Research: structured briefings on a topic across the knowledge base,
 * optionally scoped to a single document.
 */
(function research() {
  const main = document.getElementById('mainPage');

  // Minimal, safe markdown rendering: headings, bullets, bold.
  // Escape first, then apply markup — so user/LLM content can't inject HTML.
  function renderMarkdown(src) {
    const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let inList = false;
    for (let line of lines) {
      line = line.trim();
      let html = esc(line);
      html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

      if (/^#{1,4}\s/.test(line)) {
        if (inList) { out.push('</ul>'); inList = false; }
        const level = line.match(/^#{1,4}/)[0].length;
        const tag = level <= 2 ? 'h2' : 'h3';
        html = `<${tag}>${html.replace(/^#{1,4}\s*/, '')}</${tag}>`;
      } else if (/^\s*[-*]\s+/.test(line)) {
        if (!inList) { out.push('<ul class="report-list">'); inList = true; }
        html = `<li>${html.replace(/^\s*[-*]\s+/, '')}</li>`;
        continue;
      } else if (line === '') {
        if (inList) { out.push('</ul>'); inList = false; }
        out.push('');
        continue;
      } else {
        if (inList) { out.push('</ul>'); inList = false; }
      }
      if (line) out.push(`<div class="report-line">${html}</div>`);
    }
    if (inList) out.push('</ul>');
    return out.join('\n');
  }

  main.innerHTML = `
    <div class="page-head">
      <h1>Research</h1>
      <p class="lede">
        Produce a structured research briefing on any topic across the company
        knowledge base. You can focus it on a single document, or search them all.
      </p>
    </div>

    <div class="panel">
      <div class="panel-title">Run a research</div>
      <form id="researchForm">
        <label class="field">
          Topic
          <input type="text" id="topic" placeholder="e.g. Leave entitlements and how they are requested" required autofocus />
        </label>
        <div style="display:flex; gap:0.75rem; flex-wrap:wrap; align-items:center;">
          <label class="field" style="flex:1; min-width:220px; margin-bottom:0.25rem;">
            Focus on document (optional)
            <select id="docScope">
              <option value="">All documents</option>
            </select>
          </label>
          <button type="submit" class="btn btn-seal" id="researchBtn" style="margin-top:0.5rem;">Research</button>
        </div>
      </form>
      <div id="researchStatus"></div>
    </div>

    <div class="panel" id="reportPanel" style="display:none;">
      <div class="panel-title" id="reportTitle"></div>
      <div id="reportBody"></div>
      <div id="reportSources"></div>
      <div class="msg-actions" style="margin-top:0.75rem;">
        <button data-fb="correct">Useful</button>
        <button data-fb="incorrect">Not accurate</button>
        <button data-fb="missing_info">Covers too little</button>
      </div>
    </div>
  `;

  const form = document.getElementById('researchForm');
  const topicInput = document.getElementById('topic');
  const docScope = document.getElementById('docScope');
  const btn = document.getElementById('researchBtn');
  const status = document.getElementById('researchStatus');
  const reportPanel = document.getElementById('reportPanel');
  const reportTitle = document.getElementById('reportTitle');
  const reportBody = document.getElementById('reportBody');
  const reportSources = document.getElementById('reportSources');

  // populate the document scope dropdown
  API.get('/api/documents')
    .then(({ documents }) => {
      const active = documents.filter((d) => d.active);
      docScope.innerHTML =
        '<option value="">All documents</option>' +
        active.map((d) => `<option value="${esc(d.name)}">${esc(d.name)} (v${d.version})</option>`).join('');
    })
    .catch(() => {});

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const topic = topicInput.value.trim();
    if (!topic) return;

    btn.disabled = true;
    btn.textContent = 'Researching…';
    status.innerHTML =
      '<div class="typing">Gathering the relevant sections and writing the briefing… ' +
      '(local AI can take a little while)</div>';
    reportPanel.style.display = 'none';

    try {
      const r = await API.post('/api/research', {
        topic,
        documentName: docScope.value || undefined,
      });
      status.innerHTML = '';
      reportTitle.textContent = r.scope
        ? `Research briefing — ${topic} (focused on ${r.scope})`
        : `Research briefing — ${topic}`;
      reportBody.innerHTML = renderMarkdown(r.report);

      if (r.llmError) {
        reportBody.insertAdjacentHTML(
          'beforeend',
          `<span class="mode-tag" style="display:inline-block; margin-top:0.75rem;">Extracted brief — AI error: ${esc(r.llmError)}</span>`
        );
      }

      reportSources.innerHTML = (r.sources || []).length
        ? `<div class="sources" style="margin-top:0.875rem;">${(r.sources || [])
            .map(
              (s) => `<div class="source-line">
                   <span class="src-mark">§</span>
                   <span class="src-doc">${esc(s.docName)}</span>
                   <span>${esc(s.section || '')}</span>
                 </div>`
            )
            .join('')}</div>`
        : '';

      reportPanel.style.display = 'block';

      reportPanel.querySelectorAll('[data-fb]').forEach((b) => {
        b.disabled = false;
        b.textContent =
          b.dataset.fb === 'correct' ? 'Useful' : b.dataset.fb === 'incorrect' ? 'Not accurate' : 'Covers too little';
        b.onclick = async () => {
          await API.post('/api/feedback', {
            conversationId: r.researchId,
            type: b.dataset.fb,
            comment: `Research on "${topic}"`,
          }).catch(() => {});
          b.disabled = true;
          b.textContent = 'Reported ✓';
          toast('Feedback recorded. Thank you.');
        };
      });

      reportPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      status.innerHTML = `<div class="notice error">${esc(err.message)}</div>`;
    }

    btn.disabled = false;
    btn.textContent = 'Research';
  });
})();
