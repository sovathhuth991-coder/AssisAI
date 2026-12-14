/**
 * App shell: renders the sidebar + page scaffold, guards auth,
 * and wires up the logout / user chip.
 */
(function initAppShell() {
  const page = document.body.dataset.page;
  const isAuthPage = page === 'login';

  // Unauthenticated user on a protected page -> login
  if (!isAuthPage && !API.token) {
    window.location.href = 'login.html';
    return;
  }
  if (isAuthPage && API.token && API.user()) {
    window.location.href = 'dashboard.html';
    return;
  }

  if (isAuthPage) return; // no shell needed on the login screen

  const user = API.user() || { username: '…', role: 'employee' };

  const shell = document.createElement('div');
  shell.className = 'app';

  shell.innerHTML = `
    <aside class="sidebar">
      <div class="brand">
        <div class="seal-mark">A</div>
        <div>
          <div class="brand-name">AssisAI</div>
          <div class="brand-sub">Company knowledge base</div>
        </div>
      </div>

      <nav class="nav" aria-label="Main">
        <a href="dashboard.html" data-nav="dashboard">
          <svg class="nav-ico" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>
          Dashboard
        </a>
        <a href="chat.html" data-nav="chat">
          <svg class="nav-ico" viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
          Ask a question
        </a>
        <a href="documents.html" data-nav="documents">
          <svg class="nav-ico" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>
          Documents
        </a>
        <a href="research.html" data-nav="research">
          <svg class="nav-ico" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>
          Research
        </a>
        <a href="feedback.html" data-nav="feedback">
          <svg class="nav-ico" viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
          Feedback
        </a>
      </nav>

      <div class="sidebar-foot">
        <div class="user-chip">
          <span>${esc(user.username)}</span>
          <span class="role-tag">${esc(user.role)}</span>
        </div>
        <button class="btn btn-ghost btn-sm" id="logoutBtn">Log out</button>
      </div>
    </aside>
    <main class="page" id="mainPage"></main>
  `;

  document.body.appendChild(shell);

  const navLinks = shell.querySelectorAll('[data-nav]');
  navLinks.forEach((a) => {
    if (a.dataset.nav === page) a.classList.add('active');
  });

  shell.querySelector('#logoutBtn').addEventListener('click', async () => {
    try {
      await API.post('/api/auth/logout');
    } catch (e) {
      /* already logged out server-side, that's fine */
    }
    API.logout();
    window.location.href = 'login.html';
  });
})();
