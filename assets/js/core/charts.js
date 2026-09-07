/* ══════════════════════════════════════════════════════════════
   charts.js — hand-built SVG charts. No charting library.
   line · area · bar · stackedBar · donut · waterfall · progress
   plus inline sparklines.
   ══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var F = global.Fmt;
  var C = {};

  var PALETTE = ['var(--brass)', 'var(--info)', 'var(--pos)', 'var(--warn)', 'var(--neg)', 'var(--ink-2)'];
  var INTENT = { pos: 'var(--pos)', neg: 'var(--neg)', warn: 'var(--warn)', info: 'var(--info)', brass: 'var(--brass)', muted: 'var(--ink-2)' };

  function colorOf(s, i) {
    if (s && s.color) return s.color;
    if (s && s.intent && INTENT[s.intent]) return INTENT[s.intent];
    return PALETTE[i % PALETTE.length];
  }

  /* ---------- scale helpers ---------- */
  function niceNum(range, round) {
    var exp = Math.floor(Math.log(range) / Math.LN10);
    var f = range / Math.pow(10, exp), nf;
    if (round) nf = f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10;
    else nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
    return nf * Math.pow(10, exp);
  }

  /**
   * @param zeroBase  bars encode magnitude by length and MUST start at zero.
   *                  Lines encode change, so forcing zero flattens the trend
   *                  and wastes the plot — they get a padded data range.
   */
  function niceScale(min, max, ticks, zeroBase) {
    ticks = ticks || 4;
    if (min === max) { max = min + 1; }
    if (zeroBase) {
      if (min > 0) min = 0;
      if (max < 0) max = 0;
    } else {
      var origMin = min;
      var pad = (max - min) * 0.12 || Math.abs(max || 1) * 0.1;
      min -= pad; max += pad;
      if (min > 0 && min < (max - min) * 0.25) min = 0;  /* still snap when genuinely near zero */
      /* never invent a negative axis for data that never goes below zero */
      if (origMin >= 0 && min < 0) min = 0;
    }
    var range = niceNum(max - min, false);
    var step = niceNum(range / ticks, true);
    var lo = Math.floor(min / step) * step;
    var hi = Math.ceil(max / step) * step;
    var out = [];
    for (var v = lo; v <= hi + step * 0.5; v += step) out.push(Math.round(v * 1e6) / 1e6);
    return { lo: lo, hi: hi, ticks: out };
  }

  function axisLabel(v, unit) {
    if (unit === '%') return F.isNum(v) ? String(Math.round(v * 10) / 10) + '%' : v;
    if (unit === 'days' || unit === 'count') return F.group(v, 0);
    return F.compact(v, 0);
  }

  function esc(s) { return F.esc(s); }

  /* ---------- sparkline ---------- */
  C.spark = function (data, intent, w, h) {
    if (!data || data.length < 2) return '';
    w = w || 62; h = h || 18;
    var min = Math.min.apply(null, data), max = Math.max.apply(null, data);
    var span = (max - min) || 1;
    var stroke = INTENT[intent] || 'var(--ink-2)';
    var pts = data.map(function (d, i) {
      var x = (i / (data.length - 1)) * (w - 2) + 1;
      var y = h - 2 - ((d - min) / span) * (h - 5);
      return [x, y];
    });
    var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(2) + ' ' + p[1].toFixed(2); }).join(' ');
    var last = pts[pts.length - 1];
    return '<svg class="kpi-spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h +
      '" fill="none" aria-hidden="true">' +
      '<path d="' + d + '" stroke="' + stroke + '" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>' +
      '<circle cx="' + last[0].toFixed(2) + '" cy="' + last[1].toFixed(2) + '" r="1.7" fill="' + stroke + '"/>' +
      '</svg>';
  };

  /* ---------- polyline length (for draw-in) ---------- */
  function polyLen(pts) {
    var L = 0;
    for (var i = 1; i < pts.length; i++) {
      var dx = pts[i][0] - pts[i - 1][0], dy = pts[i][1] - pts[i - 1][1];
      L += Math.sqrt(dx * dx + dy * dy);
    }
    return Math.ceil(L) + 4;
  }

  /* ══════════ LINE / AREA ══════════ */
  function lineChart(spec) {
    var W = spec._w || 720, H = 272, PL = 64, PR = 74, PT = 18, PB = 34;
    var cats = spec.categories || [];
    var series = (spec.series || []).filter(function (s) { return s && s.data && s.data.length; });
    if (!series.length || cats.length < 2) return '<div class="empty">No series data</div>';

    var all = [];
    series.forEach(function (s) { s.data.forEach(function (v) { if (F.isNum(v)) all.push(v); }); });
    if (!all.length) return '<div class="empty">No series data</div>';
    var sc = niceScale(Math.min.apply(null, all), Math.max.apply(null, all), 4, false);

    var iw = W - PL - PR, ih = H - PT - PB;
    var X = function (i) { return PL + (cats.length === 1 ? iw / 2 : (i / (cats.length - 1)) * iw); };
    var Y = function (v) { return PT + ih - ((v - sc.lo) / ((sc.hi - sc.lo) || 1)) * ih; };

    var g = '';
    /* gridlines + y labels */
    g += '<g class="ch-grid">';
    sc.ticks.forEach(function (t) { g += '<line x1="' + PL + '" x2="' + (W - PR) + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '"/>'; });
    g += '</g><g class="ch-axis">';
    sc.ticks.forEach(function (t) {
      g += '<text class="yl" x="' + (PL - 9) + '" y="' + (Y(t) + 3.2).toFixed(1) + '">' + esc(axisLabel(t, spec.unit)) + '</text>';
    });
    /* x labels — thin out so they never collide */
    var stepX = Math.max(1, Math.ceil(cats.length / 12));
    cats.forEach(function (c, i) {
      if (i % stepX !== 0 && i !== cats.length - 1) return;
      g += '<text class="xl" x="' + X(i).toFixed(1) + '" y="' + (H - PB + 17) + '">' + esc(c) + '</text>';
    });
    g += '</g>';

    /* series */
    var ends = [];
    series.forEach(function (s, si) {
      var col = colorOf(s, si);
      var pts = [];
      s.data.forEach(function (v, i) { if (F.isNum(v) && i < cats.length) pts.push([X(i), Y(v)]); });
      if (pts.length < 2) return;
      var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(2) + ' ' + p[1].toFixed(2); }).join(' ');

      if (spec.kind === 'area' && si === 0) {
        var base = Y(Math.max(sc.lo, 0));
        var ad = d + ' L' + pts[pts.length - 1][0].toFixed(2) + ' ' + base.toFixed(2) +
          ' L' + pts[0][0].toFixed(2) + ' ' + base.toFixed(2) + ' Z';
        g += '<path class="ch-area draw" d="' + ad + '" fill="' + col + '"/>';
      }
      var L = polyLen(pts);
      var dash = s.dashed ? ' stroke-dasharray="5 4"' : '';
      g += '<path class="ch-line' + (s.dashed ? '' : ' draw') + '" d="' + d + '" stroke="' + col + '" style="--len:' + L + '"' + dash + '/>';

      /* end dot; the label itself is placed after the loop so two series
         ending close together cannot stack on top of each other */
      var lp = pts[pts.length - 1];
      var lv = s.data[Math.min(s.data.length, cats.length) - 1];
      g += '<circle class="ch-dot" cx="' + lp[0].toFixed(2) + '" cy="' + lp[1].toFixed(2) + '" r="3.1" fill="' + col + '"/>';
      ends.push({ x: lp[0], y: lp[1], col: col, text: axisLabel(lv, spec.unit), name: s.name || '' });
    });

    /* push apart any labels closer than a line height, then run a leader to each */
    ends.sort(function (a, b) { return a.y - b.y; });
    var MINGAP = 14;
    for (var e = 1; e < ends.length; e++) {
      if (ends[e].y - ends[e - 1].y < MINGAP) ends[e].y = ends[e - 1].y + MINGAP;
    }
    ends.forEach(function (p2) {
      var lx = W - PR + 6;
      g += '<line class="ch-lead" x1="' + (p2.x + 4).toFixed(1) + '" y1="' + p2.y.toFixed(1) +
        '" x2="' + (lx - 3) + '" y2="' + p2.y.toFixed(1) + '" stroke="' + p2.col + '"/>';
      g += '<text class="ch-endlabel" x="' + lx + '" y="' + (p2.y + 3.6).toFixed(1) +
        '" fill="' + p2.col + '">' + esc(p2.text) + '</text>';
    });

    return '<div class="chart-wrap"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' +
      esc(spec.title || 'chart') + '">' + g + '</svg></div>' + legend(series, spec);
  }

  function legend(series, spec) {
    if (series.length < 2) return '';
    return '<div class="ch-legend">' + series.map(function (s, i) {
      return '<span class="li"><span class="sw" style="background:' + colorOf(s, i) + '"></span>' +
        esc(s.name || ('Series ' + (i + 1))) + '</span>';
    }).join('') + '</div>';
  }

  /* ══════════ BAR / STACKED ══════════ */
  function barChart(spec, stacked) {
    var W = spec._w || 720, H = 272, PL = 64, PR = 20, PT = 26, PB = 38;
    var cats = spec.categories || [];
    var series = (spec.series || []).filter(function (s) { return s && s.data; });
    if (!cats.length || !series.length) return '<div class="empty">No series data</div>';

    var totals = cats.map(function (_, i) {
      if (stacked) {
        return series.reduce(function (a, s) { return a + (F.isNum(s.data[i]) ? s.data[i] : 0); }, 0);
      }
      return Math.max.apply(null, series.map(function (s) { return F.isNum(s.data[i]) ? s.data[i] : 0; }));
    });
    var mins = cats.map(function (_, i) {
      return Math.min.apply(null, series.map(function (s) { return F.isNum(s.data[i]) ? s.data[i] : 0; }));
    });
    var sc = niceScale(Math.min(0, Math.min.apply(null, mins)), Math.max.apply(null, totals), 4, true);

    var iw = W - PL - PR, ih = H - PT - PB;
    var slot = iw / cats.length;
    var gw = Math.min(64, slot * 0.74);
    var Y = function (v) { return PT + ih - ((v - sc.lo) / ((sc.hi - sc.lo) || 1)) * ih; };
    var zero = Y(Math.max(sc.lo, 0));

    var g = '<g class="ch-grid">';
    sc.ticks.forEach(function (t) { g += '<line x1="' + PL + '" x2="' + (W - PR) + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '"/>'; });
    g += '</g><g class="ch-axis">';
    sc.ticks.forEach(function (t) {
      g += '<text class="yl" x="' + (PL - 9) + '" y="' + (Y(t) + 3.2).toFixed(1) + '">' + esc(axisLabel(t, spec.unit)) + '</text>';
    });
    var stepX = Math.max(1, Math.ceil(cats.length / 14));
    cats.forEach(function (c, i) {
      if (i % stepX !== 0) return;
      g += '<text class="xl" x="' + (PL + slot * i + slot / 2).toFixed(1) + '" y="' + (H - PB + 18) + '">' + esc(c) + '</text>';
    });
    g += '</g>';

    cats.forEach(function (_, i) {
      var cx = PL + slot * i + slot / 2;
      if (stacked) {
        var acc = 0;
        series.forEach(function (s, si) {
          var v = F.isNum(s.data[i]) ? s.data[i] : 0;
          if (!v) return;
          var y0 = Y(acc), y1 = Y(acc + v);
          acc += v;
          g += '<rect class="ch-bar" x="' + (cx - gw / 2).toFixed(1) + '" y="' + Math.min(y0, y1).toFixed(1) +
            '" width="' + gw.toFixed(1) + '" height="' + Math.abs(y1 - y0).toFixed(1) +
            '" fill="' + colorOf(s, si) + '" style="animation-delay:' + (i * 26 + si * 8) + 'ms"><title>' +
            esc((s.name || '') + ' · ' + axisLabel(v, spec.unit)) + '</title></rect>';
        });
      } else {
        var bw = gw / series.length;
        series.forEach(function (s, si) {
          var v = F.isNum(s.data[i]) ? s.data[i] : 0;
          var y = Y(v), hgt = Math.abs(zero - y);
          g += '<rect class="ch-bar" x="' + (cx - gw / 2 + bw * si).toFixed(1) + '" y="' + Math.min(y, zero).toFixed(1) +
            '" width="' + Math.max(1, bw - 1.6).toFixed(1) + '" height="' + Math.max(2, hgt).toFixed(1) +
            '" fill="' + colorOf(s, si) + '" style="animation-delay:' + (i * 26 + si * 40) + 'ms"><title>' +
            esc((s.name || '') + ' · ' + axisLabel(v, spec.unit)) + '</title></rect>';
        });
      }
    });

    /* value labels: a bar chart a client reads across the room needs numbers on it */
    if (!stacked && cats.length <= 9 && series.length <= 2) {
      cats.forEach(function (_, i) {
        var cx = PL + slot * i + slot / 2, bw = gw / series.length;
        series.forEach(function (s, si) {
          var v = F.isNum(s.data[i]) ? s.data[i] : 0;
          if (!v) return;
          var y = Y(v);
          g += '<text class="ch-vallabel" x="' + (cx - gw / 2 + bw * si + bw / 2).toFixed(1) +
            '" y="' + (Math.min(y, zero) - 6).toFixed(1) + '">' + esc(axisLabel(v, spec.unit)) + '</text>';
        });
      });
    } else if (stacked && cats.length <= 9) {
      cats.forEach(function (_, i) {
        var cx = PL + slot * i + slot / 2;
        var tot = series.reduce(function (a, s) { return a + (F.isNum(s.data[i]) ? s.data[i] : 0); }, 0);
        if (!tot) return;
        g += '<text class="ch-vallabel" x="' + cx.toFixed(1) + '" y="' + (Y(tot) - 6).toFixed(1) +
          '">' + esc(axisLabel(tot, spec.unit)) + '</text>';
      });
    }

    if (sc.lo < 0) {
      g += '<line x1="' + PL + '" x2="' + (W - PR) + '" y1="' + zero.toFixed(1) + '" y2="' + zero.toFixed(1) +
        '" stroke="var(--line-3)" stroke-width="1"/>';
    }

    return '<div class="chart-wrap"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' +
      esc(spec.title || 'chart') + '">' + g + '</svg></div>' + legend(series, spec);
  }

  /* ══════════ WATERFALL ══════════ */
  function waterfall(spec) {
    var W = spec._w || 720, H = 292, PL = 64, PR = 20, PT = 24, PB = 84;
    var s = (spec.series && spec.series[0]) || {};
    var cats = spec.categories || [];
    var data = s.data || [];
    if (!cats.length || !data.length) return '<div class="empty">No bridge data</div>';

    /* kinds: first & last are absolute totals, middle are deltas */
    var kinds = s.kinds || cats.map(function (_, i) { return (i === 0 || i === cats.length - 1) ? 'total' : 'delta'; });

    var run = 0, bars = [];
    data.forEach(function (v, i) {
      if (kinds[i] === 'total') { bars.push({ from: 0, to: v, v: v, kind: 'total' }); run = v; }
      else { bars.push({ from: run, to: run + v, v: v, kind: 'delta' }); run += v; }
    });
    var lows = bars.map(function (b) { return Math.min(b.from, b.to); });
    var highs = bars.map(function (b) { return Math.max(b.from, b.to); });
    /* A bridge scaled from zero squashes every step into a hairline. Scale to the
   band the bars actually occupy so the deltas are readable. */
    var sc = niceScale(Math.min.apply(null, lows), Math.max.apply(null, highs), 4, false);

    var iw = W - PL - PR, ih = H - PT - PB;
    var slot = iw / cats.length, gw = Math.min(44, slot * 0.58);
    var Y = function (v) { return PT + ih - ((v - sc.lo) / ((sc.hi - sc.lo) || 1)) * ih; };

    var g = '<g class="ch-grid">';
    sc.ticks.forEach(function (t) { g += '<line x1="' + PL + '" x2="' + (W - PR) + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '"/>'; });
    g += '</g><g class="ch-axis">';
    sc.ticks.forEach(function (t) {
      g += '<text class="yl" x="' + (PL - 9) + '" y="' + (Y(t) + 3.2).toFixed(1) + '">' + esc(axisLabel(t, spec.unit)) + '</text>';
    });
    g += '</g>';

    bars.forEach(function (b, i) {
      var cx = PL + slot * i + slot / 2;
      var y0 = Y(b.from), y1 = Y(b.to);
      var top = Math.min(y0, y1), hgt = Math.max(2.5, Math.abs(y1 - y0));
      var col = b.kind === 'total' ? 'var(--brass)' : (b.v >= 0 ? 'var(--pos)' : 'var(--neg)');
      g += '<rect class="ch-bar" x="' + (cx - gw / 2).toFixed(1) + '" y="' + top.toFixed(1) +
        '" width="' + gw.toFixed(1) + '" height="' + hgt.toFixed(1) + '" fill="' + col +
        '" style="animation-delay:' + (i * 55) + 'ms"/>';
      /* value label above/below the bar */
      var lab = (b.kind === 'delta' && b.v > 0 ? '+' : '') + axisLabel(b.v, spec.unit);
      g += '<text class="xl" x="' + cx.toFixed(1) + '" y="' + (top - 7).toFixed(1) +
        '" style="font-family:var(--f-mono);font-size:9.5px;fill:' + col + '">' + esc(lab) + '</text>';
      /* connector to next */
      if (i < bars.length - 1) {
        var nx = PL + slot * (i + 1) + slot / 2;
        g += '<line x1="' + (cx + gw / 2).toFixed(1) + '" x2="' + (nx - gw / 2).toFixed(1) +
          '" y1="' + y1.toFixed(1) + '" y2="' + y1.toFixed(1) +
          '" stroke="var(--line-3)" stroke-width="1" stroke-dasharray="2 2"/>';
      }
      /* wrapped category label */
      /* a bridge has long step names in narrow slots — rotate rather than
         shrink, which is the convention and stays readable */
      var lab = String(cats[i] || '');
      if (slot < 96) {
        var ly = H - PB + 14;
        g += '<text class="xl" x="' + cx.toFixed(1) + '" y="' + ly +
          '" transform="rotate(-32 ' + cx.toFixed(1) + ' ' + ly + ')" ' +
          'style="font-size:10.5px;text-anchor:end">' + esc(lab) + '</text>';
      } else {
        var words = lab.split(/[\s/]+/);
        var l1 = words[0] || '', l2 = words.slice(1).join(' ');
        g += '<text class="xl" x="' + cx.toFixed(1) + '" y="' + (H - PB + 18) + '" style="font-size:10.5px">' + esc(l1) + '</text>';
        if (l2) g += '<text class="xl" x="' + cx.toFixed(1) + '" y="' + (H - PB + 29) + '" style="font-size:10.5px">' + esc(l2) + '</text>';
      }
    });

    return '<div class="chart-wrap"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' +
      esc(spec.title || 'bridge') + '">' + g + '</svg></div>';
  }

  /* ══════════ DONUT ══════════ */
  function donut(spec) {
    var s = (spec.series && spec.series[0]) || {};
    var cats = spec.categories || [];
    var data = s.data || [];
    if (!cats.length || !data.length) return '<div class="empty">No composition data</div>';

    var total = data.reduce(function (a, b) { return a + (F.isNum(b) ? b : 0); }, 0) || 1;
    var R = 58, SW = 15, cx = 72, cy = 72, circ = 2 * Math.PI * R;
    var off = 0, ring = '';

    cats.forEach(function (c, i) {
      var v = F.isNum(data[i]) ? data[i] : 0;
      var frac = v / total, len = frac * circ;
      if (len <= 0) return;
      var col = PALETTE[i % PALETTE.length];
      ring += '<circle class="donut-ring" cx="' + cx + '" cy="' + cy + '" r="' + R + '" fill="none" stroke="' + col +
        '" stroke-width="' + SW + '" stroke-dasharray="' + (len - 1.4).toFixed(2) + ' ' + (circ - len + 1.4).toFixed(2) +
        '" stroke-dashoffset="' + (-off).toFixed(2) + '" style="animation-delay:' + (i * 70) + 'ms"><title>' +
        esc(c + ' · ' + axisLabel(v, spec.unit)) + '</title></circle>';
      off += len;
    });

    var key = cats.map(function (c, i) {
      var v = F.isNum(data[i]) ? data[i] : 0;
      return '<div class="dk-row">' +
        '<span class="dk-sw" style="background:' + PALETTE[i % PALETTE.length] + '"></span>' +
        '<span class="dk-n">' + esc(c) + '</span>' +
        '<span class="dk-v">' + esc(axisLabel(v, spec.unit)) + '</span>' +
        '<span class="dk-p">' + F.pct(v / total * 100, 1) + '</span>' +
        '</div>';
    }).join('');

    return '<div class="donut-wrap">' +
      '<svg class="donut-svg" width="144" height="144" viewBox="0 0 144 144" role="img" aria-label="' + esc(spec.title || 'composition') + '">' +
      '<g transform="rotate(-90 72 72)">' + ring + '</g>' +
      '<g class="donut-center">' +
      '<text class="dc-v" x="72" y="70">' + esc(axisLabel(total, spec.unit)) + '</text>' +
      '<text class="dc-l" x="72" y="86">TOTAL</text>' +
      '</g></svg>' +
      '<div class="donut-key">' + key + '</div>' +
      '</div>';
  }

  /* ══════════ COMPOSITION (ranked bars) ══════════
     Beyond three slices a ranked horizontal bar reads more accurately than a
     donut and costs less space, so composition charts degrade to this. */
  function composition(spec) {
    var s = (spec.series && spec.series[0]) || {};
    var cats = spec.categories || [];
    var data = s.data || [];
    var pairs = cats.map(function (c, i) { return { n: c, v: F.isNum(data[i]) ? data[i] : 0 }; })
      .sort(function (a, b) { return b.v - a.v; });
    var total = pairs.reduce(function (a, b) { return a + b.v; }, 0) || 1;
    var max = pairs.length ? pairs[0].v : 1;

    return '<div class="prog">' + pairs.map(function (p, i) {
      var w = Math.max(0, (p.v / max) * 100);
      return '<div class="prog-row">' +
        '<div class="prog-top"><span class="prog-n">' + esc(p.n) + '</span>' +
        '<span class="prog-v">' + esc(axisLabel(p.v, spec.unit)) +
        '<span style="color:var(--ink-3);margin-left:8px">' + F.pct(p.v / total * 100, 1) + '</span></span></div>' +
        '<div class="prog-track"><div class="prog-fill" style="width:' + w.toFixed(1) +
        '%;background:' + (i === 0 ? 'var(--brass)' : 'var(--info)') + ';opacity:' +
        (1 - Math.min(i, 5) * 0.13).toFixed(2) + ';animation-delay:' + (i * 45) + 'ms"></div></div></div>';
    }).join('') + '</div>';
  }

  /* ══════════ PROGRESS ══════════ */
  function progress(spec) {
    var s = (spec.series && spec.series[0]) || {};
    var cats = spec.categories || [];
    var data = s.data || [];
    var max = Math.max.apply(null, data.concat([1]));
    return '<div class="prog">' + cats.map(function (c, i) {
      var v = F.isNum(data[i]) ? data[i] : 0;
      var pctW = Math.max(0, Math.min(100, (v / max) * 100));
      var col = spec.unit === '%' && v >= 100 ? 'var(--pos)' : PALETTE[i % PALETTE.length];
      return '<div class="prog-row">' +
        '<div class="prog-top"><span class="prog-n">' + esc(c) + '</span>' +
        '<span class="prog-v">' + esc(axisLabel(v, spec.unit)) + '</span></div>' +
        '<div class="prog-track"><div class="prog-fill" style="width:' + pctW.toFixed(1) + '%;background:' + col +
        ';animation-delay:' + (i * 55) + 'ms"></div></div></div>';
    }).join('') + '</div>';
  }

  /* ---------- entry ---------- */
  /**
   * Charts are laid out in viewBox units. If the SVG is then scaled down to fit
   * a half-width panel, every label shrinks with it — 10px text renders at 7px
   * and the axis becomes unreadable. Passing the measured width makes one
   * viewBox unit equal one device pixel, so type sizes are honest.
   */
  C.render = function (spec, width) {
    if (!spec) return '';
    if (width) spec._w = Math.max(360, Math.round(width));
    try {
      switch (spec.kind) {
        case 'line': return lineChart(spec);
        case 'area': return lineChart(spec);
        case 'bar': return barChart(spec, false);
        case 'stackedBar': return barChart(spec, true);
        case 'waterfall': return waterfall(spec);
        case 'donut':
          /* a donut is only honest at three slices or fewer */
          return (spec.categories || []).length > 3 ? composition(spec) : donut(spec);
        case 'composition': return composition(spec);
        case 'progress': return progress(spec);
        default: return lineChart(spec);
      }
    } catch (e) {
      if (global.console) console.error('[chart]', spec && spec.title, e);
      return '<div class="empty">Chart unavailable</div>';
    }
  };

  /** Re-render every chart at the width its container actually got. */
  C.fit = function (root, blocks) {
    if (!root || !blocks) return;
    Array.prototype.forEach.call(root.querySelectorAll('.panel[data-blk]'), function (panel) {
      var i = parseInt(panel.getAttribute('data-blk'), 10);
      var b = blocks[i];
      if (!b || b.type !== 'chart') return;
      var wrap = panel.querySelector('.chart-wrap');
      if (!wrap) return;
      var w = Math.round(wrap.clientWidth);
      if (!w || Math.abs(w - (b._w || 720)) < 10) return;
      var body = wrap.parentNode;
      body.innerHTML = C.render(b, w);
    });
  };

  C.PALETTE = PALETTE;
  global.Charts = C;
})(window);
