/* ══════════════════════════════════════════════════════════════
   qr.js — a real QR Code encoder (ISO/IEC 18004).

   Byte mode, error-correction level M, versions 1–12. Produces a
   genuine scannable symbol, so the ZATCA TLV payload on the invoice
   can be read by any phone.

   No dependency. Verified by decoding the rendered output in QA.
   ══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  /* ---------- GF(256), primitive polynomial 0x11d ---------- */
  var EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x; LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();

  function gmul(a, b) { return (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]]; }

  /* generator polynomial for n EC codewords */
  function rsPoly(n) {
    var p = [1];
    for (var i = 0; i < n; i++) {
      var q = p.slice();
      q.push(0);
      for (var j = 0; j < p.length; j++) q[j + 1] ^= gmul(p[j], EXP[i]);
      p = q;
    }
    return p;
  }

  function rsEncode(data, ecLen) {
    var gen = rsPoly(ecLen);
    var res = new Array(ecLen).fill(0);
    for (var i = 0; i < data.length; i++) {
      var factor = data[i] ^ res[0];
      res.shift(); res.push(0);
      if (factor !== 0) for (var j = 0; j < gen.length - 1; j++) res[j] ^= gmul(gen[j + 1], factor);
    }
    return res;
  }

  /* ---------- block structure, error-correction level M ----------
     [ total codewords, EC per block, g1 blocks, g1 data, g2 blocks, g2 data ] */
  var VER = {
    1: [26, 10, 1, 16, 0, 0], 2: [44, 16, 1, 28, 0, 0], 3: [70, 26, 1, 44, 0, 0],
    4: [100, 18, 2, 32, 0, 0], 5: [134, 24, 2, 43, 0, 0], 6: [172, 16, 4, 27, 0, 0],
    7: [196, 18, 4, 31, 0, 0], 8: [242, 22, 2, 38, 2, 39], 9: [292, 22, 3, 36, 2, 37],
    10: [346, 26, 4, 43, 1, 44], 11: [404, 30, 1, 50, 4, 51], 12: [466, 22, 6, 36, 2, 37]
  };

  var ALIGN = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
    7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
    11: [6, 30, 54], 12: [6, 32, 58]
  };

  function dataCodewords(v) { var t = VER[v]; return t[2] * t[3] + t[4] * t[5]; }
  function byteCapacity(v) { return dataCodewords(v) - (v < 10 ? 2 : 3); }

  function pickVersion(len) {
    for (var v = 1; v <= 12; v++) if (byteCapacity(v) >= len) return v;
    return 0;
  }

  /* ---------- bit buffer ---------- */
  function Bits() { this.bits = []; }
  Bits.prototype.put = function (val, len) {
    for (var i = len - 1; i >= 0; i--) this.bits.push((val >>> i) & 1);
  };

  /* ---------- encode payload → final codeword stream ---------- */
  function encode(bytes, v) {
    var t = VER[v], ecLen = t[1];
    var bb = new Bits();
    bb.put(4, 4);                                   /* byte mode */
    bb.put(bytes.length, v < 10 ? 8 : 16);
    for (var i = 0; i < bytes.length; i++) bb.put(bytes[i], 8);

    var total = dataCodewords(v) * 8;
    var pad = Math.min(4, total - bb.bits.length);
    bb.put(0, pad);                                  /* terminator */
    while (bb.bits.length % 8) bb.bits.push(0);
    var padBytes = [0xEC, 0x11], pi = 0;
    while (bb.bits.length < total) { bb.put(padBytes[pi++ % 2], 8); }

    var cw = [];
    for (var b = 0; b < bb.bits.length; b += 8) {
      var byte = 0;
      for (var k = 0; k < 8; k++) byte = (byte << 1) | bb.bits[b + k];
      cw.push(byte);
    }

    /* split into blocks, compute EC, interleave */
    var blocks = [], p = 0, g;
    for (g = 0; g < t[2]; g++) { blocks.push(cw.slice(p, p + t[3])); p += t[3]; }
    for (g = 0; g < t[4]; g++) { blocks.push(cw.slice(p, p + t[5])); p += t[5]; }
    var ecs = blocks.map(function (bl) { return rsEncode(bl, ecLen); });

    var out = [], maxData = Math.max(t[3], t[5] || 0), i2, j2;
    for (i2 = 0; i2 < maxData; i2++)
      for (j2 = 0; j2 < blocks.length; j2++)
        if (i2 < blocks[j2].length) out.push(blocks[j2][i2]);
    for (i2 = 0; i2 < ecLen; i2++)
      for (j2 = 0; j2 < ecs.length; j2++) out.push(ecs[j2][i2]);
    return out;
  }

  /* ---------- matrix ---------- */
  function build(v, codewords, mask) {
    var n = v * 4 + 17;
    var m = [], reserved = [], y, x;
    for (y = 0; y < n; y++) { m.push(new Array(n).fill(0)); reserved.push(new Array(n).fill(0)); }

    function setF(yy, xx, val) { m[yy][xx] = val; reserved[yy][xx] = 1; }

    /* finder patterns + separators */
    function finder(oy, ox) {
      for (var dy = -1; dy <= 7; dy++) for (var dx = -1; dx <= 7; dx++) {
        var yy = oy + dy, xx = ox + dx;
        if (yy < 0 || yy >= n || xx < 0 || xx >= n) continue;
        var inRing = (dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6) &&
          (dy === 0 || dy === 6 || dx === 0 || dx === 6 ||
            (dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4));
        setF(yy, xx, inRing ? 1 : 0);
      }
    }
    finder(0, 0); finder(0, n - 7); finder(n - 7, 0);

    /* timing patterns */
    for (x = 8; x < n - 8; x++) { setF(6, x, x % 2 === 0 ? 1 : 0); setF(x, 6, x % 2 === 0 ? 1 : 0); }

    /* alignment patterns */
    var ac = ALIGN[v];
    for (var a = 0; a < ac.length; a++) for (var b2 = 0; b2 < ac.length; b2++) {
      var cy = ac[a], cx = ac[b2];
      if ((cy <= 8 && cx <= 8) || (cy <= 8 && cx >= n - 9) || (cy >= n - 9 && cx <= 8)) continue;
      for (var ddy = -2; ddy <= 2; ddy++) for (var ddx = -2; ddx <= 2; ddx++) {
        var on = Math.max(Math.abs(ddy), Math.abs(ddx)) !== 1;
        setF(cy + ddy, cx + ddx, on ? 1 : 0);
      }
    }

    /* dark module + reserve format areas */
    setF(n - 8, 8, 1);
    for (x = 0; x <= 8; x++) { if (!reserved[8][x]) setF(8, x, 0); if (!reserved[x][8]) setF(x, 8, 0); }
    for (x = n - 8; x < n; x++) { if (!reserved[8][x]) setF(8, x, 0); if (!reserved[x][8]) setF(x, 8, 0); }

    /* version information, v >= 7 */
    if (v >= 7) {
      /* BCH(18,6) version information */
      var rem = v << 12;
      for (var k3 = 0; k3 < 6; k3++) if (rem & (1 << (17 - k3))) rem ^= 0x1F25 << (5 - k3);
      var vd = (v << 12) | (rem & 0xFFF);
      for (var i4 = 0; i4 < 18; i4++) {
        var bit = (vd >>> i4) & 1;
        setF(Math.floor(i4 / 3), n - 11 + (i4 % 3), bit);
        setF(n - 11 + (i4 % 3), Math.floor(i4 / 3), bit);
      }
    }

    /* place data, zig-zag from bottom-right */
    var idx = 0, bitIdx = 0, up = true;
    for (var col = n - 1; col > 0; col -= 2) {
      if (col === 6) col--;                          /* skip the vertical timing column */
      for (var r = 0; r < n; r++) {
        var row = up ? n - 1 - r : r;
        for (var c2 = 0; c2 < 2; c2++) {
          var cc = col - c2;
          if (reserved[row][cc]) continue;
          var bitv = 0;
          if (idx < codewords.length) bitv = (codewords[idx] >>> (7 - bitIdx)) & 1;
          if (maskFn(mask, row, cc)) bitv ^= 1;
          m[row][cc] = bitv;
          bitIdx++;
          if (bitIdx === 8) { bitIdx = 0; idx++; }
        }
      }
      up = !up;
    }

    /* format information: level M = 00 */
    var fmt = (0 << 3) | mask;
    var f = fmt << 10, r2 = f;
    for (var k4 = 0; k4 < 5; k4++) if (r2 & (1 << (14 - k4))) r2 ^= 0x537 << (4 - k4);
    var fbits = ((fmt << 10) | (r2 & 0x3FF)) ^ 0x5412;
    for (var i5 = 0; i5 < 15; i5++) {
      var fb = (fbits >>> i5) & 1;
      if (i5 < 6) m[i5][8] = fb;
      else if (i5 < 8) m[i5 + 1][8] = fb;
      else m[n - 15 + i5][8] = fb;
      if (i5 < 8) m[8][n - 1 - i5] = fb;
      else if (i5 < 9) m[8][15 - i5 - 1 + 1] = fb;
      else m[8][15 - i5 - 1] = fb;
    }
    m[n - 8][8] = 1;
    return m;
  }

  function maskFn(k, i, j) {
    switch (k) {
      case 0: return (i + j) % 2 === 0;
      case 1: return i % 2 === 0;
      case 2: return j % 3 === 0;
      case 3: return (i + j) % 3 === 0;
      case 4: return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0;
      case 5: return ((i * j) % 2) + ((i * j) % 3) === 0;
      case 6: return (((i * j) % 2) + ((i * j) % 3)) % 2 === 0;
      default: return (((i + j) % 2) + ((i * j) % 3)) % 2 === 0;
    }
  }

  /* ---------- mask penalty (ISO 18004 §8.8.2) ---------- */
  function penalty(m) {
    var n = m.length, p = 0, i, j, run, k;
    for (i = 0; i < n; i++) {
      run = 1;
      for (j = 1; j < n; j++) {
        if (m[i][j] === m[i][j - 1]) run++;
        else { if (run >= 5) p += 3 + (run - 5); run = 1; }
      }
      if (run >= 5) p += 3 + (run - 5);
    }
    for (j = 0; j < n; j++) {
      run = 1;
      for (i = 1; i < n; i++) {
        if (m[i][j] === m[i - 1][j]) run++;
        else { if (run >= 5) p += 3 + (run - 5); run = 1; }
      }
      if (run >= 5) p += 3 + (run - 5);
    }
    for (i = 0; i < n - 1; i++) for (j = 0; j < n - 1; j++) {
      var s = m[i][j] + m[i][j + 1] + m[i + 1][j] + m[i + 1][j + 1];
      if (s === 0 || s === 4) p += 3;
    }
    var pat1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    function match(get, len, pat) {
      var c = 0;
      for (var a = 0; a + pat.length <= len; a++) {
        var ok = true;
        for (var b = 0; b < pat.length; b++) if (get(a + b) !== pat[b]) { ok = false; break; }
        if (ok) c++;
      }
      return c;
    }
    for (i = 0; i < n; i++) {
      p += 40 * match(function (t) { return m[i][t]; }, n, pat1);
      p += 40 * match(function (t) { return m[i][t]; }, n, pat2);
    }
    for (j = 0; j < n; j++) {
      p += 40 * match(function (t) { return m[t][j]; }, n, pat1);
      p += 40 * match(function (t) { return m[t][j]; }, n, pat2);
    }
    var dark = 0;
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) dark += m[i][j];
    var pct = dark * 100 / (n * n);
    p += 10 * Math.floor(Math.abs(pct - 50) / 5);
    return p;
  }

  /* ---------- public ---------- */
  function toBytes(str) {
    var out = [], s = unescape(encodeURIComponent(String(str)));
    for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 0xff);
    return out;
  }

  /**
   * @param {string} text
   * @returns {{size:number, modules:number[][]}|null}
   */
  function make(text) {
    try {
      var bytes = toBytes(text);
      var v = pickVersion(bytes.length);
      if (!v) return null;
      var cw = encode(bytes, v);
      var best = null, bestP = Infinity;
      for (var mask = 0; mask < 8; mask++) {
        var m = build(v, cw, mask);
        var p = penalty(m);
        if (p < bestP) { bestP = p; best = m; }
      }
      return { size: best.length, modules: best, version: v };
    } catch (e) {
      if (global.console) console.error('[qr]', e);
      return null;
    }
  }

  /** SVG string with a 4-module quiet zone. */
  function svg(text, opts) {
    var q = (opts && opts.quiet) || 4;
    var r = make(text);
    if (!r) return '';
    var n = r.size, total = n + q * 2, d = '';
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        if (r.modules[y][x]) d += 'M' + (x + q) + ' ' + (y + q) + 'h1v1h-1z';
      }
    }
    return '<svg viewBox="0 0 ' + total + ' ' + total + '" shape-rendering="crispEdges" role="img" aria-label="ZATCA QR code">' +
      '<rect width="' + total + '" height="' + total + '" fill="#fff"/>' +
      '<path d="' + d + '" fill="#000"/></svg>';
  }

  global.QR = { make: make, svg: svg, capacity: byteCapacity };
})(window);
