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

    <div class="docs-split">
      <div class="panel">
        <div class="panel-title">Knowledge base</div>
        <div id="docList" class="typing">Loading…</div>
      </div>
      <div class="panel" id="previewPanel" style="display:none;">
        <div class="panel-title" id="previewTitle">Document preview</div>
        <div id="previewBody" class="doc-quote" style="white-space:pre-wrap; font-size:0.875rem;"></div>
      </div>
    </div>
  `;

  async function refresh() {
    const list = document.getElementById('docList');
    const previewPanel = document.getElementById('previewPanel');
    const previewBody = document.getElementById('previewBody');
    const previewTitle = document.getElementById('previewTitle');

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
                ? `<span class="badge error">Error</span>`
                : '<span class="badge processing">Processing</span>';
          const viewBtn = `<button class="btn btn-ghost btn-sm" data-view="${d.id}" data-name="${esc(d.name)}">View</button>`;
          const actions = isAdmin
            ? `${viewBtn} <button class="btn btn-ghost btn-sm" data-del="${d.id}">Remove</button>`
            : viewBtn;
          return `<tr>
            <td><strong>${esc(d.name)}</strong><br />
              <span style="font-size:0.75rem; color:var(--ink-faint);">v${d.version} · ${esc(d.category)}</span>
            </td>
            <td>${d.chunkCount || 0}</td>
            <td>${badge}</td>
            <td>${actions}</td>
          </tr>`;
        })
        .join('');
      list.innerHTML = `<table class="data">
          <thead><tr><th>Document</th><th>Sections</th><th>Status</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table>`;

      // View button: loads content into the preview panel (side-by-side).
      list.querySelectorAll('[data-view]').forEach((b) =>
        b.addEventListener('click', async () => {
          previewTitle.textContent = b.dataset.name;
          previewBody.textContent = 'Loading document...';
          previewPanel.style.display = 'block';
          try {
            const API_BASE = window.ASSISAI_API_BASE || '';
            const res = await fetch(`${API_BASE}/api/documents/${b.dataset.view}/download?token=${encodeURIComponent(API.token)}`);
            if (!res.ok) throw new Error('Could not load document.');
            const text = await res.text();
            previewBody.textContent = text;
          } catch (err) {
            previewBody.innerHTML = `<div class="notice error">${esc(err.message)}</div>`;
          }
        })
      );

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
