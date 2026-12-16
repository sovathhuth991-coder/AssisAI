/**
 * Documents: list, upload (admin), and remove documents.
 */
(function documents() {
  const main = document.getElementById('mainPage');
  const user = API.user();
  const isAdmin = user.role === 'admin';

  main.innerHTML = `
    <div class="page-head">
      <h1>Documents</h1>
      <p class="lede">
        ${isAdmin
          ? 'Upload, update, and remove the company documents that power the assistant. Re-uploading a document with the same name creates a new version and retires the old one.'
          : 'The company documents in the knowledge base. Ask an administrator to add or update documents.'}
      </p>
    </div>

    ${isAdmin ? `
    <div class="panel">
      <div class="panel-title">Upload a document</div>
      <form id="uploadForm">
        <div style="display:grid; grid-template-columns: 2fr 1fr auto; gap:0.75rem; align-items:end;">
          <label class="field" style="margin-bottom:0.25rem;">
            File (PDF, DOCX, TXT, MD)
            <input type="file" name="file" accept=".pdf,.docx,.txt,.md" required />
          </label>
          <label class="field" style="margin-bottom:0.25rem;">
            Category
            <select name="category">
              <option>General</option>
              <option>HR</option>
              <option>Finance</option>
              <option>Operations</option>
              <option>Administration</option>
            </select>
          </label>
          <button type="submit" class="btn btn-seal" id="uploadBtn">Upload</button>
        </div>
        <p style="font-size:0.75rem; color:var(--ink-faint); margin-top:0.625rem; margin-bottom:0;">
          The document is processed into searchable sections right after upload.
        </p>
      </form>
      <div id="uploadStatus"></div>
    </div>
    ` : ''}

    <div class="panel">
      <div class="panel-title">Knowledge base</div>
      <div id="docList" class="typing">Loading…</div>
    </div>
  `;

  async function refresh() {
    const list = document.getElementById('docList');
    try {
      const { documents } = await API.get('/api/documents');
      const active = documents.filter((d) => d.active);
      if (active.length === 0) {
        list.innerHTML =
          '<div class="empty"><div><strong>No documents yet.</strong><div class="empty-hint">Upload the first company document to get started.</div></div></div>';
        return;
      }
      const rows = active
        .map((d) => {
          const badge =
            d.status === 'ready'
              ? '<span class="badge ok">Ready</span>'
              : d.status === 'error'
                ? `<span class="badge error">Error</span> ${d.error ? `<span style="font-size:0.75rem;">${esc(d.error)}</span>` : ''}`
                : '<span class="badge processing">Processing</span>';
          const view = `<a class="btn btn-ghost btn-sm" data-view="${d.id}" target="_blank" rel="noopener">View</a>`;
          const actions = isAdmin
            ? `${view} <button class="btn btn-ghost btn-sm" data-del="${d.id}">Remove</button>`
            : view;
          return `<tr>
            <td><strong>${esc(d.name)}</strong><br />
              <span style="font-size:0.75rem; color:var(--ink-faint);">v${d.version} · ${esc(d.category)} · by ${esc(d.uploadedBy)}</span>
            </td>
            <td>${d.chunkCount || 0} sections</td>
            <td>${badge}</td>
            <td>${actions}</td>
          </tr>`;
        })
        .join('');
      list.innerHTML = `<table class="data">
          <thead><tr><th>Document</th><th>Sections</th><th>Status</th>${isAdmin ? '<th></th>' : ''}</tr></thead>
          <tbody>${rows}</tbody>
        </table>`;

      if (isAdmin) {
        list.querySelectorAll('[data-del]').forEach((b) =>
          b.addEventListener('click', async () => {
            if (!confirm('Remove this document from the knowledge base?')) return;
            try {
              await API.del('/api/documents/' + b.dataset.del);
              toast('Document removed.');
              refresh();
            } catch (err) {
              toast(err.message, true);
            }
          })
        );
      }
      // "View" opens the original file so users can verify answers against it.
      // Cross-origin (Firebase frontend -> Render API) can't send headers, so
      // the session token is passed as a query param the backend accepts.
      const API_BASE = window.ASSISAI_API_BASE || '';
      list.querySelectorAll('[data-view]').forEach((a) => {
        a.href = `${API_BASE}/api/documents/${a.dataset.view}/download?token=${encodeURIComponent(API.token)}`;
      });
    } catch (err) {
      list.innerHTML = `<div class="notice error">${esc(err.message)}</div>`;
    }
  }

  if (isAdmin) {
    const form = document.getElementById('uploadForm');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const file = fd.get('file');
      if (!file || !file.name) return;

      const payload = new FormData();
      payload.append('file', file);
      payload.append('category', fd.get('category'));

      const btn = document.getElementById('uploadBtn');
      const status = document.getElementById('uploadStatus');
      btn.disabled = true;
      btn.textContent = 'Uploading…';
      status.innerHTML = '';

      try {
        const API_BASE = window.ASSISAI_API_BASE || '';
      const res = await fetch(`${API_BASE}/api/documents/upload`, {
          method: 'POST',
          headers: { 'X-Session-Token': API.token },
          body: payload,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Upload failed');
        status.innerHTML = `<div class="notice" style="margin-top:0.75rem;">
          "${esc(data.document.name)}" accepted (v${data.document.version}) — processing into searchable sections.</div>`;
        btn.disabled = false;
        btn.textContent = 'Upload';
        form.reset();
        refresh();
        setTimeout(refresh, 2500); // poll once for status to flip to ready
      } catch (err) {
        status.innerHTML = `<div class="notice error" style="margin-top:0.75rem;">${esc(err.message)}</div>`;
        btn.disabled = false;
        btn.textContent = 'Upload';
      }
    });
  }

  refresh();
})();
