/**
 * Dashboard: overview of documents, system status, and quick links.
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

    <div class="chat-suggestions" style="margin-top:0.25rem;">
      <a class="btn btn-seal" href="chat.html">Ask a question</a>
      <a class="btn btn-ghost" href="documents.html">Browse documents</a>
      <a class="btn btn-ghost" href="feedback.html">View feedback</a>
    </div>
  `;

  Promise.all([API.get('/api/health'), API.get('/api/documents')])
    .then(([health, docs]) => {
      const statusBody = document.getElementById('statusBody');
      const lines = [];
      if (health.llmEnabled) {
        lines.push(`<span class="badge ok">AI model connected</span> &nbsp; ${esc(health.model || 'configured model')}`);
      } else {
        lines.push(
          `<span class="badge processing">AI model not configured</span> &nbsp; Answers use keyword extraction. Add <code>LLM_API_KEY</code> to <code>.env</code> for full AI generation.`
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
})();
