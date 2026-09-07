/* ══════════════════════════════════════════════════════════════
   calcui.js — the interactive surface of the what-if sandbox.

   Renders a calc block as a form and a result panel, recomputes on
   every keystroke through the shared formulas in calc.js, and — when
   the API is reachable — sends the same inputs to the server and
   reports whether the server produced the same answer. A mismatch is
   shown rather than hidden, because that would be a real defect.
   ══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var F = global.Fmt, Icon = global.Icon, Calc = global.Calc;
  var UI = {};

  function esc(s) { return F.esc(s); }

  function fmt(v, how) {
    if (v === null || v === undefined || v === '') return '—';
    if (how === 'sar') return F.isNum(v) ? 'SAR ' + F.sar(v) : esc(v);
    if (how === 'sar0') return F.isNum(v) ? 'SAR ' + F.sar0(v) : esc(v);
    if (how === 'pct') return F.isNum(v) ? F.pct(v) : esc(v);
    if (how === 'num') return F.isNum(v) ? F.group(v, 0) : esc(v);
    if (how === 'bool') return v ? 'Yes' : 'No';
    return esc(String(v));
  }

  /* ---------- read the current form state ---------- */
  function readInputs(panel, spec) {
    var out = {};
    (spec.inputs || []).forEach(function (inp) {
      var el = panel.querySelector('[data-ci="' + inp.key + '"]');
      if (!el) { out[inp.key] = inp.value; return; }
      out[inp.key] = inp.type === 'number'
        ? (el.value === '' ? '' : parseFloat(el.value))
        : el.value;
    });
    return out;
  }

  function visible(inp, values) {
    if (!inp.showIf) return true;
    return String(values[inp.showIf.key]) === String(inp.showIf.equals);
  }

  /* ---------- paint the results ---------- */
  function paint(panel, spec, res) {
    (spec.outputs || []).forEach(function (o) {
      var cell = panel.querySelector('[data-co="' + o.key + '"]');
      if (!cell) return;
      var next = fmt(res[o.key], o.format);
      if (cell.textContent !== next) {
        cell.textContent = next;
        cell.classList.remove('bump');
        /* restart the highlight so a changed figure is noticeable */
        void cell.offsetWidth;
        cell.classList.add('bump');
      }
      if (o.intentFrom) {
        var good = !res[o.intentFrom];
        cell.classList.toggle('pos', good);
        cell.classList.toggle('neg', !good);
      }
    });

    var flag = panel.querySelector('.calc-flag');
    if (flag && spec.flag) {
      var on = !!res[spec.flag.key];
      flag.hidden = !on;
      if (on) flag.textContent = spec.flag.text;
    }
  }

  /* ---------- ask the server the same question ---------- */
  function verify(panel, spec, input, localRes) {
    var mark = panel.querySelector('.calc-src');
    if (!mark) return;
    var live = global.Shell && global.Shell.conn && global.Shell.conn.online && global.API;
    if (!live) {
      mark.className = 'calc-src local';
      mark.textContent = 'computed in this browser';
      return;
    }
    clearTimeout(panel.__t);
    panel.__t = setTimeout(function () {
      global.API.post('/calc', { name: spec.calc, input: input }).then(function (r) {
        var server = r && r.result;
        if (!server) return;
        var same = (spec.outputs || []).every(function (o) {
          var a = server[o.key], b = localRes[o.key];
          if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 0.005;
          return String(a) === String(b);
        });
        mark.className = 'calc-src ' + (same ? 'ok' : 'bad');
        mark.textContent = same
          ? 'the server computed the same figures'
          : 'the server returned different figures — this is a defect';
        if (!same && global.console) console.error('[calc] parity mismatch', spec.calc, input, server, localRes);
      }).catch(function () {
        mark.className = 'calc-src local';
        mark.textContent = 'computed in this browser';
      });
    }, 350);
  }

  function recompute(panel, spec) {
    var input = readInputs(panel, spec);

    /* hide inputs that do not apply to the current selection */
    (spec.inputs || []).forEach(function (inp) {
      var field = panel.querySelector('[data-cf="' + inp.key + '"]');
      if (field) field.hidden = !visible(inp, input);
    });

    var res;
    try { res = Calc.run(spec.calc, input); }
    catch (e) { if (global.console) console.error('[calc]', spec.calc, e); return; }
    paint(panel, spec, res);
    verify(panel, spec, input, res);
  }

  /* ---------- markup ---------- */
  UI.render = function (b) {
    var inputs = (b.inputs || []).map(function (inp) {
      var ctrl;
      if (inp.type === 'select') {
        ctrl = '<select class="calc-in" data-ci="' + esc(inp.key) + '" aria-label="' + esc(inp.label) + '">' +
          (inp.options || []).map(function (o) {
            return '<option value="' + esc(o.v) + '"' + (String(o.v) === String(inp.value) ? ' selected' : '') +
              '>' + esc(o.t) + '</option>';
          }).join('') + '</select>';
      } else {
        ctrl = '<input class="calc-in" type="number" inputmode="decimal" data-ci="' + esc(inp.key) + '"' +
          ' value="' + esc(inp.value) + '"' +
          (inp.step ? ' step="' + esc(inp.step) + '"' : '') +
          (inp.min !== undefined ? ' min="' + esc(inp.min) + '"' : ' min="0"') +
          ' aria-label="' + esc(inp.label) + '">';
      }
      return '<label class="calc-f" data-cf="' + esc(inp.key) + '">' +
        '<span class="calc-l">' + esc(inp.label) + '</span>' +
        '<span class="calc-c">' + ctrl +
        (inp.suffix ? '<span class="calc-suf">' + esc(inp.suffix) + '</span>' : '') +
        '</span></label>';
    }).join('');

    var outputs = (b.outputs || []).map(function (o) {
      return '<div class="calc-o' + (o.emphasis ? ' big' : '') + '">' +
        '<span class="calc-ol">' + esc(o.label) + '</span>' +
        '<span class="calc-ov" data-co="' + esc(o.key) + '">—</span>' +
        (o.hint ? '<span class="calc-oh">' + esc(o.hint) + '</span>' : '') +
        '</div>';
    }).join('');

    return '<div class="calc" data-calc="' + esc(b.calc) + '">' +
      '<div class="calc-form">' +
      '<div class="calc-form-h">' + Icon('edit', 'ico', 13) + '<span>Your figures</span>' +
      '<button class="calc-reset" type="button" title="Restore the starting figures">Reset</button></div>' +
      inputs + '</div>' +
      '<div class="calc-out">' +
      '<div class="calc-out-h">' + Icon('check', 'ico', 13) + '<span>Result</span>' +
      '<span class="calc-src local">computed in this browser</span></div>' +
      '<div class="calc-grid">' + outputs + '</div>' +
      (b.flag ? '<div class="calc-flag" hidden></div>' : '') +
      '</div></div>';
  };

  /* ---------- wiring ---------- */
  UI.attach = function (root) {
    var screen = global.Shell && global.Shell.currentScreen && global.Shell.currentScreen();
    if (!screen) return;
    Array.prototype.forEach.call(root.querySelectorAll('.panel'), function (panel) {
      var bi = parseInt(panel.getAttribute('data-blk'), 10);
      var spec = screen.blocks && screen.blocks[bi];
      if (!spec || spec.type !== 'calc' || panel.__calcWired) return;
      panel.__calcWired = true;

      Array.prototype.forEach.call(panel.querySelectorAll('.calc-in'), function (el) {
        el.addEventListener('input', function () { recompute(panel, spec); });
        el.addEventListener('change', function () { recompute(panel, spec); });
      });

      var reset = panel.querySelector('.calc-reset');
      if (reset) reset.addEventListener('click', function () {
        (spec.inputs || []).forEach(function (inp) {
          var el = panel.querySelector('[data-ci="' + inp.key + '"]');
          if (el) el.value = inp.value;
        });
        recompute(panel, spec);
        if (global.Shell && global.Shell.toast) global.Shell.toast('Starting figures restored', 'pos');
      });

      recompute(panel, spec);
    });
  };

  global.CalcUI = UI;
})(window);
