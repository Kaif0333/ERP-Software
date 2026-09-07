/* ══════════════════════════════════════════════════════════════
   format.js — numbers, currency, dates, Hijri, small utilities
   ══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var F = {};

  /* ---------- primitives ---------- */
  F.isNum = function (v) { return typeof v === 'number' && isFinite(v); };

  F.group = function (n, dp) {
    dp = dp == null ? 0 : dp;
    if (!F.isNum(n)) return String(n == null ? '' : n);
    var neg = n < 0, a = Math.abs(n);
    var s = a.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
    return neg ? '(' + s + ')' : s;
  };

  /** Full SAR amount, 2dp, negatives bracketed. */
  F.sar = function (n) { return F.group(n, 2); };
  /** SAR, no decimals. */
  F.sar0 = function (n) { return F.group(n, 0); };

  /** Compact: 487,200,000 -> "487.2M". Used for axes and KPI values. */
  F.compact = function (n, dp) {
    if (!F.isNum(n)) return String(n == null ? '' : n);
    var neg = n < 0, a = Math.abs(n), s;
    if (a >= 1e9) s = (a / 1e9).toFixed(dp == null ? 2 : dp) + 'B';
    else if (a >= 1e6) s = (a / 1e6).toFixed(dp == null ? 1 : dp) + 'M';
    else if (a >= 1e3) s = (a / 1e3).toFixed(dp == null ? 1 : dp) + 'K';
    else s = a.toFixed(0);
    s = s.replace(/\.0+([BMK])$/, '$1').replace(/(\.\d*[1-9])0+([BMK])$/, '$1$2');
    return (neg ? '-' : '') + s;
  };

  F.pct = function (n, dp) {
    if (!F.isNum(n)) return String(n == null ? '' : n);
    return n.toFixed(dp == null ? 1 : dp) + '%';
  };

  F.signed = function (n, dp) {
    if (!F.isNum(n)) return String(n == null ? '' : n);
    return (n > 0 ? '+' : n < 0 ? '-' : '') + Math.abs(n).toFixed(dp == null ? 1 : dp);
  };

  /* ---------- dates ---------- */
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  F.date = function (v) {
    if (!v) return '';
    if (typeof v === 'string' && !/^\d{4}-\d{2}-\d{2}/.test(v)) return v;
    var d = v instanceof Date ? v : new Date(v);
    if (isNaN(d.getTime())) return String(v);
    return d.getDate() + ' ' + MON[d.getMonth()] + ' ' + d.getFullYear();
  };

  var _hijriFmt = null, _hijriTried = false;
  /** Umm al-Qura Hijri date. Falls back gracefully if the calendar is unavailable. */
  F.hijri = function (v) {
    var d = v instanceof Date ? v : new Date(v || Date.now());
    if (isNaN(d.getTime())) return '';
    if (!_hijriTried) {
      _hijriTried = true;
      try {
        _hijriFmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura',
          { day: 'numeric', month: 'long', year: 'numeric' });
        /* verify it actually switched calendars */
        if (!/\d/.test(_hijriFmt.format(d))) _hijriFmt = null;
      } catch (e) { _hijriFmt = null; }
    }
    if (!_hijriFmt) return '';
    try {
      return _hijriFmt.format(d).replace(/\s*AH\s*$/, '').trim();
    } catch (e) { return ''; }
  };

  /* ---------- cell formatting ---------- */
  /**
   * Format a table cell by declared column format.
   * Returns { html, cls } so the renderer stays dumb.
   */
  F.cell = function (val, fmt, colorSign) {
    var cls = [], html = '';
    /* Sign colouring is OPT-IN per column. Colour belongs on variance and
       exception columns; a balance is not "bad" because it is negative. */
    function sign(v) { if (colorSign && F.isNum(v) && v < 0) cls.push('neg'); else if (colorSign && F.isNum(v) && v > 0) cls.push('pos'); }
    if (val === null || val === undefined || val === '') {
      return { html: '<span class="muted">&mdash;</span>', cls: fmt === 'text' ? [] : ['r'] };
    }
    switch (fmt) {
      case 'sar':
        cls.push('num', 'r'); sign(val);
        html = F.sar(val); break;
      case 'sar0':
        cls.push('num', 'r'); sign(val);
        html = F.sar0(val); break;
      case 'num':
        cls.push('num', 'r'); sign(val);
        html = F.group(val, 0); break;
      case 'pct':
        cls.push('num', 'r'); sign(val);
        html = F.isNum(val) ? F.pct(val) : F.esc(val); break;
      case 'mono':
        cls.push('mono'); html = F.esc(val); break;
      case 'date':
        cls.push('mono'); html = F.esc(F.date(val)); break;
      case 'badge': {
        var b = (val && typeof val === 'object') ? val : { text: val, intent: 'muted' };
        cls.push('c');
        html = '<span class="badge ' + F.esc(b.intent || 'muted') + '">' + F.esc(b.text) + '</span>';
        break;
      }
      case 'bar': {
        var o = (val && typeof val === 'object') ? val : { value: Number(val) || 0, label: '' };
        var v = Math.max(0, Math.min(100, Number(o.value) || 0));
        cls.push('r');
        html = '<span class="cellbar">' +
          '<span class="pctv">' + F.esc(o.label != null && o.label !== '' ? o.label : F.pct(v, 0)) + '</span>' +
          '<span class="track"><span class="fill ' + F.esc(o.intent || '') + '" style="width:' + v + '%"></span></span>' +
          '</span>';
        break;
      }
      default:
        html = F.esc(val);
    }
    return { html: html, cls: cls };
  };

  /* ---------- html ---------- */
  var ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  F.esc = function (s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[&<>"']/g, function (c) { return ENT[c]; });
  };

  F.el = function (tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  };

  F.slug = function (s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  };

  /* ---------- motion ---------- */
  F.reduced = function () {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
    catch (e) { return false; }
  };

  /** Animated count-up on a node whose final text is already computed. */
  F.countUp = function (node, to, render, ms) {
    if (!node) return;
    if (F.reduced()) { node.textContent = render(to); return; }
    ms = ms || 850;
    var from = 0, t0 = null;
    function step(t) {
      if (t0 === null) t0 = t;
      var p = Math.min(1, (t - t0) / ms);
      /* easeOutExpo — settles decisively, no lingering tail */
      var e = p === 1 ? 1 : 1 - Math.pow(2, -9 * p);
      node.textContent = render(from + (to - from) * e);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  };

  /** Parse a pre-formatted KPI string into {prefix, number, suffix} for count-up. */
  F.splitValue = function (s) {
    var m = String(s).match(/^([^0-9\-]*)(-?[\d,]*\.?\d+)(.*)$/);
    if (!m) return null;
    var n = parseFloat(m[2].replace(/,/g, ''));
    if (!isFinite(n)) return null;
    var dp = (m[2].split('.')[1] || '').length;
    var grouped = m[2].indexOf(',') !== -1;
    return { prefix: m[1], n: n, suffix: m[3], dp: dp, grouped: grouped };
  };

  global.Fmt = F;
})(window);
