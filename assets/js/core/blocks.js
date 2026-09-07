/* ══════════════════════════════════════════════════════════════
   blocks.js — one renderer for every screen block.
   Screens are declarative data; this is the only place that
   knows about markup. That is what keeps 40+ screens coherent.
   ══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var F = global.Fmt, Charts = global.Charts, Icon = global.Icon;
  var B = {};

  var DEFAULT_SPAN = {
    table: 12, statement: 12, chart: 6, detail: 6, timeline: 6,
    board: 12, invoice: 12, list: 6, matrix: 12, gauge: 12, note: 12
  };

  function esc(s) { return F.esc(s); }

  function head(b, extra) {
    if (!b.title && !b.subtitle) return '';
    return '<div class="p-head"><div class="p-head-l">' +
      (b.title ? '<div class="p-title">' + esc(b.title) + '</div>' : '') +
      (b.subtitle ? '<div class="p-sub">' + esc(b.subtitle) + '</div>' : '') +
      '</div>' + (extra ? '<div class="p-head-r">' + extra + '</div>' : '') + '</div>';
  }

  function badgesFor(b) {
    if (!b.badges || !b.badges.length) return '';
    return b.badges.map(function (x) {
      return '<span class="badge ' + esc(x.intent || 'muted') + '">' + esc(x.text) + '</span>';
    }).join('');
  }

  /* ═══════════ TABLE ═══════════ */
  function table(b) {
    var cols = b.columns || [], rows = b.rows || [];
    if (!cols.length) return '<div class="empty">No columns defined</div>';

    var th = cols.map(function (c, ci) {
      var cls = [];
      if (c.align === 'right') cls.push('r');
      else if (c.align === 'center') cls.push('c');
      cls.push('sortable');
      var w = c.width ? ' style="width:' + esc(c.width) + '"' : '';
      return '<th class="' + cls.join(' ') + '" data-c="' + ci + '"' + w +
        '><span class="th-in">' + esc(c.label) + '<span class="th-ar"></span></span></th>';
    }).join('');

    var tb = rows.map(function (r, ri) {
      var tds = cols.map(function (c, ci) {
        var raw = r[c.key];
        var out = F.cell(raw, c.format || 'text', c.colorSign || c.variance);
        var cls = out.cls.slice();
        if (c.align === 'right' && cls.indexOf('r') === -1) cls.push('r');
        if (c.align === 'center' && cls.indexOf('c') === -1) cls.push('c');
        if (ci === 0 && (c.format === 'text' || !c.format)) cls.push('k');
        if (r._dim) cls.push('dim');
        /* raw value carried for sorting and for the drill-down drawer */
        var sv = (raw && typeof raw === 'object') ? (raw.text !== undefined ? raw.text : raw.value) : raw;
        return '<td' + (cls.length ? ' class="' + cls.join(' ') + '"' : '') +
          ' data-v="' + esc(sv === null || sv === undefined ? '' : sv) + '">' + out.html + '</td>';
      }).join('');
      /* stagger capped at index 8 — the cascade always ends inside 240ms */
      var delay = ' style="animation-delay:' + (Math.min(ri, 8) * 26) + 'ms"';
      return '<tr class="row-anim" data-i="' + ri + '" tabindex="0"' + delay + '>' + tds + '</tr>';
    }).join('');

    var tools = rows.length > 9
      ? '<div class="tbl-tools"><span class="tbl-ico">' + Icon('filter', 'ico', 13) + '</span>' +
      '<input class="tbl-q" type="text" placeholder="Filter ' + rows.length + ' rows" spellcheck="false" aria-label="Filter rows">' +
      '<span class="tbl-count">' + rows.length + ' rows</span></div>'
      : '';

    var tf = '';
    if (b.totals) {
      tf = '<tfoot><tr>' + cols.map(function (c, ci) {
        var v = b.totals[c.key];
        if (v === undefined || v === null || v === '') {
          return '<td' + (ci === 0 ? ' class="lbl"' : '') + '>' + (ci === 0 ? esc(b.totalsLabel || 'Total') : '') + '</td>';
        }
        var out = F.cell(v, c.format || 'text', c.colorSign || c.variance);
        var cls = out.cls.slice();
        if (ci === 0) cls.push('lbl');
        if (c.align === 'right' && cls.indexOf('r') === -1) cls.push('r');
        return '<td class="' + cls.join(' ') + '">' + out.html + '</td>';
      }).join('') + '</tr></tfoot>';
    }

    return tools + '<div class="tbl-scroll"><table class="tbl"><thead><tr>' + th + '</tr></thead><tbody>' +
      (tb || '<tr><td colspan="' + cols.length + '"><div class="empty">No rows</div></td></tr>') +
      '</tbody>' + tf + '</table></div>';
  }

  /* ═══════════ STATEMENT ═══════════ */
  function statement(b) {
    var cols = b.columns || [''];
    var rows = b.rows || [];
    var th = '<th>' + esc(b.rowHeader || 'Line item') + '</th>' +
      cols.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('');

    var body = rows.map(function (r) {
      var kind = r.kind || 'line';
      if (kind === 'spacer') return '<tr class="spacer"><td colspan="' + (cols.length + 1) + '"></td></tr>';
      var cls = [kind, 'lv' + (r.level || 0)].join(' ');
      var lb = '<div class="stmt-lb"><span>' + esc(r.label) + '</span>' +
        (r.labelAr ? '<span class="ar">' + esc(r.labelAr) + '</span>' : '') + '</div>';
      if (kind === 'header') {
        return '<tr class="' + cls + '"><td class="lb" colspan="' + (cols.length + 1) + '">' + esc(r.label) + '</td></tr>';
      }
      var vals = (r.values || []).map(function (v) {
        var neg = F.isNum(v) && v < 0;
        return '<td class="v' + (neg ? ' neg' : '') + '">' + (F.isNum(v) ? F.sar0(v) : esc(v)) + '</td>';
      }).join('');
      while ((r.values || []).length < cols.length) { vals += '<td class="v"></td>'; r.values = (r.values || []).concat([null]); }
      return '<tr class="' + cls + '"><td class="lb">' + lb + '</td>' + vals + '</tr>';
    }).join('');

    return '<div class="tbl-scroll"><table class="stmt"><thead><tr>' + th + '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }

  /* ═══════════ DETAIL ═══════════ */
  function detail(b) {
    var n = b.columns === 3 ? 3 : 2;
    var f = (b.fields || []).map(function (x) {
      var cls = 'df-v' + (x.mono ? ' mono' : '') + (x.ar ? ' ar' : '') + (x.intent ? ' ' + x.intent : '');
      var val = x.badge
        ? '<span class="badge ' + esc(x.intent || 'muted') + '">' + esc(x.value) + '</span>'
        : esc(x.value);
      return '<div class="df"><span class="df-l">' + esc(x.label) + '</span><span class="' + cls + '">' + val + '</span></div>';
    }).join('');
    return '<div class="detail c' + n + '">' + f + '</div>';
  }

  /* ═══════════ TIMELINE ═══════════ */
  function timeline(b) {
    var glyph = {
      done: Icon('check', 'ic', 11),
      active: '<span class="pip"></span>',
      todo: '<span class="pip" style="opacity:.45"></span>',
      blocked: Icon('alert', 'ic', 11)
    };
    return '<div class="tl">' + (b.steps || []).map(function (s, i) {
      var st = s.state || 'todo';
      return '<div class="tl-step ' + esc(st) + '" style="animation:riseIn .4s ' + (i * 45) + 'ms var(--e-out) both">' +
        '<div class="tl-node">' + (glyph[st] || glyph.todo) + '</div>' +
        '<div class="tl-body"><span class="tl-t">' + esc(s.label) + '</span>' +
        (s.meta ? '<span class="tl-m">' + esc(s.meta) + '</span>' : '') + '</div>' +
        '<div class="tl-d">' + esc(s.date || '') + '</div></div>';
    }).join('') + '</div>';
  }

  /* ═══════════ BOARD ═══════════ */
  function board(b) {
    return '<div class="board">' + (b.columns || []).map(function (c, ci) {
      var cards = (c.cards || []).map(function (k, i) {
        return '<div class="bd-card" style="animation-delay:' + (ci * 40 + i * 30) + 'ms">' +
          '<div class="bd-t">' + esc(k.title) + '</div>' +
          (k.sub ? '<div class="bd-s">' + esc(k.sub) + '</div>' : '') +
          '<div class="bd-f">' +
          (k.tag ? '<span class="badge ' + esc(k.intent || 'muted') + '">' + esc(k.tag) + '</span>' : '<span></span>') +
          (k.amount ? '<span class="bd-a">' + esc(k.amount) + '</span>' : '') +
          '</div></div>';
      }).join('');
      return '<div class="bd-col"><div class="bd-head"><span class="bd-n">' + esc(c.name) + '</span>' +
        '<span class="bd-m">' + esc(c.meta || '') + '</span></div>' +
        '<div class="bd-cards">' + cards + '</div></div>';
    }).join('') + '</div>';
  }

  /* ═══════════ LIST ═══════════ */
  function list(b) {
    return '<div class="lst">' + (b.items || []).map(function (x) {
      return '<div class="lst-i"><span class="lst-b ' + esc(x.intent || '') + '"></span>' +
        '<span class="lst-l"><span class="lst-t">' + esc(x.title) + '</span>' +
        (x.meta ? '<span class="lst-m">' + esc(x.meta) + '</span>' : '') + '</span>' +
        (x.right ? '<span class="lst-r">' + esc(x.right) + '</span>' : '') + '</div>';
    }).join('') + '</div>';
  }

  /* ═══════════ MATRIX ═══════════ */
  function matrix(b) {
    var head = '<tr><th class="rowh"></th>' + (b.colLabels || []).map(function (c) {
      return '<th>' + esc(c) + '</th>';
    }).join('') + '</tr>';
    var body = (b.rowLabels || []).map(function (r, ri) {
      var cells = ((b.cells || [])[ri] || []).map(function (c) {
        var o = (c && typeof c === 'object') ? c : { v: c, intent: 'muted' };
        return '<td><span class="mx-cell ' + esc(o.intent || 'muted') + '">' + esc(o.v) + '</span></td>';
      }).join('');
      return '<tr><td class="rowh">' + esc(r) + '</td>' + cells + '</tr>';
    }).join('');
    return '<div class="mx-scroll"><table class="mx"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
  }

  /* ═══════════ GAUGE ═══════════ */
  function gauge(b) {
    var R = 38, C = 2 * Math.PI * R;
    return '<div class="gauges">' + (b.items || []).map(function (g, i) {
      var v = Math.max(0, Math.min(100, Number(g.value) || 0));
      var col = g.intent === 'pos' ? 'var(--pos)' : g.intent === 'neg' ? 'var(--neg)' :
        g.intent === 'warn' ? 'var(--warn)' : g.intent === 'info' ? 'var(--info)' : 'var(--brass)';
      var dash = (v / 100) * C;
      return '<div class="ga"><span class="ga-l">' + esc(g.label) + '</span>' +
        '<div class="ga-c"><svg width="88" height="88" viewBox="0 0 88 88">' +
        '<circle class="ga-track" cx="44" cy="44" r="' + R + '"/>' +
        '<circle class="ga-fill" cx="44" cy="44" r="' + R + '" stroke="' + col +
        '" stroke-dasharray="' + dash.toFixed(2) + ' ' + C.toFixed(2) + '" stroke-dashoffset="0" ' +
        'style="animation-delay:' + (i * 90) + 'ms"/>' +
        '</svg><span class="ga-v">' + esc(g.display || (Math.round(v) + '%')) + '</span></div>' +
        (g.caption ? '<span class="ga-cap">' + esc(g.caption) + '</span>' : '') + '</div>';
    }).join('') + '</div>';
  }

  /* ═══════════ NOTE ═══════════ */
  function note(b) {
    var ic = b.intent === 'warn' ? 'alert' : b.intent === 'pos' ? 'check' : 'info';
    /* The panel header already carries b.title. Repeating it inside the note
       printed every heading twice on 45 screens. */
    return '<div class="note-blk ' + esc(b.intent || 'info') + '">' + Icon(ic, 'ico', 15) +
      '<div class="note-l"><span class="note-b">' + esc(b.body) + '</span></div></div>';
  }

  /* ═══════════ ZATCA INVOICE ═══════════ */

  /** Real ZATCA Phase-1/2 QR payload: TLV tags 1–5, Base64 encoded. */
  function zatcaTLV(sellerAr, vatNo, isoTs, total, vatAmt) {
    function utf8(str) {
      var out = [], s = unescape(encodeURIComponent(String(str)));
      for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 0xff);
      return out;
    }
    var bytes = [];
    [[1, sellerAr], [2, vatNo], [3, isoTs], [4, total], [5, vatAmt]].forEach(function (p) {
      var v = utf8(p[1]);
      bytes.push(p[0] & 0xff, v.length & 0xff);
      for (var i = 0; i < v.length; i++) bytes.push(v[i]);
    });
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    try { return btoa(bin); } catch (e) { return ''; }
  }

  /**
   * QR-styled matrix. Deterministic from the payload so it is stable across
   * renders, with correct finder/timing/alignment geometry. Representational:
   * the authoritative, verifiable payload is printed beneath as Base64 TLV.
   */
  function qrGlyph(payload) {
    var N = 29, cell = 100 / N;
    /* FNV-1a over the payload → deterministic module fill */
    var h = 2166136261 >>> 0;
    for (var i = 0; i < payload.length; i++) {
      h ^= payload.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0;
    }
    function rnd() { h ^= h << 13; h >>>= 0; h ^= h >> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; }

    function inFinder(x, y) {
      return (x < 7 && y < 7) || (x >= N - 7 && y < 7) || (x < 7 && y >= N - 7);
    }
    function inFinderPad(x, y) {
      return (x < 8 && y < 8) || (x >= N - 8 && y < 8) || (x < 8 && y >= N - 8);
    }
    function inAlign(x, y) { return x >= N - 9 && x <= N - 5 && y >= N - 9 && y <= N - 5; }

    var r = '';
    /* data modules */
    for (var y = 0; y < N; y++) {
      for (var x = 0; x < N; x++) {
        if (inFinderPad(x, y) || inAlign(x, y)) continue;
        if (x === 6 || y === 6) { if ((x + y) % 2 === 0) r += rect(x, y); continue; } /* timing */
        if (rnd() > 0.5) r += rect(x, y);
      }
    }
    /* finders */
    [[0, 0], [N - 7, 0], [0, N - 7]].forEach(function (p) {
      r += box(p[0], p[1], 7, 7) + boxHollow(p[0] + 1, p[1] + 1, 5, 5) + box(p[0] + 2, p[1] + 2, 3, 3);
    });
    /* alignment */
    r += box(N - 9, N - 9, 5, 5) + boxHollow(N - 8, N - 8, 3, 3) + box(N - 7, N - 7, 1, 1);

    function rect(x, y) {
      return '<rect x="' + (x * cell).toFixed(3) + '" y="' + (y * cell).toFixed(3) +
        '" width="' + cell.toFixed(3) + '" height="' + cell.toFixed(3) + '"/>';
    }
    function box(x, y, w, hh) {
      return '<rect x="' + (x * cell).toFixed(3) + '" y="' + (y * cell).toFixed(3) +
        '" width="' + (w * cell).toFixed(3) + '" height="' + (hh * cell).toFixed(3) + '"/>';
    }
    function boxHollow(x, y, w, hh) {
      return '<rect x="' + (x * cell).toFixed(3) + '" y="' + (y * cell).toFixed(3) +
        '" width="' + (w * cell).toFixed(3) + '" height="' + (hh * cell).toFixed(3) +
        '" fill="var(--bg-0)"/>';
    }
    return '<svg viewBox="0 0 100 100" shape-rendering="crispEdges" aria-label="ZATCA QR"><g fill="var(--ink-0)">' + r + '</g></svg>';
  }

  function invoice(b) {
    var v = b.invoice || {};
    var tlv = zatcaTLV(v.sellerNameAr || '', v.sellerVat || '', v.isoTimestamp || '', String(v.total || ''), String(v.vatAmount || ''));

    var meta = (v.meta || []).map(function (m) {
      return '<div class="icf"><span class="l">' + esc(m.label) + '</span><span class="v">' + esc(m.value) + '</span></div>';
    }).join('');

    var lines = (v.lines || []).map(function (l, li) {
      return '<tr><td class="l">' + esc(l.desc) +
        (l.descAr ? '<span class="ar">' + esc(l.descAr) + '</span>' : '') + '</td>' +
        '<td><span class="ed" data-edit="qty" data-line="' + li + '" tabindex="0" role="button" ' +
        'title="Click to change the quantity">' + esc(l.qty) + '</span>' +
        (l.uom ? ' <span class="uom">' + esc(l.uom) + '</span>' : '') + '</td>' +
        '<td><span class="ed" data-edit="unit" data-line="' + li + '" tabindex="0" role="button" ' +
        'title="Click to change the unit price">' + F.sar(l.unit) + '</span></td>' +
        '<td>' + F.sar(l.net) + '</td>' +
        '<td>' + esc(l.vatRate) + '</td>' +
        '<td>' + F.sar(l.vat) + '</td>' +
        '<td>' + F.sar(l.total) + '</td></tr>';
    }).join('');

    var chain = (v.chain || []).map(function (c) {
      return '<div class="icf"><span class="l">' + esc(c.label) + '</span><span class="v">' + esc(c.value) + '</span></div>';
    }).join('');

    function party(role, roleAr, name, nameAr, vat, cr, addr) {
      if (!name) return '';
      return '<div class="inv-party">' +
        '<span class="pr">' + esc(role) + ' <span class="ar">' + esc(roleAr) + '</span></span>' +
        '<span class="nm">' + esc(name) + '</span>' +
        (nameAr ? '<span class="nm-ar ar">' + esc(nameAr) + '</span>' : '') +
        (vat ? '<span class="ln">VAT ' + esc(vat) + (cr ? ' &nbsp;·&nbsp; CR ' + esc(cr) : '') + '</span>' : '') +
        (addr ? '<span class="ln">' + esc(addr) + '</span>' : '') +
        '</div>';
    }

    return '<div class="inv">' +
      '<div class="inv-top">' +
      '<div class="inv-parties">' +
      party('Seller', 'البائع', v.sellerName, v.sellerNameAr, v.sellerVat, v.sellerCr, v.sellerAddress) +
      party('Buyer', 'المشتري', v.buyerName, v.buyerNameAr, v.buyerVat, v.buyerCr, v.buyerAddress) +
      '</div>' +
      '<div class="inv-stamp">' +
      '<span class="inv-type">' + esc(v.docType || 'Tax Invoice') +
      (v.docTypeAr ? '<br><span class="ar" style="letter-spacing:0">' + esc(v.docTypeAr) + '</span>' : '') + '</span>' +
      '<div class="inv-qr">' + (global.QR ? global.QR.svg(tlv) : '') + '</div>' +
      '<span class="inv-qr-cap">Scan to verify</span>' +
      '</div></div>' +
      (meta ? '<div class="inv-meta">' + meta + '</div>' : '') +
      '<div class="tbl-scroll"><table class="inv-lines"><thead><tr>' +
      '<th class="l">Description</th><th>Qty</th><th>Unit price</th><th>Net</th><th>VAT %</th><th>VAT</th><th>Total</th>' +
      '</tr></thead><tbody>' + lines + '</tbody></table></div>' +
      '<div class="inv-tot"><div class="inv-tot-in">' +
      '<div class="itr"><span>Total excluding VAT</span><span class="v">' + F.sar(v.net) + '</span></div>' +
      (v.discount ? '<div class="itr"><span>Discount</span><span class="v">(' + F.sar(Math.abs(v.discount)) + ')</span></div>' : '') +
      '<div class="itr"><span>Total VAT (' + (F.isNum(v.vatRatePct) ? v.vatRatePct : 15) + '%)</span><span class="v">' + F.sar(v.vatAmount) + '</span></div>' +
      '<div class="itr grand"><span>Total due &nbsp;<span class="ar">الإجمالي</span></span><span class="v">SAR ' + F.sar(v.total) + '</span></div>' +
      '</div></div>' +
      '<div class="inv-chain">' + chain +
      '<div class="icf" style="grid-column:1/-1"><span class="l">QR payload — TLV tags 1–5, Base64</span><span class="v">' + esc(tlv) + '</span></div>' +
      '</div></div>';
  }

  /* ═══════════ RUNNER — a live action the client can trigger ═══════════ */
  function runner(b) {
    return '<div class="runner">' +
      '<div class="run-lead">' +
      '<p class="run-body">' + esc(b.body || '') + '</p>' +
      '<button class="btn pri run-btn" type="button" data-flow="' + esc(b.action) + '">' +
      Icon('chev', 'ico', 14) + '<span>' + esc(b.cta || 'Run') + '</span></button>' +
      '</div>' +
      '<div class="runner-out"></div>' +
      '</div>';
  }

  /* ═══════════ ENTRY ═══════════ */
  var RENDER = {
    table: table, statement: statement, detail: detail, timeline: timeline,
    board: board, list: list, matrix: matrix, gauge: gauge, note: note,
    invoice: invoice, runner: runner,
    /* the sandbox form; its own module owns the markup and the wiring */
    calc: function (b) {
      return global.CalcUI ? global.CalcUI.render(b)
        : '<div class="empty">The calculator module did not load</div>';
    }
  };

  var FLUSH = { table: 1, statement: 1, detail: 1, matrix: 1, gauge: 1, board: 0, invoice: 0, runner: 0, calc: 0 };

  B.render = function (b, idx) {
    if (!b || !b.type) return '';
    var span = b._span || b.span || DEFAULT_SPAN[b.type] || 12;
    var inner, flush;

    try {
      if (b.type === 'chart') {
        inner = Charts.render(b);
        flush = false;
      } else if (RENDER[b.type]) {
        inner = RENDER[b.type](b);
        flush = !!FLUSH[b.type];
      } else {
        inner = '<div class="empty">Unknown block type: ' + esc(b.type) + '</div>';
        flush = false;
      }
    } catch (e) {
      if (global.console) console.error('[block]', b.type, b.title, e);
      inner = '<div class="empty">This block could not be rendered</div>';
      flush = false;
    }

    var isNote = b.type === 'note';
    var body = isNote && !b.title
      ? '<div class="p-body">' + inner + '</div>'
      : '<div class="p-body' + (flush ? ' flush' : '') + '">' + inner + '</div>';

    var extra = badgesFor(b);
    if (b.type === 'invoice' && b.invoice) {
      var rate = F.isNum(b.invoice.vatRatePct) ? b.invoice.vatRatePct : 15;
      extra += '<label class="vat-ctl">VAT rate' +
        '<select data-vatrate aria-label="VAT rate">' +
        [15, 5, 0].map(function (r) {
          return '<option value="' + r + '"' + (r === rate ? ' selected' : '') + '>' + r + '%</option>';
        }).join('') + '</select></label>';
    }
    return '<section class="panel c' + span + '" data-blk="' + idx + '" style="animation-delay:' + Math.min(idx * 32, 160) + 'ms">' +
      head(b, extra) + body +
      (b.note ? '<div class="p-note">' + esc(b.note) + '</div>' : '') +
      '</section>';
  };

  /**
   * Pack spans so every grid row sums to exactly 12.
   * A span-6 panel sitting alone left the right half of the row empty, which
   * read as a broken layout. The last panel in a short row grows to fill it.
   * Written back as _span so an in-place re-render keeps the same width.
   */
  function packSpans(blocks) {
    var spans = blocks.map(function (b) {
      return Math.max(1, Math.min(12, b.span || DEFAULT_SPAN[b.type] || 12));
    });
    var i = 0;
    while (i < spans.length) {
      var start = i, used = 0;
      while (i < spans.length && used + spans[i] <= 12) {
        used += spans[i]; i++;
        if (used === 12) break;
      }
      if (i === start) { spans[i] = 12; i++; continue; }   /* single oversized block */
      if (used < 12) spans[i - 1] += (12 - used);
    }
    blocks.forEach(function (b, k) { b._span = spans[k]; });
    return blocks;
  }

  B.renderAll = function (blocks) {
    packSpans(blocks || []);
    return '<div class="blocks">' + (blocks || []).map(function (b, i) { return B.render(b, i); }).join('') + '</div>';
  };

  B.zatcaTLV = zatcaTLV;
  global.Blocks = B;
})(window);
