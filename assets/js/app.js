/* ══════════════════════════════════════════════════════════════
   app.js — boot.

   Probes the API. If a server answers, the suite signs in and reads
   its screens from the database. If not, it runs against the bundled
   dataset and says so in the top bar.
   ══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  ready(async function () {
    var splash = document.getElementById('splash'),
      app = document.getElementById('app'),
      enter = document.getElementById('splash-enter'),
      hint = document.getElementById('splash-hint'),
      signin = document.getElementById('signin'),
      canvas = document.getElementById('splash-gl');

    if (global.Hero && canvas) global.Hero.start(canvas);

    var API = global.API;
    var mode = 'offline';
    try { await API.probe(); } catch (e) { }
    if (API.online) mode = API.user ? 'session' : 'signin';

    /* ---------- offline: the bundled dataset ---------- */
    function offlineScreens() {
      return global.SCREENS || [];
    }

    function showEnter() {
      if (enter) enter.hidden = false;
      if (hint) hint.hidden = false;
      if (signin) signin.hidden = true;
    }

    function showSignin() {
      if (signin) signin.hidden = false;
      if (enter) enter.hidden = true;
      if (hint) hint.hidden = true;
      var u = document.getElementById('si-user');
      if (u) setTimeout(function () { u.focus(); }, 700);
      /* offer the demonstration identities */
      API.users().then(function (rows) {
        var host = document.getElementById('si-users');
        if (!host || !rows) return;
        host.innerHTML = rows.map(function (r) {
          return '<button class="si-chip" type="button" data-u="' + Fmt.esc(r.username) + '">' +
            '<b>' + Fmt.esc(r.name) + '</b><span>' + Fmt.esc(r.role) + '</span></button>';
        }).join('');
        /* Only offer the password when the deployment still uses the built-in
           one. Where a real password has been set, filling it in would hand it
           to anyone who opened the link. */
        var openCreds = !!(rows[0] && rows[0].openCredentials);
        Array.prototype.forEach.call(host.querySelectorAll('[data-u]'), function (b) {
          b.addEventListener('click', function () {
            document.getElementById('si-user').value = b.getAttribute('data-u');
            if (openCreds) document.getElementById('si-pass').value = 'demo1234';
            document.getElementById('si-pass').focus();
          });
        });
        var hintEl = document.getElementById('si-hint');
        if (hintEl) {
          hintEl.textContent = openCreds
            ? 'Pick an identity — the demonstration password is filled in for you.'
            : 'Pick an identity, then type the password for this deployment.';
          hintEl.hidden = false;
        }
      }).catch(function () { });
    }

    var started = false;
    async function launch() {
      if (started) return;
      started = true;

      var screens = offlineScreens();
      if (API.online && API.user) {
        try {
          var fromServer = await API.screens();
          if (fromServer && fromServer.length) screens = fromServer;
        } catch (e) {
          if (global.console) console.warn('[boot] falling back to the bundled dataset:', e.message);
        }
      }

      if (!screens.length) {
        if (app) {
          app.hidden = false;
          var v = document.getElementById('view');
          if (v) v.innerHTML = '<div class="page"><div class="empty">' +
            'No screen data available. Start the server with <code>npm start</code>, ' +
            'or open index.html with the assets folder alongside it.</div></div>';
        }
        if (splash) splash.classList.add('gone');
        return;
      }

      if (splash) splash.classList.add('gone');
      if (app) app.hidden = false;
      setTimeout(function () {
        if (global.Hero) global.Hero.stop();
        if (splash && splash.parentNode) splash.parentNode.removeChild(splash);
      }, 700);

      try {
        global.Shell.init(screens, { online: API.online, user: API.user, driver: API.driver });
      } catch (e) {
        if (global.console) console.error('[boot]', e);
        var view = document.getElementById('view');
        if (view) view.innerHTML = '<div class="page"><div class="empty">' +
          'The interface failed to start. See the browser console for detail.</div></div>';
      }
    }
    global.__launch = launch;

    /* ---------- sign in ---------- */
    if (signin) {
      signin.addEventListener('submit', async function (e) {
        e.preventDefault();
        var btn = document.getElementById('si-go');
        var err = document.getElementById('si-err');
        var u = document.getElementById('si-user').value.trim();
        var p = document.getElementById('si-pass').value;
        err.hidden = true;
        btn.disabled = true;
        try {
          await API.login(u, p);
          await launch();
        } catch (ex) {
          err.textContent = ex.status === 429
            ? 'Too many attempts. Try again in ' + ((ex.data && ex.data.retryAfter) || 30) + ' seconds.'
            : (ex.message || 'Sign-in failed');
          err.hidden = false;
          btn.disabled = false;
          document.getElementById('si-pass').select();
        }
      });
    }

    if (enter) enter.addEventListener('click', launch);

    /* the page is wired and about to dispatch; every path below is a normal
       resting state, including the early return for an existing session */
    global.__demoReady = true;

    if (mode === 'session') { launch(); return; }            /* already signed in */
    if (mode === 'signin') showSignin();
    else showEnter();

    /* deep link into a screen skips the splash when it can */
    if (location.hash && location.hash.length > 2 && mode !== 'signin') launch();

    document.addEventListener('keydown', function (e) {
      if (started || mode === 'signin') return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); launch(); }
    });
  });
})(window);
