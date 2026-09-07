/* ══════════════════════════════════════════════════════════════
   hero.js — splash background.

   A guilloché engraving: the interference pattern used on banknotes,
   share certificates and bearer bonds. Hairline epitrochoids on a
   plane, rotated in real 3D and perspective-projected, with a slow
   raking highlight passing across the plate as if over engraved metal.

   Deliberately not particles and not an aurora blob — both are ten
   seconds from a CDN and everyone in the room has seen them.
   ══════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var Hero = {};
  var raf = null, canvas = null, ctx = null, W = 0, H = 0, DPR = 1, t0 = 0, running = false;

  /* Rosette definitions: R (fixed circle), r (rolling circle), d (pen offset).
     R is an exact multiple of r in every ring, so (R+r)/r is a whole number and
     each curve closes after one revolution into a clean n-petal rosette. Ratios
     that do not divide produce the scribbled mesh you see on cheap imitations. */
  /* d stays close to r: a large pen offset turns the scallops into big
     overlapping circles, which is what an imitation looks like. Each ring is
     also drawn twice, the second copy rotated half a petal, to give the
     interlaced double line of real engine-turning. */
  var RINGS = [
    { R: 216, r: 24, d: 30, w: 0.50, a: 0.32 },   /* 10 petals */
    { R: 200, r: 25, d: 34, w: 0.50, a: 0.30 },   /*  9 petals */
    { R: 182, r: 26, d: 31, w: 0.48, a: 0.28 },   /*  8 petals */
    { R: 165, r: 15, d: 22, w: 0.46, a: 0.30 },   /* 12 petals */
    { R: 148, r: 18.5, d: 24, w: 0.46, a: 0.27 }, /*  9 petals */
    { R: 130, r: 13, d: 19, w: 0.44, a: 0.29 },   /* 11 petals */
    { R: 112, r: 14, d: 18, w: 0.44, a: 0.26 },   /*  9 petals */
    { R: 96, r: 12, d: 16, w: 0.42, a: 0.28 },    /*  9 petals */
    { R: 78, r: 13, d: 15, w: 0.42, a: 0.25 },    /*  7 petals */
    { R: 60, r: 10, d: 13, w: 0.40, a: 0.26 },    /*  7 petals */
    { R: 44, r: 11, d: 11, w: 0.40, a: 0.23 },    /*  5 petals */
    { R: 30, r: 10, d: 9, w: 0.38, a: 0.22 }      /*  4 petals */
  ];
  var STEPS = 720;
  var COPIES = 2;

  /* precomputed flat points per ring, in plate space */
  var PLATE = RINGS.map(function (g) {
    var pts = [], k = (g.R + g.r) / g.r;
    var turns = g.r / gcdInt(g.R, g.r);          /* revolutions before the curve closes */
    for (var i = 0; i <= STEPS; i++) {
      var t = (i / STEPS) * Math.PI * 2 * turns;
      pts.push([
        (g.R + g.r) * Math.cos(t) - g.d * Math.cos(k * t),
        (g.R + g.r) * Math.sin(t) - g.d * Math.sin(k * t)
      ]);
    }
    return pts;
  });

  function gcdInt(a, b) { a = Math.abs(Math.round(a)); b = Math.abs(Math.round(b)); while (b) { var t = b; b = a % b; a = t; } return a || 1; }
  function gcd(a, b) { return gcdInt(a, b); }

  function size() {
    if (!canvas) return;
    DPR = Math.min(global.devicePixelRatio || 1, 2);
    var r = canvas.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width));
    H = Math.max(1, Math.round(r.height));
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  function draw(now) {
    if (!running || !ctx) return;
    if (!t0) t0 = now;
    var e = (now - t0) / 1000;

    ctx.clearRect(0, 0, W, H);

    var cx = W * 0.5, cy = H * 0.5;
    /* Fit the whole plate inside the shorter axis. Scaling to the LONGER axis
       pushes the rosette off-screen and leaves only its chaotic outer edge. */
    var reach = 270;                       /* max radius of the outermost ring: R + r + d */
    var scale = (Math.min(W, H) * 0.46) / reach;

    /* slow 3D attitude — never a full spin, just a breathing tilt */
    var rotZ = e * 0.028;
    var rotX = 0.60 + Math.sin(e * 0.11) * 0.10;
    var cosZ = Math.cos(rotZ), sinZ = Math.sin(rotZ);
    var cosX = Math.cos(rotX), sinX = Math.sin(rotX);
    var FOCAL = 900;

    /* raking light sweeps across the plate */
    var rake = ((e * 0.10) % 1.6) - 0.3;

    for (var g = 0; g < PLATE.length; g++) {
      var pts = PLATE[g], cfg = RINGS[g];
      var petals = (cfg.R + cfg.r) / cfg.r;
      for (var cp = 0; cp < COPIES; cp++) {
      /* each ring counter-rotates slightly — this is what makes the moiré breathe.
         the second copy sits half a petal round, interlacing the two curves. */
      var pz = rotZ * (g % 2 ? -0.55 : 0.85) + g * 0.22 + (cp * Math.PI / petals);
      var cpz = Math.cos(pz), spz = Math.sin(pz);

      ctx.beginPath();
      var started = false;
      for (var i = 0; i < pts.length; i++) {
        var x0 = pts[i][0], y0 = pts[i][1];
        /* per-ring spin */
        var x1 = x0 * cpz - y0 * spz;
        var y1 = x0 * spz + y0 * cpz;
        /* plate spin */
        var x2 = x1 * cosZ - y1 * sinZ;
        var y2 = x1 * sinZ + y1 * cosZ;
        /* tilt about X */
        var y3 = y2 * cosX;
        var z3 = y2 * sinX;
        /* perspective */
        var k = FOCAL / (FOCAL + z3);
        var sx = cx + x2 * k * scale;
        var sy = cy + y3 * k * scale;
        if (!started) { ctx.moveTo(sx, sy); started = true; }
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();

      /* highlight band: alpha peaks where the rake crosses this ring */
      var band = 1 - Math.min(1, Math.abs((g / PLATE.length) - rake) * 2.6);
      var alpha = cfg.a * (0.55 + band * 0.75) * (cp ? 0.62 : 1);
      ctx.strokeStyle = 'rgba(201,164,92,' + alpha.toFixed(3) + ')';
      ctx.lineWidth = cfg.w;
      ctx.stroke();
      }
    }

    /* engraved centre rule — a single crisp line, the "instrument" cue */
    ctx.beginPath();
    ctx.moveTo(cx - 46, cy);
    ctx.lineTo(cx + 46, cy);
    ctx.strokeStyle = 'rgba(201,164,92,0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    raf = global.requestAnimationFrame(draw);
  }

  function drawStatic() {
    running = true;
    draw(performance.now());
    running = false;
    if (raf) { global.cancelAnimationFrame(raf); raf = null; }
  }

  Hero.start = function (el) {
    canvas = el;
    if (!canvas || !canvas.getContext) return;
    try { ctx = canvas.getContext('2d'); } catch (e) { return; }
    if (!ctx) return;
    size();
    global.addEventListener('resize', size, { passive: true });

    if (global.Fmt && global.Fmt.reduced()) { drawStatic(); return; }
    running = true;
    t0 = 0;
    raf = global.requestAnimationFrame(draw);
  };

  Hero.stop = function () {
    running = false;
    if (raf) { global.cancelAnimationFrame(raf); raf = null; }
    global.removeEventListener('resize', size);
  };

  global.Hero = Hero;
})(window);
