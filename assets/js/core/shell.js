/* ══════════════════════════════════════════════════════════════
   shell.js — navigation, routing, command palette, chrome.
   The shell persists across routes; only the content region
   cross-dissolves. No slideshow transitions.
   ══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var F = global.Fmt, Icon = global.Icon, Blocks = global.Blocks,
    Charts = global.Charts, Store = global.Store, Flows = global.Flows;

  var Shell = {};

  /* ---------- module registry ---------- */
  var MODULES = {
    m0: { no: '—', name: 'Group Overview', ar: 'نظرة عامة', icon: 'overview', group: 'Overview' },
    m1: { no: 'M1', name: 'Financial Statements', ar: 'القوائم المالية', icon: 'statements', group: 'Finance' },
    m9: { no: 'M9', name: 'Management Reporting', ar: 'التقارير الإدارية', icon: 'reporting', group: 'Finance' },
    m3: { no: 'M3', name: 'Treasury & Working Capital', ar: 'الخزينة ورأس المال', icon: 'treasury', group: 'Finance' },
    m2: { no: 'M2', name: 'Procurement', ar: 'المشتريات', icon: 'procure', group: 'Operations' },
    m4: { no: 'M4', name: 'Cost Accounting', ar: 'محاسبة التكاليف', icon: 'cost', group: 'Operations' },
    m5: { no: 'M5', name: 'Fixed Assets & Leases', ar: 'الأصول والإيجارات', icon: 'assets', group: 'Operations' },
    m6: { no: 'M6', name: 'Project Accounting', ar: 'محاسبة المشاريع', icon: 'projects', group: 'Operations' },
    m11: { no: 'M11', name: 'CRM & Order-to-Cash', ar: 'إدارة علاقات العملاء', icon: 'crm', group: 'Commercial' },
    m7: { no: 'M7', name: 'HR & Payroll', ar: 'الموارد البشرية', icon: 'hr', group: 'People' },
    m8: { no: 'M8', name: 'KSA Statutory Compliance', ar: 'الامتثال النظامي', icon: 'compliance', group: 'Compliance' },
    m10: { no: 'M10', name: 'Audit, Security & Controls', ar: 'المراجعة والضوابط', icon: 'audit', group: 'Compliance' },
    m12: { no: 'M12', name: 'General Ledger & Close', ar: 'الأستاذ العام والإقفال', icon: 'ledger', group: 'Finance' },
    m13: { no: 'M13', name: 'Inventory & Warehouse', ar: 'المخزون والمستودعات', icon: 'inventory', group: 'Operations' },
    m14: { no: 'M14', name: 'Master Data & Workflow', ar: 'البيانات الرئيسية', icon: 'platform', group: 'Platform' }
  };
  var GROUP_ORDER = ['Overview', 'Finance', 'Operations', 'Commercial', 'People', 'Compliance', 'Platform'];
  var MOD_ORDER = ['m0', 'm1', 'm12', 'm9', 'm3', 'm2', 'm13', 'm4', 'm5', 'm6', 'm11', 'm7', 'm8', 'm10', 'm14'];

  var SCREENS = [], BY_ID = {}, current = null;

  /* ---------- boot ---------- */
  Shell.init = function (screens, conn) {
    Shell.conn = conn || { online: false };
    SCREENS = (screens || []).filter(function (s) { return s && s.id; });
    BY_ID = {};
    SCREENS.forEach(function (s) { BY_ID[s.id] = s; });

    /* headline figures the engine computes are overwritten before first paint */
    if (global.Flows && Flows.deriveKpis) { try { Flows.deriveKpis(SCREENS); } catch (e) { } }

    applyTheme(Store.get('theme', 'dark'));
    reflectConnection();
    buildNav();
    stampBuild();
    wireChrome();
    updatePeriod();

    global.addEventListener('hashchange', onRoute);
    onRoute();
  };

  /* ---------- connection + identity ---------- */
  function reflectConnection() {
    var c = Shell.conn || {}, el = document.getElementById('tb-conn'),
      t = document.getElementById('tb-conn-t');
    if (el && t) {
      el.classList.toggle('live', !!c.online);
      t.textContent = c.online ? ('Live · ' + (c.driver || 'database')) : 'Local dataset';
      el.title = c.online
        ? 'Connected to the API; every action is a server-side transaction'
        : 'Running from the bundled dataset — calculations happen in this browser';
    }
    if (c.user) {
      var av = document.querySelector('.tb-user .av'),
        who = document.querySelector('.tb-user .who');
      var initials = String(c.user.name || '').split(/\s+/).map(function (w) { return w.charAt(0); }).join('').slice(0, 2);
      if (av) av.textContent = initials.toUpperCase();
      if (who) who.innerHTML = '<b>' + F.esc(c.user.name) + '</b><span>' + F.esc(c.user.title || c.user.role) + '</span>';
      var so = document.getElementById('tb-signout');
      if (so) {
        so.hidden = false;
        so.addEventListener('click', async function () {
          try { await global.API.logout(); } catch (e) { }
          location.reload();
        });
      }
    }
  }

  /* ---------- build fingerprint ----------
     Read from the version stamped on our own script tags, so it reflects what
     the browser actually loaded rather than what is on disk. */
  function stampBuild() {
    var el = document.getElementById('sb-build');
    if (!el) return;
    var v = '';
    var tags = document.querySelectorAll('script[src*="?v="]');
    if (tags.length) {
      var m = /\?v=([0-9a-f]+)/.exec(tags[tags.length - 1].getAttribute('src') || '');
      if (m) v = m[1];
    }
    el.textContent = (v ? 'build ' + v + ' · ' : '') + SCREENS.length + ' screens';
  }

  /* ---------- nav ---------- */
  function screensFor(mod) {
    return SCREENS.filter(function (s) { return s.mod === mod; });
  }

  function buildNav() {
    var host = document.getElementById('sb-nav');
    if (!host) return;
    var html = '';
    GROUP_ORDER.forEach(function (g) {
      var mods = MOD_ORDER.filter(function (m) { return MODULES[m].group === g && screensFor(m).length; });
      if (!mods.length) return;
      html += '<div class="sb-group"><div class="sb-group-t">' + F.esc(g) + '</div>';
      mods.forEach(function (m) {
        var M = MODULES[m], list = screensFor(m);
        html += '<button class="sb-item" type="button" data-mod="' + m + '" data-go="' + F.esc(list[0].id) + '">' +
          Icon(M.icon, 'ico', 15) +
          '<span class="tx">' + F.esc(M.name) + '</span>' +
          '<span class="cnt">' + list.length + '</span></button>';
      });
      html += '</div>';
    });
    host.innerHTML = html;

    Array.prototype.forEach.call(host.querySelectorAll('[data-go]'), function (b) {
      b.addEventListener('click', function () {
        go(b.getAttribute('data-go'));
        document.getElementById('app').classList.remove('nav-open');
      });
    });
  }

  function markNav(mod) {
    Array.prototype.forEach.call(document.querySelectorAll('.sb-item'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-mod') === mod);
    });
  }

  /* ---------- routing ---------- */
  function onRoute() {
    var id = (location.hash || '').replace(/^#\/?/, '');
    if (!id || !BY_ID[id]) id = SCREENS.length ? SCREENS[0].id : '';
    if (!id) return;
    render(BY_ID[id]);
  }

  function go(id) {
    if (!BY_ID[id]) return;
    if (location.hash.replace(/^#\/?/, '') === id) { render(BY_ID[id]); return; }
    location.hash = '/' + id;
  }
  Shell.go = go;

  /* ---------- screen sub-nav ---------- */
  function subnav(screen) {
    var sibs = screensFor(screen.mod);
    if (sibs.length < 2) return '';
    return '<div class="subnav">' + sibs.map(function (s) {
      return '<button class="sn-i' + (s.id === screen.id ? ' on' : '') + '" type="button" data-go="' +
        F.esc(s.id) + '">' + F.esc(s.nav || s.title) + '</button>';
    }).join('') + '</div>';
  }

  /* ---------- render ---------- */
  function render(screen) {
    current = screen;
    var view = document.getElementById('view');
    if (!view) return;
    var M = MODULES[screen.mod] || MODULES.m0;

    markNav(screen.mod);
    crumb(M, screen);

    var kpis = (screen.kpis || []).map(function (k) {
      var deltaCls = k.intent === 'pos' ? 'pos' : k.intent === 'neg' ? 'neg' : '';
      var d = k.delta || '';
      var dir = /^\s*[-\u2212(]|\bdown\b|\bbelow\b|\bunder\b|\bbehind\b/i.test(d) ? 'dn'
        : /^\s*\+|\bup\b|\babove\b|\bover\b|\bahead\b/i.test(d) ? 'up' : '';
      return '<div class="kpi">' +
        '<span class="kpi-l">' + F.esc(k.label) + '</span>' +
        '<div class="kpi-row"><span class="kpi-v">' + F.esc(k.value) + '</span>' +
        (k.spark && k.spark.length > 1 ? Charts.spark(k.spark, k.intent) : '') + '</div>' +
        (k.delta ? '<span class="kpi-d ' + deltaCls + ' ' + dir + '"><i class="arrow"></i>' + F.esc(k.delta) + '</span>' :
          '<span class="kpi-d">&nbsp;</span>') +
        '</div>';
    }).join('');

    var html = '<div class="page">' +
      '<div class="page-head"><div class="ph-l">' +
      '<div class="ph-mod"><span class="mno">' + F.esc(M.no) + '</span><span class="mnm">' + F.esc(M.name) + '</span></div>' +
      '<div class="ph-title"><h1>' + F.esc(screen.title) + '</h1>' +
      (screen.titleAr ? '<span class="ar">' + F.esc(screen.titleAr) + '</span>' : '') + '</div>' +
      (screen.subtitle ? '<p class="ph-sub">' + F.esc(screen.subtitle) + '</p>' : '') +
      '</div><div class="ph-r">' +
      '<button class="btn" type="button" data-act="export">' + Icon('dl', 'ico', 14) + '<span>Export CSV</span></button>' +
      '<button class="btn" type="button" data-act="print">' + Icon('doc', 'ico', 14) + '<span>Print</span></button>' +
      '</div></div>' +
      subnav(screen) +
      (kpis ? '<div class="kpis">' + kpis + '</div>' : '') +
      Blocks.renderAll(screen.blocks) +
      '</div>';

    /* cross-dissolve: replace content, never slide the shell */
    var old = view.firstElementChild;
    if (old && !F.reduced()) {
      old.classList.add('leaving');
      setTimeout(function () { swap(); }, 130);
    } else { swap(); }

    function swap() {
      view.innerHTML = html;
      view.scrollTop = 0;
      wirePage(view);
      if (Flows && Flows.attach) Flows.attach(view);
      if (global.Tables && Tables.attach) Tables.attach(view);
      if (global.Interact && Interact.attach) Interact.attach(view);
      if (global.CalcUI && CalcUI.attach) CalcUI.attach(view);
      /* charts must be re-rendered at their real width or their type shrinks */
      if (Charts.fit) Charts.fit(view, screen.blocks);
    }
  }

  function wirePage(root) {
    Array.prototype.forEach.call(root.querySelectorAll('[data-go]'), function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-go')); });
    });
    Array.prototype.forEach.call(root.querySelectorAll('[data-act]'), function (b) {
      b.addEventListener('click', function () {
        var a = b.getAttribute('data-act');
        if (a === 'export' && global.Interact) global.Interact.exportCsv();
        if (a === 'print' && global.Interact) global.Interact.print();
      });
    });
  }

  function crumb(M, screen) {
    var c = document.getElementById('tb-crumb');
    if (!c) return;
    /* drop consecutive duplicates — "Overview / Group Overview / Group Overview" reads as a bug */
    var parts = [M.group, M.name, screen.nav || screen.title].filter(function (p, i, a) {
      return p && (i === 0 || p !== a[i - 1]);
    });
    c.innerHTML = parts.map(function (p, i) {
      return (i ? '<span class="sep">/</span>' : '') +
        '<span' + (i === parts.length - 1 ? ' class="cur"' : '') + '>' + F.esc(p) + '</span>';
    }).join('');
  }

  function updatePeriod() {
    var h = document.getElementById('tb-hijri');
    if (h) {
      var hj = F.hijri(new Date(Store.ORG.asOf + 'T12:00:00'));
      if (hj) h.textContent = hj; else h.remove();
    }
  }

  /* ---------- theme ---------- */
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t === 'light' ? 'light' : 'dark');
    Store.set('theme', t);
  }

  /* ---------- chrome wiring ---------- */
  function wireChrome() {
    var themeBtn = document.getElementById('tb-theme');
    if (themeBtn) themeBtn.addEventListener('click', function () {
      applyTheme(Store.get('theme') === 'light' ? 'dark' : 'light');
      if (current) render(current);
    });

    var langBtn = document.getElementById('tb-lang');
    if (langBtn) langBtn.addEventListener('click', function () {
      Shell.toast('Arabic interface — full RTL layout is specified in Module 11.6', 'info');
    });

    var tourBtn = document.getElementById('tb-tour');
    if (tourBtn) tourBtn.addEventListener('click', function () {
      if (global.Tour) global.Tour.isActive() ? global.Tour.stop() : global.Tour.start();
    });

    var burger = document.getElementById('tb-burger');
    if (burger) burger.addEventListener('click', function () {
      document.getElementById('app').classList.toggle('nav-open');
    });

    /* entity menu */
    var sw = document.getElementById('entity-switch'),
      menu = document.getElementById('entity-menu'),
      body = document.getElementById('entity-menu-body'),
      scrim = document.getElementById('entity-scrim');

    function openMenu() {
      body.innerHTML = Store.ORG.entities.map(function (e) {
        return '<button class="menu-item' + (e.id === Store.get('entity') ? ' on' : '') + '" type="button" data-ent="' + e.id + '">' +
          '<span class="mi-l"><span class="mi-t">' + F.esc(e.name) + '</span><span class="mi-m">' + F.esc(e.meta) + '</span></span>' +
          Icon('check', 'tick', 13) + '</button>';
      }).join('') + '<div class="menu-sep"></div>' +
        '<button class="menu-item" type="button" data-reset="1"><span class="mi-l">' +
        '<span class="mi-t">Reset demonstration data</span>' +
        '<span class="mi-m">Restores every document and log</span></span></button>';
      menu.hidden = false;
      Array.prototype.forEach.call(body.querySelectorAll('[data-ent]'), function (b) {
        b.addEventListener('click', function () {
          var id = b.getAttribute('data-ent');
          Store.set('entity', id);
          var ent = Store.ORG.entities.filter(function (x) { return x.id === id; })[0];
          document.getElementById('entity-label').textContent = ent.name;
          menu.hidden = true;
          Shell.toast('Reporting entity: ' + ent.name, 'info');
        });
      });
      body.querySelector('[data-reset]').addEventListener('click', async function () {
        menu.hidden = true;
        if (Shell.conn && Shell.conn.online) {
          try {
            await global.API.reset();
            Shell.toast('Demonstration reset on the server — reloading', 'pos');
            setTimeout(function () { location.reload(); }, 700);
            return;
          } catch (e) {
            Shell.toast('Reset refused: ' + e.message, 'warn');
            return;
          }
        }
        Store.reset();
        document.getElementById('entity-label').textContent = 'Group consolidated';
        Shell.toast('Demonstration data reset', 'pos');
        if (current) render(current);
      });
    }
    if (sw) {
      sw.addEventListener('click', openMenu);
      sw.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMenu(); } });
    }
    if (scrim) scrim.addEventListener('click', function () { menu.hidden = true; });

    /* command palette */
    var pal = document.getElementById('palette'),
      q = document.getElementById('pal-q'),
      res = document.getElementById('pal-results'),
      palScrim = document.getElementById('palette-scrim'),
      openBtn = document.getElementById('open-palette');
    var sel = 0, hits = [];

    function paint() {
      var term = (q.value || '').toLowerCase().trim();
      hits = SCREENS.filter(function (s) {
        if (!term) return true;
        if (!s.__hay) {
          var M = MODULES[s.mod] || {};
          /* index deep enough that a term a controller would type — "zakat",
             "aging", "GOSI", "retention" — finds the screen that shows it */
          /* NB: a detail block stores `columns` as a NUMBER (2 or 3) and a
             statement stores it as an array of strings, so guard the type. */
          var arr = function (v) { return Array.isArray(v) ? v : []; };
          var deep = (s.blocks || []).map(function (b) {
            var p = [b.title || '', b.subtitle || '', b.note || '', b.body || ''];
            arr(b.columns).forEach(function (c) { p.push(typeof c === 'string' ? c : (c && c.label) || ''); });
            arr(b.rows).forEach(function (r) { if (r && r.label) p.push(r.label); });
            arr(b.fields).forEach(function (f) { p.push((f && f.label) || ''); });
            arr(b.items).forEach(function (i) { p.push((i && i.title) || ''); });
            arr(b.steps).forEach(function (i) { p.push((i && i.label) || ''); });
            arr(b.rowLabels).forEach(function (l) { p.push(l); });
            return p.join(' ');
          }).join(' ');
          s.__hay = (s.title + ' ' + (s.nav || '') + ' ' + (s.subtitle || '') + ' ' +
            (M.name || '') + ' ' + (M.no || '') + ' ' + deep).toLowerCase();
        }
        return s.__hay.indexOf(term) !== -1;
      }).slice(0, 40);
      if (!hits.length) { res.innerHTML = '<div class="pal-empty">Nothing matches &ldquo;' + F.esc(q.value) + '&rdquo;</div>'; return; }
      var lastGroup = '';
      res.innerHTML = hits.map(function (s, i) {
        var M = MODULES[s.mod] || MODULES.m0;
        var head = '';
        if (M.name !== lastGroup) { head = '<div class="pal-sec">' + F.esc(M.no + ' · ' + M.name) + '</div>'; lastGroup = M.name; }
        return head + '<button class="pal-item' + (i === sel ? ' on' : '') + '" type="button" data-i="' + i + '">' +
          Icon(M.icon, 'ico', 14) + '<span class="t">' + F.esc(s.title) + '</span>' +
          '<span class="m">' + F.esc(s.nav || '') + '</span></button>';
      }).join('');
      Array.prototype.forEach.call(res.querySelectorAll('[data-i]'), function (b) {
        b.addEventListener('click', function () { choose(parseInt(b.getAttribute('data-i'), 10)); });
      });
    }
    function choose(i) { if (hits[i]) { closePal(); go(hits[i].id); } }
    function openPal() { pal.hidden = false; q.value = ''; sel = 0; paint(); q.focus(); }
    function closePal() { pal.hidden = true; }
    Shell.openPalette = openPal;

    if (openBtn) openBtn.addEventListener('click', openPal);
    if (palScrim) palScrim.addEventListener('click', closePal);
    if (q) {
      q.addEventListener('input', function () { sel = 0; paint(); });
      q.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, hits.length - 1); paint(); scrollSel(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); paint(); scrollSel(); }
        else if (e.key === 'Enter') { e.preventDefault(); choose(sel); }
        else if (e.key === 'Escape') { closePal(); }
      });
    }
    function scrollSel() {
      var on = res.querySelector('.pal-item.on');
      if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
    }

    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); pal.hidden ? openPal() : closePal(); }
      else if (e.key === 'Escape') { if (!pal.hidden) closePal(); if (!menu.hidden) menu.hidden = true; }
    });
  }

  /* ---------- toast ---------- */
  Shell.toast = function (msg, intent) {
    var host = document.getElementById('toast-host');
    if (!host) return;
    var t = F.el('div', 'toast', Icon(intent === 'warn' ? 'alert' : intent === 'pos' ? 'check' : 'info', 'ico', 14) +
      '<span>' + F.esc(msg) + '</span>');
    if (intent === 'warn') t.querySelector('.ico').style.color = 'var(--warn)';
    if (intent === 'pos') t.querySelector('.ico').style.color = 'var(--pos)';
    host.appendChild(t);
    setTimeout(function () {
      t.classList.add('out');
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 300);
    }, 4200);
  };

  /* the screen object IS the state, so an edit mutates it and only that panel repaints */
  Shell.currentScreen = function () { return current; };

  Shell.rerenderBlock = function (i) {
    var panel = document.querySelector('.panel[data-blk="' + i + '"]');
    if (!panel || !current) return;
    var tmp = F.el('div', '', Blocks.render(current.blocks[i], i));
    var fresh = tmp.firstElementChild;
    if (!fresh) return;
    fresh.style.animation = 'none';        /* a repaint is not an entrance */
    panel.parentNode.replaceChild(fresh, panel);
    wirePage(fresh);
    if (Flows && Flows.attach) Flows.attach(fresh);
    if (global.Tables && Tables.attach) Tables.attach(fresh);
    if (global.Interact && Interact.attach) Interact.attach(fresh);
    if (global.CalcUI && CalcUI.attach) CalcUI.attach(fresh);
    if (Charts.fit) Charts.fit(fresh.parentNode || fresh, current.blocks);
  };

  /* keep charts honest when the window changes size */
  var rzT = null;
  global.addEventListener('resize', function () {
    clearTimeout(rzT);
    rzT = setTimeout(function () {
      var view = document.getElementById('view');
      if (view && current && Charts.fit) Charts.fit(view, current.blocks);
    }, 180);
  }, { passive: true });

  Shell.refreshBadges = function () { /* live counters re-read on next render */ };
  Shell.MODULES = MODULES;
  Shell.screens = function () { return SCREENS; };

  global.Shell = Shell;
})(window);
