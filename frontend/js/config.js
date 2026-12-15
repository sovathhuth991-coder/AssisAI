/**
 * Single source of truth for where the API lives.
 *
 *  - Local development (start-app.bat): backend is on the same origin,
 *    so the base URL is empty.
 *  - Anywhere else (Firebase-hosted frontend): point at the Render backend.
 *
 * If you ever rename your Render service, change ONLY this line.
 */
window.ASSISAI_API_BASE =
  window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? ''
    : 'https://assisai.onrender.com';
