/**
 * Feedback: list reported items, report a new one, and (admin) mark reviewed.
 */
(function feedback() {
  const main = document.getElementById('mainPage');
  const user = API.user();
  const isAdmin = user.role === 'admin';

  const TYPE_LABEL = {
    correct: 'Correct answer',
    incorrect: 'Incorrect answer',
    wrong_source: 'Wrong source',
    missing_info: 'Missing information',
    outdated_document: 'Document outdated',
    other: 'Other',
  };

  main.innerHTML = `
    <div class="page-head">
      <h1>Feedback</h1>
      <p class="lede">
        ${isAdmin
          ? 'Review the feedback employees have submitted and monitor chat-history activity. Use it to keep the knowledge base current.'
          : 'See your feedback reports, and report a new issue below.'}
      </p>
    </div>

    ${!isAdmin ? `
    <div class="panel">
      <div class="panel-title">Report an issue</div>
      <form id="fbForm">
        <label class="field">
          Type
          <select name="type" required>
            <option value="incorrect">Answer was incorrect</option>
            <option value="wrong_source">Source reference was wrong</option>
            <option value="missing_info">Information is missing from the documents</option>
            <option value="outdated_document">A document is outdated</option>
            <option value="other">Other</option>
          </select>
        </label>
        <label class="field">
          Details
          <textarea name="comment" rows="3" placeholder="What was wrong, and what should it say?"></textarea>
        </label>
        <button type="submit" class="btn">Submit report</button>
      </form>
    </div>
    ` : ''}

    <div class="panel">
      <div class="panel-title">${isAdmin ? 'All feedback' : 'Your feedback'}</div>
      <div id="fbList" class="typing">Loading…</div>
    </div>

    ${isAdmin ? `
    <div class="panel">
      <div class="panel-title">History activity</div>
      <p class="doc-note" style="margin-top:0;">Records of users clearing their own chat history. These log entries are kept even after the history is wiped.</p>
      <div id="auditList" class="typing" style="margin-top:0.75rem;">Loading…</div>
    </div>
    ` : ''}
  `;

  // The report form only exists for non-admins.
  const formEl = document.getElementById('fbForm');
  if (formEl) {
    formEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await API.post('/api/feedback', {
          type: f.type.value,
          comment: f.comment.value,
        });
        toast('Report submitted.');
        f.reset();
        refresh();
      } catch (err) {
        toast(err.message, true);
      }
    });
  }

  async function refresh() {
    const list = document.getElementById('fbList');
    try {
      const { feedback: items } = await API.get('/api/feedback');
      if (items.length === 0) {
        list.innerHTML = '<div class="empty"><div><strong>No feedback yet.</strong></div></div>';
        return;
      }
      const rows = items
        .map((f) => {
          const status = f.reviewed
            ? '<span class="badge ok">Reviewed</span>'
            : f.type === 'correct'
              ? '<span class="badge ok">Positive</span>'
              : '<span class="badge processing">Open</span>';
          const reviewBtn =
            isAdmin && !f.reviewed && f.type !== 'correct'
              ? `<button class="btn btn-ghost btn-sm" data-review="${f.id}">Mark reviewed</button>`
              : '';
          const when = new Date(f.createdAt).toLocaleDateString();
          return `<tr>
            <td><strong>${esc(TYPE_LABEL[f.type] || f.type)}</strong>
              ${f.comment ? `<div style="font-size:0.8125rem; color:var(--ink-soft); margin-top:0.25rem;">${esc(f.comment)}</div>` : ''}
            </td>
            <td style="font-size:0.8125rem; color:var(--ink-faint);">${esc(f.username)}<br />${when}</td>
            <td style="text-align:right;">${status} ${reviewBtn}</td>
          </tr>`;
        })
        .join('');
      list.innerHTML = `<table class="data">
          <thead><tr><th>Feedback</th><th>From</th><th style="text-align:right;">Status</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>`;

      list.querySelectorAll('[data-review]').forEach((b) =>
        b.addEventListener('click', async () => {
          await API.post(`/api/feedback/${b.dataset.review}/review`, { reviewNote: '' });
          toast('Marked as reviewed.');
          refresh();
        })
      );
    } catch (err) {
      list.innerHTML = `<div class="notice error">${esc(err.message)}</div>`;
    }
  }

  refresh();

  // Admin: load the history-wipe audit trail (kept even after rows are gone).
  const auditList = document.getElementById('auditList');
  if (isAdmin && auditList) {
    (async () => {
      try {
        const { audit } = await API.get('/api/chat/audit');
        const entries = audit || [];
        if (entries.length === 0) {
          auditList.innerHTML =
            '<div class="empty"><div><strong>No history clears logged yet.</strong>' +
            '<div class="empty-hint">When a user wipes their own chat history, it is recorded here.</div></div></div>';
          return;
        }
        auditList.innerHTML =
          '<table class="data"><thead><tr><th>User</th><th>When</th><th>Records cleared</th></tr></thead><tbody>' +
          entries.map((a) => `
            <tr>
              <td><strong>${esc(a.username)}</strong></td>
              <td style="color:var(--ink-faint); font-size:0.8125rem;">${new Date(a.at).toLocaleString()}</td>
              <td>${a.removedCount}</td>
            </tr>`).join('') +
          '</tbody></table>';
      } catch (err) {
        auditList.innerHTML = `<div class="notice error">${esc(err.message)}</div>`;
      }
    })();
  }
})();
