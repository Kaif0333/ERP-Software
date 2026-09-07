/* ══════════════════════════════════════════════════════════════
   interact.js — the things a client actually tries.

   · edit a value in place and watch everything derived from it move
   · export what is on screen to a real CSV file
   · print / save as PDF
   No placeholder toasts: every control here does the thing it says.
   ══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var F = global.Fmt, Store = global.Store;
  var I = {};

  /* ─────────── inline editing ─────────── */

  function parseNum(s) {
    var t = String(s).replace(/[,\s]/g, '').replace(/[()]/g, '');
    var n = parseFloat(t.replace(/[^0-9.\-]/g, ''));
    return isFinite(n) ? n : null;
  }

  /** Recompute an invoice from its lines. Everything downstream follows. */
  function recomputeInvoice(v) {
    var rate = F.isNum(v.vatRatePct) ? v.vatRatePct : 15;
    var net = 0, vat = 0;
    (v.lines || []).forEach(function (l) {
      if (F.isNum(l.qty) && F.isNum(l.unit)) l.net = Math.round(l.qty * l.unit * 100) / 100;
      if (F.isNum(l.net)) {
        l.vat = Math.round(l.net * rate) / 100;
        l.total = Math.round((l.net + l.vat) * 100) / 100;
        l.vatRate = rate + '%';
        net += l.net; vat += l.vat;
      }
    });
    v.net = Math.round(net * 100) / 100;
    v.vatAmount = Math.round(vat * 100) / 100;
    v.total = Math.round((net + vat) * 100) / 100;
    return v;
  }

  /** Recompute a table's footer for every additive numeric column. */
  function recomputeTable(b) {
    if (!b.totals) return b;
    (b.columns || []).forEach(function (c) {
      if (['sar', 'sar0', 'num'].indexOf(c.format) === -1) return;
      if (!F.isNum(b.totals[c.key])) return;
      if (c.additive === false) return;
      var sum = 0, seen = 0;
      (b.rows || []).forEach(function (r) {
        if (F.isNum(r[c.key])) { sum += r[c.key]; seen++; }
      });
      if (seen > 1) b.totals[c.key] = Math.round(sum * 100) / 100;
    });
    return b;
  }

  /** Turn a tagged span into a number field, commit on Enter or blur. */
  function edit(el, onCommit) {
    if (el.__editing) return;
    el.__editing = true;
    var old = el.textContent.trim();
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'ed-input';
    input.value = String(parseNum(old) === null ? old : parseNum(old));
    input.setAttribute('aria-label', 'Edit value');
    el.replaceWith(input);
    input.focus();
    input.select();

    var done = false;
    function commit(save) {
      if (done) return;
      done = true;
      var n = parseNum(input.value);
      input.replaceWith(el);
      el.__editing = false;
      if (save && n !== null && n >= 0) onCommit(n);
    }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); commit(true); }
      else if (e.key === 'Escape') { e.preventDefault(); commit(false); }
    });
    input.addEventListener('blur', function () { commit(true); });
  }

  /** Copy a server invoice back over the rendered block's figures. */
  function applyServerInvoice(target, inv) {
    target.net = inv.net; target.vatAmount = inv.vat; target.total = inv.total;
    target.vatRatePct = inv.vat_rate;
    (inv.lines || []).forEach(function (l, i) {
      var t = target.lines[i];
      if (!t) return;
      t.qty = l.qty; t.unit = l.unit_price;
      t.net = l.net; t.vat = l.vat; t.total = l.total;
      t.vatRate = inv.vat_rate + '%';
    });
  }

  I.attach = function (root) {
    var screen = global.Shell && global.Shell.currentScreen && global.Shell.currentScreen();
    if (!screen) return;

    Array.prototype.forEach.call(root.querySelectorAll('.ed[data-edit]'), function (el) {
      if (el.__wired) return;
      el.__wired = true;
      function open() {
        var panel = el.closest('.panel');
        var bi = panel && parseInt(panel.getAttribute('data-blk'), 10);
        var blk = screen.blocks[bi];
        if (!blk) return;
        edit(el, async function (n) {
          var field = el.getAttribute('data-edit');
          if (blk.type !== 'invoice') return;
          var li = parseInt(el.getAttribute('data-line'), 10);
          var line = blk.invoice.lines[li];
          if (!line) return;
          var before = line[field];

          var live = global.Shell && global.Shell.conn && global.Shell.conn.online;
          if (live) {
            /* the server owns the arithmetic: it recomputes, persists and audits,
               and refuses the amendment outright once the invoice is cleared */
            try {
              var patch = { line: { no: li + 1 } };
              patch.line[field === 'unit' ? 'unitPrice' : 'qty'] = n;
              var inv = await global.API.amendInvoice(screen.id + ':' + bi, patch);
              applyServerInvoice(blk.invoice, inv);
              global.Shell.rerenderBlock(bi);
              global.Shell.toast('Recalculated on the server — total SAR ' + F.sar(inv.total) +
                ', VAT SAR ' + F.sar(inv.vat) + ' · QR payload reissued', 'pos');
            } catch (e) {
              global.Shell.toast(e.message || 'The server refused the amendment', 'warn');
              global.Shell.rerenderBlock(bi);
            }
            return;
          }

          line[field] = n;
          recomputeInvoice(blk.invoice);
          Store.audit({
            module: 'M8 · Invoicing', action: 'Invoice line amended',
            ref: (blk.invoice.invoiceNumber || 'invoice') + ' line ' + (li + 1),
            before: field + ' ' + before, after: field + ' ' + n
          });
          global.Shell.rerenderBlock(bi);
          if (global.Shell.toast) {
            global.Shell.toast('Recalculated — total SAR ' + F.sar(blk.invoice.total) +
              ', VAT SAR ' + F.sar(blk.invoice.vatAmount) + ' · QR payload reissued', 'pos');
          }
        });
      }
      el.addEventListener('click', open);
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
      });
    });

    /* VAT-rate what-if on an invoice panel */
    Array.prototype.forEach.call(root.querySelectorAll('[data-vatrate]'), function (sel) {
      if (sel.__wired) return;
      sel.__wired = true;
      sel.addEventListener('change', async function () {
        var panel = sel.closest('.panel');
        var bi = parseInt(panel.getAttribute('data-blk'), 10);
        var blk = screen.blocks[bi];
        if (!blk || blk.type !== 'invoice') return;
        var rate = parseFloat(sel.value);
        var live = global.Shell && global.Shell.conn && global.Shell.conn.online;
        if (live) {
          try {
            var inv = await global.API.amendInvoice(screen.id + ':' + bi, { vatRate: rate });
            applyServerInvoice(blk.invoice, inv);
            global.Shell.rerenderBlock(bi);
            global.Shell.toast('VAT recalculated on the server at ' + rate + '% — total SAR ' + F.sar(inv.total), 'pos');
          } catch (e) {
            global.Shell.toast(e.message || 'The server refused the change', 'warn');
            global.Shell.rerenderBlock(bi);
          }
          return;
        }
        blk.invoice.vatRatePct = rate;
        recomputeInvoice(blk.invoice);
        global.Shell.rerenderBlock(bi);
        global.Shell.toast('VAT recalculated at ' + rate + '% — total SAR ' + F.sar(blk.invoice.total), 'pos');
      });
    });
  };

  I.recomputeInvoice = recomputeInvoice;
  I.recomputeTable = recomputeTable;

  /* ─────────── CSV export ─────────── */

  function csvCell(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'object') v = v.text !== undefined ? v.text : (v.label !== undefined ? v.label : JSON.stringify(v));
    var s = String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function screenToCsv(screen) {
    var out = [];
    out.push(['RITCO Financial Suite']);
    out.push([screen.title]);
    if (screen.subtitle) out.push([screen.subtitle]);
    out.push(['Reporting entity', (Store.ORG.entities.filter(function (e) { return e.id === Store.get('entity'); })[0] || {}).name || 'Group consolidated']);
    out.push(['Period', Store.ORG.period, 'Exported', new Date().toISOString().slice(0, 16).replace('T', ' ')]);
    out.push([]);

    if (screen.kpis && screen.kpis.length) {
      out.push(['Key figures']);
      screen.kpis.forEach(function (k) { out.push([k.label, k.value, k.delta || '']); });
      out.push([]);
    }

    (screen.blocks || []).forEach(function (b) {
      if (b.type === 'table' && b.columns) {
        out.push([b.title || 'Table']);
        if (b.subtitle) out.push([b.subtitle]);
        out.push(b.columns.map(function (c) { return c.label; }));
        (b.rows || []).forEach(function (r) {
          out.push(b.columns.map(function (c) { return csvCell(r[c.key]); }));
        });
        if (b.totals) out.push(b.columns.map(function (c) { return csvCell(b.totals[c.key]); }));
        if (b.note) out.push([b.note]);
        out.push([]);
      } else if (b.type === 'statement') {
        out.push([b.title || 'Statement']);
        out.push([''].concat(b.columns || []));
        (b.rows || []).forEach(function (r) {
          if (r.kind === 'spacer') { out.push([]); return; }
          out.push([r.label].concat((r.values || []).map(csvCell)));
        });
        if (b.note) out.push([b.note]);
        out.push([]);
      } else if (b.type === 'invoice' && b.invoice) {
        var v = b.invoice;
        out.push([b.title || 'Invoice']);
        out.push(['Seller', v.sellerName || '', 'VAT', v.sellerVat || '']);
        out.push(['Buyer', v.buyerName || '', 'VAT', v.buyerVat || '']);
        (v.meta || []).forEach(function (m) { out.push([m.label, m.value]); });
        out.push(['Description', 'Qty', 'Unit price', 'Net', 'VAT %', 'VAT', 'Total']);
        (v.lines || []).forEach(function (l) {
          out.push([l.desc, l.qty, l.unit, l.net, l.vatRate, l.vat, l.total]);
        });
        out.push(['', '', '', v.net, '', v.vatAmount, v.total]);
        (v.chain || []).forEach(function (c) { out.push([c.label, c.value]); });
        out.push([]);
      } else if (b.type === 'detail') {
        out.push([b.title || 'Detail']);
        (b.fields || []).forEach(function (f) { out.push([f.label, f.value]); });
        out.push([]);
      } else if (b.type === 'list') {
        out.push([b.title || 'List']);
        (b.items || []).forEach(function (i) { out.push([i.title, i.meta || '', i.right || '']); });
        out.push([]);
      }
    });
    return out.map(function (row) { return row.map(csvCell).join(','); }).join('\r\n');
  }

  I.exportCsv = function () {
    var screen = global.Shell.currentScreen();
    if (!screen) return;
    var csv = screenToCsv(screen);
    var name = 'RITCO-' + screen.id + '-Nov2025.csv';
    try {
      /* BOM so Excel opens the Arabic columns correctly */
      var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1200);
      Store.audit({ module: 'Reporting', action: 'Screen exported', ref: name, before: '—', after: 'CSV, UTF-8' });
      global.Shell.toast('Downloaded ' + name, 'pos');
    } catch (e) {
      global.Shell.toast('Your browser blocked the download — use Print instead', 'warn');
    }
  };

  I.print = function () { global.print(); };

  global.Interact = I;
})(window);
