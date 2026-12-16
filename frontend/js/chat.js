/**
 * Chat: employee asks a question, receives a grounded answer with
 * source citations, and can report feedback on it. Includes a browsable
 * history of the user's own past questions and a way to clear it.
 */
(function chat() {
  const main = document.getElementById('mainPage');
  const user = API.user();
  let history = [];
  let showHistory = false;

  const SUGGESTIONS = [
    'How many days of paid leave am I entitled to?',
    'What is the procedure for a business expense claim?',
    'What are the working hours and break policy?',
  ];

  main.innerHTML = `
    <div class="chat-page">
      <div class="page-head">
        <h1>Ask a question</h1>
        <p class="lede">
          Ask anything about company policies, procedures, or FAQs. Every answer
          includes the source document it came from, so you can verify it.
        </p>
      </div>

      <div class="chat-toolbar">
        <button type="button" class="btn btn-ghost btn-sm" id="newBtn">
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="stroke:currentColor;stroke-width:2;fill:none;"><path d="M12 5v14M5 12h14"/></svg>
          New conversation
        </button>
        <button type="button" class="btn btn-ghost btn-sm" id="histToggle">
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="stroke:currentColor;stroke-width:2;fill:none;"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
          <span id="histToggleLabel">Show history</span>
        </button>
        <span class="toolbar-spacer"></span>
        <button type="button" class="btn btn-ghost btn-sm danger" id="clearBtn">
          Clear my history
        </button>
      </div>

      <div class="history-panel" id="historyPanel" style="display:none;"></div>

      <div class="chat-thread" id="thread" aria-live="polite"></div>

      <div class="chat-suggestions" id="suggestions"></div>

      <form class="chat-composer" id="composer">
        <input type="text" id="q" autocomplete="off"
               placeholder="Ask about a policy, procedure, or FAQ…" aria-label="Your question" />
        <button type="submit" class="btn btn-seal send" id="sendBtn" aria-label="Ask">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
        </button>
      </form>

      <p style="font-size:0.75rem; color:var(--ink-faint); margin-top:0.5rem;">
        Verify any answer against the original document before relying on it.
      </p>
    </div>
  `;

  const thread = document.getElementById('thread');
  const composer = document.getElementById('composer');
  const qInput = document.getElementById('q');
  const suggestions = document.getElementById('suggestions');
  const historyPanel = document.getElementById('historyPanel');
  const histToggle = document.getElementById('histToggle');
  const histToggleLabel = document.getElementById('histToggleLabel');
  const newBtn = document.getElementById('newBtn');
  const clearBtn = document.getElementById('clearBtn');

  // Empty state: an invitation to ask, not a dead screen.
  thread.innerHTML =
    `<div class="thread-welcome">
       <div class="welcome-mark">A</div>
       <p>Ask a question about your company's policies, procedures, or FAQs.<br />
       Start with one of the suggested topics below, or type your own.</p>
     </div>`;

  // Suggestion chips
  suggestions.innerHTML = SUGGESTIONS.map((s) => `<button type="button" class="chip" data-q="${esc(s)}">${esc(s)}</button>`).join('');
  suggestions.querySelectorAll('button').forEach((b) =>
    b.addEventListener('click', () => { qInput.value = b.dataset.q; ask(b.dataset.q); })
  );

  composer.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = qInput.value.trim();
    if (!q) return;
    qInput.value = '';
    ask(q);
  });

  function scrollBottom() { thread.scrollTop = thread.scrollHeight; }

  function addUserMsg(q) {
    const div = document.createElement('div');
    div.className = 'msg user';
    div.innerHTML = `<div class="msg-meta">You</div>${esc(q)}`;
    thread.appendChild(div);
    scrollBottom();
  }

  function addTyping() {
    const div = document.createElement('div');
    div.className = 'msg assistant';
    div.id = 'typing';
    div.innerHTML = `<div class="msg-meta">Assistant</div><div class="typing">Searching the knowledge base…</div>`;
    thread.appendChild(div);
    scrollBottom();
  }

  function removeTyping() {
    const t = document.getElementById('typing');
    if (t) t.remove();
  }

  // Expandable § citations with the exact excerpt each came from.
  function citationsHtml(sources) {
    const list = sources || [];
    if (!list.length) return '';
    const items = list
      .map((s) => {
        const hasEvidence = Boolean(s.excerpt);
        const summary = `
          <div class="cite-seal">§</div>
          <div class="cite-body">
            <span class="cite-doc">${esc(s.docName)}</span>
            ${s.section ? `<span class="cite-section">${esc(s.section)}</span>` : ''}
          </div>
          ${hasEvidence ? '<span class="cite-chevron">›</span>' : ''}`;
        if (hasEvidence) {
          return `<details class="citation" data-has-evidence>
              <summary>${summary}</summary>
              <div class="cite-evidence"><span class="quote-mark">“</span>${esc(s.excerpt)}</div>
            </details>`;
        }
        return `<div class="citation">${summary}</div>`;
      })
      .join('');
    const count = list.length > 1 ? `<span class="citations-count">${list.length} sources</span>` : '';
    return `<div class="citations">
        <div class="citations-head"><span class="citations-label">Sources</span>${count}</div>
        ${items}
      </div>`;
  }

  // Calm, informative footnote about how the answer was produced.
  function footnoteHtml(result) {
    if (result.mode === 'llm') return '';
    if (result.mode === 'extracted_llm_error') {
      return `<div class="ai-footnote caution">
        <span class="fn-dot"></span>
        <span>The AI model couldn't be reached, so this answer uses keyword extraction instead.
        <a href="dashboard.html">Set up a model</a> for full AI responses.</span>
      </div>`;
    }
    if (result.mode === 'extracted') {
      return `<div class="ai-footnote">
        <span class="fn-dot"></span>
        <span>Answered by keyword extraction, pulled directly from the source sections above.
        <a href="dashboard.html">Configure a model</a> for full AI-generated responses.</span>
      </div>`;
    }
    return '';
  }

  // ---- History: load, browse, reopen, clear ----

  async function loadHistory() {
    historyPanel.style.display = '';
    historyPanel.innerHTML = '<div class="typing">Loading your recent questions…</div>';
    try {
      const { conversations } = await API.get('/api/chat/history');
      const convs = conversations || [];
      if (convs.length === 0) {
        historyPanel.innerHTML =
          '<div class="empty"><div><strong>No questions yet.</strong>' +
          '<div class="empty-hint">Questions you ask here will appear in your history.</div></div></div>';
        return;
      }
      historyPanel.innerHTML = `
        <div class="history-list">
          ${convs.map((c) => `
            <details class="history-item" ${c.question ? '' : ''}>
              <summary>
                <span class="hi-q">${esc(c.question)}</span>
                <span class="hi-when">${whenLabel(c.createdAt)}</span>
              </summary>
              <div class="hi-a">${esc(c.answer)}</div>
              ${c.sources && c.sources.length ? `<div class="hi-src">${c.sources.length} source(s)</div>` : ''}
            </details>`).join('')}
        </div>`;
    } catch (err) {
      historyPanel.innerHTML = `<div class="notice error">${esc(err.message)}</div>`;
    }
  }

  function whenLabel(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    const sameDay = d.toDateString() === new Date().toDateString();
    if (sameDay) return 'today ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const diff = (Date.now() - d.getTime()) / 86400000;
    if (diff < 2) return 'yesterday';
    return d.toLocaleDateString();
  }

  histToggle.addEventListener('click', () => {
    showHistory = !showHistory;
    historyPanel.style.display = showHistory ? '' : 'none';
    histToggleLabel.textContent = showHistory ? 'Hide history' : 'Show history';
    if (showHistory) loadHistory();
  });

  // New conversation: clear the thread back to the welcome state and hide history.
  newBtn.addEventListener('click', () => {
    thread.innerHTML =
      `<div class="thread-welcome">
         <div class="welcome-mark">A</div>
         <p>Ask a question about your company's policies, procedures, or FAQs.<br />
         Start with one of the suggested topics below, or type your own.</p>
       </div>`;
    suggestions.style.display = '';
    suggestions.innerHTML = SUGGESTIONS.map((s) => `<button type="button" class="chip" data-q="${esc(s)}">${esc(s)}</button>`).join('');
    rebindChips();
    showHistory = false;
    historyPanel.style.display = 'none';
    histToggleLabel.textContent = 'Show history';
    qInput.focus();
  });

  function rebindChips() {
    suggestions.querySelectorAll('button').forEach((b) =>
      b.addEventListener('click', () => { qInput.value = b.dataset.q; ask(b.dataset.q); })
    );
  }

  // Clear my history: scoped to this user's own records on the server.
  clearBtn.addEventListener('click', async () => {
    const ok = confirm('Clear all of your past questions and answers from the server? This cannot be undone.');
    if (!ok) return;
    clearBtn.disabled = true;
    try {
      const r = await API.del('/api/chat/history');
      toast(`Cleared ${r.removed || 0} record${(r.removed || 0) === 1 ? '' : 's'}.`);
      showHistory = false;
      historyPanel.style.display = 'none';
      histToggleLabel.textContent = 'Show history';
    } catch (err) {
      toast(err.message || 'Could not clear history.', true);
    } finally {
      clearBtn.disabled = false;
    }
  });

  async function ask(question) {
    suggestions.style.display = 'none';
    const welcome = thread.querySelector('.thread-welcome');
    if (welcome) welcome.remove();
    addUserMsg(question);
    addTyping();

    let result;
    try {
      result = await API.post('/api/chat', { question });
    } catch (err) {
      removeTyping();
      toast(err.message, true);
      return;
    }
    removeTyping();
    history.push(result);

    const div = document.createElement('div');
    div.className = 'msg assistant';
    div.dataset.convId = result.conversationId;

    div.innerHTML = `
      <div class="msg-meta">Assistant</div>
      <div class="doc-quote" style="font-family:var(--sans); font-weight:400;">${esc(result.answer)}</div>
      ${footnoteHtml(result)}
      ${citationsHtml(result.sources)}
      <div class="msg-actions">
        <button data-fb="correct">Correct</button>
        <button data-fb="incorrect">Incorrect</button>
        <button data-fb="missing_info">Info missing</button>
      </div>
    `;
    thread.appendChild(div);

    div.querySelectorAll('[data-fb]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await API.post('/api/feedback', {
            conversationId: result.conversationId,
            type: b.dataset.fb,
          });
        } catch (e) {}
        b.disabled = true;
        b.textContent = b.dataset.fb === 'correct' ? 'Marked correct ✓' : 'Reported ✓';
        toast('Feedback recorded. Thank you.');
      });
    });

    scrollBottom();
  }
})();
