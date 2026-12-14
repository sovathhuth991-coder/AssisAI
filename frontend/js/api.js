/**
 * API client: wraps fetch, attaches the session token, and
 * redirects to login.html on 401.
 */
const API = {
  token: localStorage.getItem('sessionToken') || '',

  user() {
    try {
      return JSON.parse(localStorage.getItem('currentUser') || 'null');
    } catch {
      return null;
    }
  },

  setUser(user) {
    localStorage.setItem('currentUser', JSON.stringify(user || 'null'));
  },

  async request(method, url, body, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.token) headers['X-Session-Token'] = this.token;

    // When deployed, API calls go to the Render backend. Locally, they use relative URLs.
    const API_BASE = window.location.hostname.includes('firebase')
      ? 'https://assisai-backend.onrender.com'
      : '';
    const fullUrl = url.startsWith('http') ? url : `${API_BASE}${url}`;

    const res = await fetch(fullUrl, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (res.status === 401 && !url.includes('/auth/login')) {
      this.logout();
      window.location.href = 'login.html';
      throw new Error('Not authenticated');
    }

    let data = null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) data = await res.json();
    else if (ct.includes('multipart/form-data')) data = await res.json();

    if (!res.ok) {
      const msg = (data && (data.error || data.message)) || `Request failed (${res.status})`;
      const err = new Error(msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  },

  get(url) {
    return this.request('GET', url);
  },
  post(url, body) {
    return this.request('POST', url, body);
  },
  del(url) {
    return this.request('DELETE', url);
  },

  async login(username, password) {
    const res = await this.request('POST', '/api/auth/login', { username, password });
    this.token = res.token;
    localStorage.setItem('sessionToken', res.token);
    this.setUser(res.user);
    return res.user;
  },

  logout() {
    this.token = '';
    localStorage.removeItem('sessionToken');
    this.setUser(null);
  },
};

function toast(message, isError = false) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.toggle('error', isError);
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 3500);
}

function esc(s) {
  const d = document.createElement('div');
  d.textContent = String(s == null ? '' : s);
  return d.innerHTML;
}
