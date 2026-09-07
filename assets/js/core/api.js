/* ══════════════════════════════════════════════════════════════
   api.js — the browser's connection to the server.

   When the API answers, the application is a real client: it signs
   in, reads its screens from the database, and every action is a
   server-side transaction.

   When it does not answer — the page opened straight from the file
   system — the same application runs against the bundled dataset and
   the in-browser engines. The interface states plainly which mode it
   is in; it never pretends a local calculation was a server one.
   ══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var API = {
    online: false,
    user: null,
    csrf: null,
    permissions: [],
    driver: null,
  };

  var BASE = '/api';

  function isHttp() {
    return location.protocol === 'http:' || location.protocol === 'https:';
  }

  async function call(method, path, body, opts) {
    var headers = { 'Accept': 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (API.csrf && method !== 'GET') headers['X-CSRF-Token'] = API.csrf;
    var res = await fetch(BASE + path, {
      method: method,
      headers: headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    var data = null;
    try { data = await res.json(); } catch (e) { /* empty body */ }
    if (!res.ok) {
      var err = new Error((data && data.error) || ('HTTP ' + res.status));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  API.get = function (p) { return call('GET', p); };
  API.post = function (p, b) { return call('POST', p, b === undefined ? {} : b); };
  API.patch = function (p, b) { return call('PATCH', p, b); };

  /** Is a server there, and are we already signed in? */
  API.probe = async function () {
    if (!isHttp()) { API.online = false; return API; }
    try {
      var ctl = new AbortController();
      var t = setTimeout(function () { ctl.abort(); }, 2500);
      var res = await fetch(BASE + '/health', { signal: ctl.signal, credentials: 'same-origin' });
      clearTimeout(t);
      if (!res.ok) { API.online = false; return API; }
      var h = await res.json();
      API.online = true;
      API.driver = h.driver;
    } catch (e) {
      API.online = false;
      return API;
    }
    try {
      var s = await API.get('/session');
      API.user = s.user || null;
      API.csrf = s.csrf || null;
      API.permissions = s.permissions || [];
    } catch (e) {
      API.user = null; API.csrf = null; API.permissions = [];
    }
    return API;
  };

  API.users = function () { return API.get('/users'); };

  API.login = async function (username, password) {
    var r = await call('POST', '/login', { username: username, password: password });
    API.user = r.user; API.csrf = r.csrf; API.permissions = r.permissions || [];
    return r;
  };

  API.logout = async function () {
    try { await API.post('/logout'); } catch (e) { /* already gone */ }
    API.user = null; API.csrf = null; API.permissions = [];
  };

  API.can = function (p) { return API.permissions.indexOf(p) !== -1; };

  API.screens = function () { return API.get('/screens/all'); };
  API.invoices = function () { return API.get('/invoices'); };
  API.invoice = function (id) { return API.get('/invoices/' + encodeURIComponent(id)); };
  API.amendInvoice = function (id, patch) { return API.patch('/invoices/' + encodeURIComponent(id), patch); };
  API.audit = function (limit) { return API.get('/audit?limit=' + (limit || 100)); };
  API.egs = function () { return API.get('/egs'); };
  API.trialBalance = function () { return API.get('/gl/trial-balance'); };
  API.action = function (name, body) { return API.post('/actions/' + name, body || {}); };
  API.reset = function () { return API.post('/actions/reset'); };

  global.API = API;
})(window);
