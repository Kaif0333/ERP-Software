/* ══════════════════════════════════════════════════════════════
   tables.js — makes every table behave like a real finance grid:
   click-to-sort, live filter, and click-a-row to drill into it.
   A controller expects to interrogate a number, not just read it.
   ══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var F = global.Fmt, Icon = global.Icon;
  var T = {};

  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    var s = String(v).replace(/[,\s]/g, '');
    var neg = /^\((.*)\)$/.test(s);
    if (neg) s = s.replace(/^\(|\)$/g, '');
    s = s.replace(/[^0-9.\-]/g, '');
    if (s === '' || s === '-' || s === '.') return null;
    var n = parseFloat(s);
    if (!isFinite(n)) return null;
    return neg ? -n : n;
  }

  /* ---------- sort ---------- */
  function sortBy(table, ci, dir) {
    var tbody = table.tBodies[0];
    if (!tbody) return;
    var rows = Array.prototype.slice.call(tbody.rows).filter(function (r) { return r.cells.length > ci; });
    rows.sort(function (a, b) {
      var av = a.cells[ci].getAttribute('data-v'), bv = b.cells[ci].getAttribute('data-v');
      var an = num(av), bn = num(bv);
      var r;
      if (an !== null && bn !== null) r = an - bn;
      else r = String(av || '').localeCompare(String(bv || ''), undefined, { numeric: true, sensitivity: 'base' });
      return dir === 'desc' ? -r : r;
    });
    /* re-append without re-running the entrance cascade — sorting is routine,
       and re-staggering on every click makes the app feel expensive */
    rows.forEach(function (r) { r.classList.remove('row-anim'); r.style.animationDelay = ''; tbody.appendChild(r); });
  }

  /* ---------- filter ---------- */
  function applyFilter(table, term, countEl) {
    var tbody = table.tBodies[0];
    if (!tbody) return;
    var t = term.toLowerCase().trim();
    var shown = 0;
    Array.prototype.forEach.call(tbody.rows, function (r) {
      var hit = !t || r.textContent.toLowerCase().indexOf(t) !== -1;
      r.hidden = !hit;
      if (hit) shown++;
    });
    if (countEl) countEl.textContent = shown + (t ? ' of ' + tbody.rows.length : '') + ' rows';
    var empty = table.parentNode.querySelector('.tbl-none');
    if (shown === 0) {
      if (!empty) {
        empty = F.el('div', 'tbl-none empty', 'No rows match &ldquo;' + F.esc(term) + '&rdquo;');
        table.parentNode.appendChild(empty);
      } else { empty.innerHTML = 'No rows match &ldquo;' + F.esc(term) + '&rdquo;'; empty.hidden = false; }
    } else if (empty) { empty.hidden = true; }
  }

  /* ---------- drill-down drawer ---------- */
  function drawer(headers, cells, title) {
    close();
    var wrap = F.el('div', 'drw-wrap');
    var fields = headers.map(function (h, i) {
      var c = cells[i];
      if (!c) return '';
      var isNum = c.classList.contains('num');
      return '<div class="df"><span class="df-l">' + F.esc(h) + '</span>' +
        '<span class="df-v' + (isNum ? ' mono' : '') + '">' + c.innerHTML + '</span></div>';
    }).join('');
    wrap.innerHTML = '<div class="drw-scrim"></div><aside class="drw" role="dialog" aria-label="Row detail">' +
      '<div class="drw-head"><div class="drw-h-l"><span class="eyebrow">Row detail</span>' +
      '<h3>' + F.esc(title) + '</h3></div>' +
      '<button class="drw-x" type="button" aria-label="Close">' +
      '<svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M5 5l8 8M13 5l-8 8"/></svg></button></div>' +
      '<div class="drw-body"><div class="detail c2">' + fields + '</div>' +
      '<div class="drw-foot">' + Icon('info', 'ico', 13) +
      '<span>In the delivered system this opens the source document and its full posting history.</span></div>' +
      '</div></aside>';
    document.body.appendChild(wrap);
    wrap.querySelector('.drw-scrim').addEventListener('click', close);
    wrap.querySelector('.drw-x').addEventListener('click', close);
    document.addEventListener('keydown', esc);
    setTimeout(function () { var b = wrap.querySelector('.drw-x'); if (b) b.focus(); }, 60);
  }
  function esc(e) { if (e.key === 'Escape') close(); }
  function close() {
    var w = document.querySelector('.drw-wrap');
    if (!w) return;
    document.removeEventListener('keydown', esc);
    w.classList.add('out');
    setTimeout(function () { if (w.parentNode) w.parentNode.removeChild(w); }, 220);
  }
  T.closeDrawer = close;

  /* ---------- attach ---------- */
  T.attach = function (root) {
    Array.prototype.forEach.call(root.querySelectorAll('table.tbl'), function (table) {
      if (table.__wired) return;
      table.__wired = true;

      var headers = Array.prototype.map.call(table.tHead ? table.tHead.rows[0].cells : [],
        function (th) { return th.textContent.trim(); });

      /* sort */
      Array.prototype.forEach.call(table.querySelectorAll('th.sortable'), function (th) {
        th.addEventListener('click', function () {
          var ci = parseInt(th.getAttribute('data-c'), 10);
          var cur = th.getAttribute('data-dir');
          var dir = cur === 'asc' ? 'desc' : 'asc';
          Array.prototype.forEach.call(table.querySelectorAll('th'), function (o) {
            o.removeAttribute('data-dir'); o.classList.remove('sorted');
          });
          th.setAttribute('data-dir', dir);
          th.classList.add('sorted');
          sortBy(table, ci, dir);
        });
      });

      /* filter */
      var panel = table.closest('.p-body') || table.parentNode.parentNode;
      var q = panel ? panel.querySelector('.tbl-q') : null;
      var countEl = panel ? panel.querySelector('.tbl-count') : null;
      if (q) {
        q.addEventListener('input', function () { applyFilter(table, q.value, countEl); });
        q.addEventListener('keydown', function (e) {
          if (e.key === 'Escape') { q.value = ''; applyFilter(table, '', countEl); q.blur(); }
        });
      }

      /* drill-down */
      var tbody = table.tBodies[0];
      if (!tbody) return;
      Array.prototype.forEach.call(tbody.rows, function (tr) {
        if (!tr.cells.length || tr.cells[0].querySelector('.empty')) return;
        tr.classList.add('drillable');
        function open() {
          drawer(headers, Array.prototype.slice.call(tr.cells), tr.cells[0].textContent.trim() || 'Detail');
        }
        tr.addEventListener('click', open);
        tr.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); open(); }
        });
      });
    });
  };

  global.Tables = T;
})(window);
