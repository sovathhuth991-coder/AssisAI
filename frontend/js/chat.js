/**
 * Chat: employee asks a question, receives a grounded answer with
 * source citations, and can report feedback on it.
 */
(function chat() {
  const main = document.getElementById('mainPage');
  const user = API.user();
  let history = [];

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

      <div class="chat-thread" id="thread" aria-live="polite"></div>

      <div class="chat-suggestions" id="suggestions"></div>

      <form class="chat-composer" id="composer">
        <input type="text" id="q" autocomplete="off"
               placeholder="e.g. How do I claim a business expense?" aria-label="Your question" />
        <button type="submit" class="btn btn-seal" id="sendBtn">Ask</button>
      </form>

      <p style="font-size:0.75rem; color:var(--ink-faint); margin-top:0.5rem;">
        Verify any answer against the original document before relying on it.
      </p>
    </div>
  `;

  const thread = document.getElementById('thread');
  const composer = document.getElementById('composer');
  const qInput = document.getElementById('q');
  const sendBtn = document.getElementById('sendBtn');
  const suggestions = document.getElementById('suggestions');

  // show suggested questions until the first real question is asked
  suggestions.innerHTML = SUGGESTIONS.map((s) => `<button type="button" data-q="${esc(s)}">${esc(s)}</button>`).join('');
  suggestions.querySelectorAll('button').forEach((b) =>
    b.addEventListener('click', () => {
      qInput.value = b.dataset.q;
      ask(b.dataset.q);
    })
  );

  composer.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = qInput.value.trim();
    if (!q) return;
    qInput.value = '';
    ask(q);
  });

  function scrollBottom() {
    thread.scrollTop = thread.scrollHeight;
  }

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

  async function ask(question) {
    suggestions.style.display = 'none';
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

    const sourcesHtml =
      (result.sources || []).length
        ? `<div class="sources">
            ${(result.sources || [])
              .map(
                (s) => `<div class="source-line">
                     <span class="src-mark">§</span>
                     <span class="src-doc">${esc(s.docName)}</span>
                     <span>${esc(s.section || '')}</span>
                   </div>`
              )
              .join('')}
           </div>`
        : '';

    const modeTag =
      result.mode === 'extracted' || result.mode === 'extracted_llm_error'
        ? `<span class="mode-tag">${
            result.mode === 'extracted_llm_error'
              ? `Keyword extraction (AI error: ${esc(result.llmError || 'unknown')})`
              : 'Keyword extraction — AI model not configured'
          }</span>`
        : result.mode === 'not_found' || result.mode === 'no_documents'
          ? ''
          : '';

    div.innerHTML = `
      <div class="msg-meta">Assistant</div>
      <div class="doc-quote" style="font-family:var(--sans); font-weight:400;">${esc(result.answer)}</div>
      ${modeTag}
      ${sourcesHtml}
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
