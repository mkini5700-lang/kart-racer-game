// Wobblewheel Grand Prix — track definitions and centreline maths.
//
// Each circuit is a closed Catmull-Rom loop through hand-placed control
// points. We resample it into evenly spaced centreline points carrying a
// tangent, a normal, cumulative arc length and a curvature estimate; the
// physics, the AI drivers, the minimap and the renderer all read that one
// sampled loop, so they can never disagree about where the road is.
'use strict';

(function (global) {
  // Deterministic RNG (mulberry32) so decoration scatter and item rolls are
  // identical on every load — screenshots and replays stay reproducible.
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const TRACKS = [
    {
      id: 'cloverfield',
      name: 'Cloverfield Circuit',
      tagline: 'Rolling meadows, lazy sweepers, one sneaky hairpin.',
      laps: 3,
      width: 27,
      seed: 1123,
      theme: {
        ground: '#79b657', groundDark: '#6aa84c', groundLight: '#8ac46a',
        road: '#4a4f5c', roadDark: '#414654', edgeA: '#e8e4da', edgeB: '#d64541',
        line: '#f5f1e3', decor: 'meadow', water: '#57a7c9',
        skyTop: '#8ec9e8', skyBottom: '#dff3e2', accent: '#2e7d46',
      },
      points: [
        [0, -190], [95, -185], [165, -140], [185, -70], [140, -15],
        [165, 55], [215, 110], [195, 180], [110, 205], [45, 160],
        [-15, 195], [-85, 215], [-150, 175], [-140, 95], [-185, 45],
        [-225, -25], [-195, -95], [-130, -120], [-95, -175],
      ],
    },
    {
      id: 'duneberry',
      name: 'Duneberry Dash',
      tagline: 'Sunset sand, cactus chicanes and a canyon plunge.',
      laps: 3,
      width: 26,
      seed: 4711,
      theme: {
        ground: '#e3b96e', groundDark: '#d9ab58', groundLight: '#eec987',
        road: '#5b4a44', roadDark: '#50403b', edgeA: '#f6ead2', edgeB: '#c75b39',
        line: '#f9efdb', decor: 'desert', water: '#e08a4e',
        skyTop: '#f2a65a', skyBottom: '#f7dcb0', accent: '#b3542e',
      },
      points: [
        [0, -200], [80, -215], [150, -175], [135, -105], [75, -80],
        [95, -20], [170, 15], [225, 70], [200, 145], [120, 165],
        [95, 225], [10, 245], [-60, 205], [-55, 130], [-120, 95],
        [-195, 110], [-240, 45], [-205, -35], [-230, -115], [-160, -165],
        [-80, -150],
      ],
    },
    {
      id: 'frostlight',
      name: 'Frostlight Harbor',
      tagline: 'Dusk ice, lamp-lit pines and a frozen harbour straight.',
      laps: 3,
      width: 28,
      seed: 9021,
      theme: {
        ground: '#dfe9f2', groundDark: '#cddce9', groundLight: '#eef4fa',
        road: '#3d4a63', roadDark: '#35425a', edgeA: '#f2f6fb', edgeB: '#3f7fbf',
        line: '#eaf2fb', decor: 'frost', water: '#7fb6d9',
        skyTop: '#2c3e63', skyBottom: '#9db8d6', accent: '#35608f',
      },
      points: [
        [0, -210], [110, -200], [190, -150], [205, -65], [150, -5],
        [175, 70], [240, 120], [215, 200], [125, 220], [60, 170],
        [-5, 215], [-90, 235], [-165, 195], [-155, 105], [-205, 50],
        [-245, -30], [-210, -110], [-135, -140], [-95, -195],
      ],
    },
  ];

  function catmull(p0, p1, p2, p3, t) {
    const t2 = t * t, t3 = t2 * t;
    return [
      0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t +
        (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
        (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
      0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
    ];
  }

  // Resample the loop to ~3.2-unit spacing. Returns the sampled centreline
  // plus helpers to query position/heading at any arc length s (wrapping).
  function buildTrack(def) {
    const pts = def.points;
    const n = pts.length;
    const raw = [];
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i];
      const p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const steps = Math.max(6, Math.round(segLen / 3.2));
      for (let j = 0; j < steps; j++) raw.push(catmull(p0, p1, p2, p3, j / steps));
    }
    const m = raw.length;
    const samples = new Array(m);
    let length = 0;
    for (let i = 0; i < m; i++) {
      const prev = raw[(i - 1 + m) % m], cur = raw[i], next = raw[(i + 1) % m];
      if (i > 0) length += Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
      let tx = next[0] - prev[0], ty = next[1] - prev[1];
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      samples[i] = {
        x: cur[0], y: cur[1], tx, ty, nx: -ty, ny: tx,
        s: length, curve: 0,
      };
    }
    const total = length + Math.hypot(raw[0][0] - raw[m - 1][0], raw[0][1] - raw[m - 1][1]);
    // Curvature: heading change over a +-6 sample window, smoothed.
    for (let i = 0; i < m; i++) {
      const a = samples[(i - 6 + m) % m], b = samples[(i + 6) % m];
      let d = Math.atan2(b.ty, b.tx) - Math.atan2(a.ty, a.tx);
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      samples[i].curve = d / Math.max(1, (b.s - a.s + total) % total);
    }
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (const s of samples) {
      minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
      minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
    }

    function at(s) {
      // Binary search the sample at arc length s (wraps around the loop).
      let w = ((s % total) + total) % total;
      let lo = 0, hi = m - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (samples[mid].s <= w) lo = mid; else hi = mid - 1;
      }
      const a = samples[lo], b = samples[(lo + 1) % m];
      const seg = ((b.s - a.s) + total) % total || 1;
      const f = Math.min(1, Math.max(0, (w - a.s) / seg));
      return {
        x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f,
        tx: a.tx + (b.tx - a.tx) * f, ty: a.ty + (b.ty - a.ty) * f,
        nx: a.nx + (b.nx - a.nx) * f, ny: a.ny + (b.ny - a.ny) * f,
        curve: a.curve + (b.curve - a.curve) * f, index: lo,
      };
    }

    // Nearest centreline sample near a hint index (karts move continuously,
    // so a local window search is both fast and avoids snapping to a
    // parallel stretch of road). Falls back to a full scan when lost.
    function nearest(x, y, hint) {
      let best = -1, bestD = Infinity;
      const scan = (from, to) => {
        for (let k = from; k <= to; k++) {
          const i = ((k % m) + m) % m;
          const dx = samples[i].x - x, dy = samples[i].y - y;
          const d = dx * dx + dy * dy;
          if (d < bestD) { bestD = d; best = i; }
        }
      };
      if (hint == null || hint < 0) scan(0, m - 1);
      else {
        scan(hint - 40, hint + 40);
        if (bestD > 60 * 60) { best = -1; bestD = Infinity; scan(0, m - 1); }
      }
      const s = samples[best];
      const lateral = (x - s.x) * s.nx + (y - s.y) * s.ny;
      const along = (x - s.x) * s.tx + (y - s.y) * s.ty;
      return { index: best, s: s.s + along, lateral, dist: Math.sqrt(bestD), sample: s };
    }

    return { def, samples, total, at, nearest, bounds: { minX, minY, maxX, maxY } };
  }

  global.WW = global.WW || {};
  global.WW.TRACKS = TRACKS;
  global.WW.buildTrack = buildTrack;
  global.WW.mulberry32 = mulberry32;
})(typeof window !== 'undefined' ? window : globalThis);
