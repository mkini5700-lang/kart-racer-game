// Wobblewheel Grand Prix — a complete little kart racer.
//
// Eight karts, three hand-built circuits, item boxes, drifting with
// mini-turbo boosts, homing sprockets, peel traps, bubble shields and a
// proper results sheet. Canvas 2D with a rotating chase camera; all art is
// drawn with paths at runtime and all sound is synthesised (see audio.js),
// so the game is a handful of static files with zero network requests.
//
// Controls: arrows / WASD drive, Shift drifts, Space (or E, or a mouse
// click) uses the held item, holding the mouse and dragging steers,
// Esc/P pauses, M mutes, R restarts the race.
'use strict';

(function () {
  const W = 1280, H = 720;
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const audio = window.WW.audio;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  function angleWrap(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }
  function fmtTime(t) {
    if (t == null || !isFinite(t)) return '--:--.---';
    const m = Math.floor(t / 60), s = t - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(3);
  }

  const RACERS = [
    { name: 'You', body: '#e23b3b', accent: '#ffd23f', helmet: '#f5f5f5' },
    { name: 'Bramble', body: '#3f7fbf', accent: '#bfe3ff', helmet: '#274b73' },
    { name: 'Saffron', body: '#f2a81d', accent: '#7a3b12', helmet: '#fff3d6' },
    { name: 'Miso', body: '#7ac74f', accent: '#2e5d1e', helmet: '#eaf7dc' },
    { name: 'Juniper', body: '#8e5cc9', accent: '#ffd6f2', helmet: '#4a2b73' },
    { name: 'Cobble', body: '#5b6672', accent: '#ffb03a', helmet: '#2e343b' },
    { name: 'Taffy', body: '#ef6aa5', accent: '#7a1f45', helmet: '#ffe3ef' },
    { name: 'Pico', body: '#1fa8a0', accent: '#d8fffa', helmet: '#0d5a55' },
  ];
  const KART_COLORS = [
    { body: '#e23b3b', accent: '#ffd23f', helmet: '#f5f5f5', label: 'Crimson' },
    { body: '#2563eb', accent: '#bfe3ff', helmet: '#eaf4ff', label: 'Azure' },
    { body: '#f2a81d', accent: '#7a3b12', helmet: '#fff3d6', label: 'Sunny' },
    { body: '#22a06b', accent: '#d9ffe9', helmet: '#eafff2', label: 'Mint' },
    { body: '#8e5cc9', accent: '#ffd6f2', helmet: '#f3e8ff', label: 'Violet' },
    { body: '#ef6aa5', accent: '#7a1f45', helmet: '#ffe3ef', label: 'Coral' },
  ];
  const ITEMS = {
    comet: { name: 'Comet Boost', icon: 'comet' },
    triple: { name: 'Triple Comet', icon: 'triple' },
    peel: { name: 'Peel Trap', icon: 'peel' },
    oil: { name: 'Oil Slick', icon: 'oil' },
    sprocket: { name: 'Seeker Sprocket', icon: 'sprocket' },
    shield: { name: 'Bubble Shield', icon: 'shield' },
  };

  // ------------------------------------------------------------- state
  const G = {
    mode: 'menu', // menu | countdown | race | results
    paused: false,
    trackIndex: 0,
    kartColor: 0,
    track: null,
    decor: [],
    itemBoxes: [],
    boostPads: [],
    karts: [],
    particles: [],
    skids: [],
    projectiles: [],
    drops: [],
    raceTime: 0,
    countdownT: 0,
    countdownStep: 4,
    message: '', messageT: 0, messageSub: '',
    cam: { x: 0, y: 0, angle: 0, zoom: 13, shake: 0 },
    buttons: [],
    mouse: { x: 0, y: 0, down: false, downAt: 0, downX: 0 },
    keys: {},
    autopilot: false,
    staged: null,
    finishDelay: -1,
    results: [],
    rng: window.WW.mulberry32(20261223),
    groundPattern: null,
    time: 0,
  };
  const player = () => G.karts[0];

  // ------------------------------------------------------------- setup
  function makeGroundPattern(theme) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = theme.ground; g.fillRect(0, 0, 256, 256);
    const rng = window.WW.mulberry32(777);
    for (let i = 0; i < 110; i++) {
      g.fillStyle = rng() < 0.5 ? theme.groundDark : theme.groundLight;
      g.globalAlpha = 0.2 + rng() * 0.26;
      const r = 8 + rng() * 30;
      g.beginPath(); g.ellipse(rng() * 256, rng() * 256, r, r * (0.5 + rng() * 0.6), rng() * 3, 0, 7); g.fill();
    }
    g.globalAlpha = 0.55;
    for (let i = 0; i < 900; i++) {
      g.fillStyle = rng() < 0.5 ? theme.groundDark : theme.groundLight;
      g.fillRect(rng() * 256, rng() * 256, 2, 2);
    }
    g.globalAlpha = 1;
    return ctx.createPattern(c, 'repeat');
  }

  function buildDecor(track) {
    const def = track.def, theme = def.theme, half = def.width / 2;
    const rng = window.WW.mulberry32(def.seed);
    const decor = [];
    const clearOfRoad = (x, y, margin) => {
      for (let i = 0; i < track.samples.length; i += 3) {
        const s = track.samples[i];
        const dx = s.x - x, dy = s.y - y;
        if (dx * dx + dy * dy < margin * margin) return false;
      }
      return true;
    };
    for (let s = 0; s < track.total; s += 9 + rng() * 9) {
      for (const side of [-1, 1]) {
        if (rng() < 0.16) continue;
        const p = track.at(s + rng() * 8);
        // Bias decoration toward the road so the frame always feels dressed.
        const off = half + 5 + Math.pow(rng(), 1.6) * 34;
        const x = p.x + p.nx * off * side, y = p.y + p.ny * off * side;
        if (!clearOfRoad(x, y, half + 4.2)) continue;
        const roll = rng();
        let type;
        if (theme.decor === 'meadow') type = roll < 0.52 ? 'tree' : roll < 0.7 ? 'bush' : roll < 0.87 ? 'flowers' : 'rock';
        else if (theme.decor === 'desert') type = roll < 0.4 ? 'cactus' : roll < 0.6 ? 'rock' : roll < 0.8 ? 'shrub' : 'mesa';
        else type = roll < 0.5 ? 'pine' : roll < 0.7 ? 'lamp' : roll < 0.87 ? 'snowman' : 'rock';
        decor.push({ x, y, type, scale: 0.8 + rng() * 0.9, rot: rng() * Math.PI * 2, seed: rng() });
      }
    }
    // Tire stacks on the outside of the sharpest corners.
    for (let i = 0; i < track.samples.length; i += 4) {
      const s = track.samples[i];
      if (Math.abs(s.curve) > 0.016 && rng() < 0.55) {
        const side = s.curve > 0 ? -1 : 1;
        const x = s.x + s.nx * (half + 2.6) * side, y = s.y + s.ny * (half + 2.6) * side;
        if (clearOfRoad(x, y, half + 1.2)) decor.push({ x, y, type: 'tires', scale: 1, rot: rng() * 3, seed: rng() });
      }
    }
    return decor;
  }

  function setupRace(trackIndex, attract) {
    const def = window.WW.TRACKS[trackIndex];
    G.trackIndex = trackIndex;
    G.track = window.WW.buildTrack(def);
    G.decor = buildDecor(G.track);
    G.groundPattern = makeGroundPattern(def.theme);
    G.particles = []; G.skids = []; G.projectiles = []; G.drops = [];
    G.raceTime = 0; G.finishDelay = -1; G.results = [];
    G.message = ''; G.messageT = 0;
    G.rng = window.WW.mulberry32(def.seed * 31 + 7);

    // Item box rows and boost pads spaced around the lap.
    G.itemBoxes = [];
    const rows = 6;
    for (let r = 0; r < rows; r++) {
      const s = (r + 0.55) / rows * G.track.total;
      for (const lat of [-def.width * 0.28, 0, def.width * 0.28]) {
        const p = G.track.at(s);
        G.itemBoxes.push({ x: p.x + p.nx * lat, y: p.y + p.ny * lat, s, active: true, respawn: 0, phase: G.rng() * 6 });
      }
    }
    G.boostPads = [];
    for (let r = 0; r < 4; r++) {
      const s = (r + 0.18) / 4 * G.track.total;
      const p = G.track.at(s);
      const lat = (r % 2 === 0 ? -1 : 1) * def.width * 0.22;
      G.boostPads.push({ x: p.x + p.nx * lat, y: p.y + p.ny * lat, angle: Math.atan2(p.ty, p.tx), flash: 0 });
    }

    // Grid: two columns behind the line, player in slot 5 of 8 so the
    // start shot shows rivals ahead and the gantry beyond them.
    const order = [1, 2, 3, 4, 0, 5, 6, 7];
    G.karts = RACERS.map((r, i) => {
      const slot = order.indexOf(i);
      const row = Math.floor(slot / 2), col = slot % 2;
      const s = -9 - row * 7.5;
      const lat = col === 0 ? -def.width * 0.2 : def.width * 0.2;
      const p = G.track.at(s);
      const look = G.track.nearest(p.x + p.nx * lat, p.y + p.ny * lat, null);
      const colors = i === 0 ? KART_COLORS[G.kartColor] : r;
      return {
        idx: i, name: r.name, isPlayer: i === 0,
        body: colors.body, accent: colors.accent, helmet: colors.helmet,
        x: p.x + p.nx * lat, y: p.y + p.ny * lat,
        heading: Math.atan2(p.ty, p.tx), vx: 0, vy: 0, vf: 0, steerVis: 0,
        nearIdx: look.index, lastS: look.s, progress: s, lateral: lat,
        lap: 1, lapStart: 0, lapTimes: [], bestLap: null,
        finished: false, finishTime: null, position: slot + 1,
        item: null, itemCharges: 0, rouletteT: 0, rouletteIcon: 'comet',
        boostT: 0, spinT: 0, shield: false, drift: 0, driftCharge: 0,
        wrongWayT: 0, offroad: false, bumpCd: 0, wheelSpin: 0,
        ai: {
          // A spread of talent the player can genuinely beat with clean
          // lines, drifts and items — the fastest rival is still slower
          // than a well-driven player kart.
          skill: i === 0 ? 1.0 : 0.885 + G.rng() * 0.078,
          offset: (G.rng() - 0.5) * def.width * 0.45,
          wander: G.rng() * 100, itemTimer: 2 + G.rng() * 5,
          driftiness: 0.3 + G.rng() * 0.7,
        },
        attract: !!attract,
      };
    });
    updatePositions();
    const p = player();
    G.cam.x = p.x; G.cam.y = p.y; G.cam.angle = p.heading; G.cam.zoom = 13;
  }

  function updatePositions() {
    const sorted = [...G.karts].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    sorted.forEach((k, i) => { k.position = i + 1; });
    return sorted;
  }

  // ------------------------------------------------------------- items
  function rollItem(kart) {
    const frac = (kart.position - 1) / 7; // 0 leading, 1 last
    const table = [
      ['peel', 3 - frac * 1.5], ['oil', 2], ['shield', 2.2],
      ['comet', 2 + frac * 2.5], ['sprocket', 1.6 + frac * 2.2],
      ['triple', frac * frac * 2.4],
    ];
    let sum = 0; for (const [, w] of table) sum += w;
    let roll = G.rng() * sum;
    for (const [id, w] of table) { roll -= w; if (roll <= 0) return id; }
    return 'comet';
  }

  function giveItem(kart) {
    kart.rouletteT = 0.85;
    if (kart.isPlayer && !G.autopilot) audio.rouletteTick();
  }

  function useItem(kart) {
    if (!kart.item || kart.spinT > 0 || kart.finished) return;
    const id = kart.item;
    const fx = Math.cos(kart.heading), fy = Math.sin(kart.heading);
    if (id === 'comet' || id === 'triple') {
      kart.boostT = Math.max(kart.boostT, 1.5);
      if (kart.isPlayer) audio.boost();
      burst(kart.x - fx * 2, kart.y - fy * 2, 16, '#ffb03a', 7, 0.5, 1.6);
      if (id === 'triple' && --kart.itemCharges > 0) return;
    } else if (id === 'peel' || id === 'oil') {
      G.drops.push({
        x: kart.x - fx * 3.2, y: kart.y - fy * 3.2, type: id,
        owner: kart.idx, age: 0, rot: G.rng() * 6,
      });
      if (kart.isPlayer) audio.drop();
    } else if (id === 'shield') {
      kart.shield = true;
      if (kart.isPlayer) audio.shieldUp();
    } else if (id === 'sprocket') {
      // Target the nearest rival ahead within a generous cone.
      let target = null, best = 1e9;
      for (const other of G.karts) {
        if (other === kart || other.finished) continue;
        const gap = other.progress - kart.progress;
        if (gap > 2 && gap < best) { best = gap; target = other; }
      }
      G.projectiles.push({
        x: kart.x + fx * 2.6, y: kart.y + fy * 2.6,
        heading: kart.heading, speed: Math.max(30, kart.vf + 16),
        target, owner: kart.idx, life: 7, spin: 0,
      });
      if (kart.isPlayer) audio.launch();
    }
    kart.item = null; kart.itemCharges = 0;
  }

  function spinKart(kart, cause) {
    if (kart.shield) {
      kart.shield = false;
      burst(kart.x, kart.y, 18, '#9fe8ff', 8, 0.6, 1.4);
      if (kart.isPlayer) { audio.shieldPop(); showMessage('Shield saved you!', ''); }
      return;
    }
    if (kart.spinT > 0) return;
    kart.spinT = cause === 'oil' ? 1.5 : 1.15;
    kart.boostT = 0; kart.drift = 0; kart.driftCharge = 0;
    burst(kart.x, kart.y, 14, '#ffe066', 6, 0.7, 1.5);
    if (kart.isPlayer) { audio.spin(); audio.hit(); G.cam.shake = Math.max(G.cam.shake, 0.5); }
  }

  // ------------------------------------------------------------- particles
  function burst(x, y, n, color, speed, life, size) {
    for (let i = 0; i < n; i++) {
      const a = G.rng() * Math.PI * 2, v = speed * (0.3 + G.rng() * 0.9);
      G.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        life: life * (0.6 + G.rng() * 0.7), maxLife: life,
        size: size * (0.6 + G.rng() * 0.8), color, drag: 2.2,
      });
    }
  }
  function puff(x, y, vx, vy, color, size, life) {
    G.particles.push({ x, y, vx, vy, life, maxLife: life, size, color, drag: 1.4, grow: 2.4 });
  }

  // ------------------------------------------------------------- driving
  function aiControl(kart, dt) {
    const track = G.track, def = track.def;
    const lookAhead = 11 + Math.abs(kart.vf) * 0.62;
    let offset = kart.ai.offset + Math.sin(G.time * 0.23 + kart.ai.wander) * 2.2;
    // Overtake: shift away from a kart directly ahead.
    for (const other of G.karts) {
      if (other === kart) continue;
      const gap = other.progress - kart.progress;
      if (gap > 0 && gap < 9 && Math.abs(other.lateral - kart.lateral) < 4) {
        offset = clamp(other.lateral + (kart.lateral >= other.lateral ? 6.5 : -6.5),
          -def.width * 0.36, def.width * 0.36);
      }
    }
    const p = track.at(kart.progress + lookAhead);
    const tx = p.x + p.nx * offset, ty = p.y + p.ny * offset;
    const desired = Math.atan2(ty - kart.y, tx - kart.x);
    const diff = angleWrap(desired - kart.heading);
    const steer = clamp(diff * 2.4, -1, 1);

    // Corner speed from the sharpest curvature in the braking zone.
    let maxCurve = 0;
    for (let d = 4; d < 46; d += 6) {
      const c = Math.abs(track.at(kart.progress + d).curve);
      if (c > maxCurve) maxCurve = c;
    }
    let top = 40 * kart.ai.skill;
    // Gentle rubber-banding around the player keeps the pack honest but close.
    if (!kart.isPlayer && !G.autopilot) {
      const gap = player().progress - kart.progress;
      top *= 1 + clamp(gap / 1100, -0.045, 0.055);
    }
    if (kart.isPlayer && G.autopilot) top *= 1.02;
    const cornerSpeed = maxCurve > 0.001 ? Math.sqrt(29 / maxCurve) : top;
    const target = clamp(Math.min(top, cornerSpeed * (0.88 + kart.ai.skill * 0.12)), 13, top + 6);
    const throttle = kart.vf < target ? 1 : 0;
    const brake = kart.vf > target + 4 ? 1 : 0;
    const drift = Math.abs(diff) > 0.55 && kart.vf > 21 && kart.ai.driftiness > 0.45;

    kart.ai.itemTimer -= dt;
    let use = false;
    if (kart.item && kart.ai.itemTimer <= 0 && !G.staged) {
      use = true;
      kart.ai.itemTimer = 3 + G.rng() * 6;
    }
    return { steer, throttle, brake, drift, useItem: use };
  }

  function playerControl() {
    const k = G.keys;
    let steer = 0;
    if (k.ArrowLeft || k.KeyA) steer -= 1;
    if (k.ArrowRight || k.KeyD) steer += 1;
    if (G.mouse.down && G.time - G.mouse.downAt > 0.22) {
      // Hold-and-drag steering: kart turns toward the pointer side.
      steer = clamp((G.mouse.x - W / 2) / 260, -1, 1);
    }
    return {
      steer,
      throttle: (k.ArrowUp || k.KeyW) ? 1 : 0,
      brake: (k.ArrowDown || k.KeyS) ? 1 : 0,
      drift: !!(k.ShiftLeft || k.ShiftRight),
      useItem: false, // handled on keydown / click edges
    };
  }

  function stepKart(kart, ctrl, dt) {
    const def = G.track.def, half = def.width / 2;
    kart.bumpCd = Math.max(0, kart.bumpCd - dt);
    kart.boostT = Math.max(0, kart.boostT - dt);

    if (kart.rouletteT > 0) {
      kart.rouletteT -= dt;
      const ids = Object.keys(ITEMS);
      kart.rouletteIcon = ids[Math.floor(G.time * 14 + kart.idx) % ids.length];
      if (kart.isPlayer && Math.floor(G.time * 14) !== Math.floor((G.time - dt) * 14)) audio.rouletteTick();
      if (kart.rouletteT <= 0) {
        kart.item = rollItem(kart);
        kart.itemCharges = kart.item === 'triple' ? 3 : 1;
        if (kart.isPlayer) { audio.pickup(); showMessage(ITEMS[kart.item].name + '!', 'Space / click to use'); }
      }
    }
    if (ctrl.useItem) useItem(kart);

    const fx = Math.cos(kart.heading), fy = Math.sin(kart.heading);
    const nx = -fy, ny = fx;
    let vf = kart.vx * fx + kart.vy * fy;
    let vl = kart.vx * nx + kart.vy * ny;
    kart.offroad = Math.abs(kart.lateral) > half;

    if (kart.spinT > 0) {
      kart.spinT -= dt;
      kart.heading += dt * 10 * Math.min(1, kart.spinT + 0.25);
      vf *= Math.exp(-2.4 * dt); vl *= Math.exp(-2.4 * dt);
      if (G.rng() < 0.5) puff(kart.x, kart.y, 0, -2, 'rgba(255,224,102,0.9)', 0.7, 0.5);
    } else {
      // Steering: full lock fades a little at top speed; drifting turns harder.
      const speedFactor = clamp(Math.abs(vf) / 9, 0, 1) / (1 + Math.abs(vf) * 0.006);
      const wantDrift = ctrl.drift && Math.abs(ctrl.steer) > 0.25 && vf > 15;
      if (wantDrift && !kart.drift) { kart.drift = Math.sign(ctrl.steer); kart.driftCharge = 0; }
      if (!ctrl.drift && kart.drift) {
        // Release: mini-turbo tiers reward a held drift.
        if (kart.driftCharge > 1.5) { kart.boostT = Math.max(kart.boostT, 1.15); if (kart.isPlayer) audio.boost(); }
        else if (kart.driftCharge > 0.7) { kart.boostT = Math.max(kart.boostT, 0.6); if (kart.isPlayer) audio.boost(); }
        kart.drift = 0; kart.driftCharge = 0;
      }
      if (kart.drift) {
        kart.driftCharge += dt;
        if (Math.sign(ctrl.steer) !== 0 && Math.sign(ctrl.steer) !== kart.drift && Math.abs(ctrl.steer) > 0.6) {
          kart.drift = Math.sign(ctrl.steer); kart.driftCharge *= 0.4;
        }
      }
      const turn = ctrl.steer * 2.05 * speedFactor * (kart.drift ? 1.5 : 1);
      kart.heading += turn * dt * (vf < 0 ? -1 : 1);
      kart.steerVis = lerp(kart.steerVis, ctrl.steer, 1 - Math.exp(-10 * dt));

      const boosting = kart.boostT > 0;
      let top = boosting ? 55 : 40.5;
      if (kart.offroad && !boosting) top = 17;
      if (ctrl.throttle) {
        const accel = boosting ? 34 : 25;
        vf += accel * Math.max(0, 1 - vf / top) * dt + (boosting ? 9 * dt : 0);
      }
      if (ctrl.brake) {
        if (vf > 1) vf -= 36 * dt;
        else vf = Math.max(-11, vf - 14 * dt);
      }
      // Rolling drag + offroad bog.
      vf -= vf * (kart.offroad ? 0.55 : 0.12) * dt;
      if (!ctrl.throttle && !ctrl.brake) vf -= vf * 0.35 * dt;
      const grip = kart.drift ? 2.1 : 8.5;
      vl *= Math.exp(-grip * dt);
      if (kart.drift) vf -= vf * 0.16 * dt;
    }

    const nfx = Math.cos(kart.heading), nfy = Math.sin(kart.heading);
    kart.vx = nfx * vf - nfy * vl;
    kart.vy = nfy * vf + nfx * vl;
    kart.vf = vf;
    kart.x += kart.vx * dt;
    kart.y += kart.vy * dt;
    kart.wheelSpin += vf * dt * 1.4;

    // Progress / lap bookkeeping against the centreline.
    const near = G.track.nearest(kart.x, kart.y, kart.nearIdx);
    kart.nearIdx = near.index;
    kart.lateral = near.lateral;
    let delta = near.s - kart.lastS;
    const total = G.track.total;
    if (delta > total / 2) delta -= total;
    if (delta < -total / 2) delta += total;
    kart.progress += delta;
    kart.lastS = near.s;

    const lapsTotal = def.laps;
    const newLap = clamp(Math.floor(kart.progress / total) + 1, 1, lapsTotal);
    if (newLap > kart.lap && !kart.finished) {
      const lapTime = G.raceTime - kart.lapStart;
      kart.lapTimes.push(lapTime);
      if (kart.bestLap == null || lapTime < kart.bestLap) kart.bestLap = lapTime;
      kart.lapStart = G.raceTime;
      kart.lap = newLap;
      if (kart.isPlayer && G.mode === 'race') {
        audio.lap();
        showMessage(newLap === lapsTotal ? 'FINAL LAP!' : 'Lap ' + newLap,
          'Last lap ' + fmtTime(lapTime));
      }
    }
    if (!kart.finished && kart.progress >= lapsTotal * total) {
      kart.finished = true;
      kart.finishTime = G.raceTime;
      const lapTime = G.raceTime - kart.lapStart;
      kart.lapTimes.push(lapTime);
      if (kart.bestLap == null || lapTime < kart.bestLap) kart.bestLap = lapTime;
      if (kart.isPlayer && G.mode === 'race' && G.finishDelay < 0) {
        G.finishDelay = 1.6;
        audio.fanfare(kart.position === 1);
        for (let i = 0; i < 90; i++) {
          burst(kart.x + (G.rng() - 0.5) * 14, kart.y + (G.rng() - 0.5) * 14, 1,
            ['#e23b3b', '#ffd23f', '#3f7fbf', '#7ac74f', '#ef6aa5'][i % 5], 5, 1.4, 1.1);
        }
      }
    }

    // Wrong-way detection for the player HUD.
    const tangentDot = Math.cos(kart.heading) * near.sample.tx + Math.sin(kart.heading) * near.sample.ty;
    if (tangentDot < -0.45 && vf > 6) kart.wrongWayT += dt; else kart.wrongWayT = 0;

    // Item boxes, boost pads, dropped traps.
    if (!kart.item && kart.rouletteT <= 0 && !kart.finished) {
      for (const box of G.itemBoxes) {
        if (!box.active) continue;
        const dx = box.x - kart.x, dy = box.y - kart.y;
        if (dx * dx + dy * dy < 6.2) {
          box.active = false; box.respawn = 6;
          giveItem(kart);
          burst(box.x, box.y, 12, '#ffe066', 6, 0.5, 1.2);
          break;
        }
      }
    }
    for (const pad of G.boostPads) {
      const dx = pad.x - kart.x, dy = pad.y - kart.y;
      if (dx * dx + dy * dy < 9 && vf > 6 && kart.spinT <= 0) {
        if (kart.boostT < 0.85) {
          kart.boostT = 0.85; pad.flash = 0.4;
          if (kart.isPlayer) audio.boost();
        }
      }
    }
    for (let i = G.drops.length - 1; i >= 0; i--) {
      const d = G.drops[i];
      if (d.age < 0.6 && d.owner === kart.idx) continue;
      const dx = d.x - kart.x, dy = d.y - kart.y;
      if (dx * dx + dy * dy < 4.4 && kart.spinT <= 0 && !kart.finished) {
        G.drops.splice(i, 1);
        spinKart(kart, d.type);
      }
    }

    // Tyre smoke, boost flames, offroad dust, skid marks. Boost particles
    // are sparse and short-lived so the trail reads as flame, not beads.
    const rearX = kart.x - nfx * 1.7, rearY = kart.y - nfy * 1.7;
    if (kart.drift && vf > 12) {
      if (G.rng() < 0.75) puff(rearX, rearY, -kart.vx * 0.12, -kart.vy * 0.12, 'rgba(240,240,245,0.5)', 0.85, 0.6);
      G.skids.push({ x: rearX, y: rearY, a: kart.heading, life: 7 });
      if (G.skids.length > 700) G.skids.splice(0, G.skids.length - 700);
    }
    if (kart.boostT > 0 && vf > 8 && G.rng() < 0.55) {
      const hue = kart.driftCharge > 1.5 ? 'rgba(255,140,66,0.75)' : 'rgba(87,199,255,0.7)';
      puff(rearX, rearY, -nfx * 7, -nfy * 7, hue, 0.8, 0.3);
    }
    if (kart.offroad && Math.abs(vf) > 8 && G.rng() < 0.7) {
      puff(rearX, rearY, -kart.vx * 0.2, -kart.vy * 0.2, 'rgba(190,170,130,0.5)', 1.0, 0.7);
    }
  }

  function stepProjectiles(dt) {
    for (let i = G.projectiles.length - 1; i >= 0; i--) {
      const p = G.projectiles[i];
      p.life -= dt; p.spin += dt * 14;
      if (p.target && !p.target.finished) {
        const lead = 0.35;
        const tx = p.target.x + p.target.vx * lead, ty = p.target.y + p.target.vy * lead;
        const desired = Math.atan2(ty - p.y, tx - p.x);
        p.heading += clamp(angleWrap(desired - p.heading), -2.6 * dt, 2.6 * dt);
      }
      p.speed = Math.min(58, p.speed + 26 * dt);
      p.x += Math.cos(p.heading) * p.speed * dt;
      p.y += Math.sin(p.heading) * p.speed * dt;
      if (G.rng() < 0.8) puff(p.x, p.y, 0, 0, 'rgba(255,176,58,0.65)', 0.55, 0.4);
      let dead = p.life <= 0;
      for (const kart of G.karts) {
        if (kart.idx === p.owner || kart.finished) continue;
        const dx = kart.x - p.x, dy = kart.y - p.y;
        if (dx * dx + dy * dy < 5.3) {
          spinKart(kart, 'sprocket');
          burst(p.x, p.y, 16, '#ffb03a', 8, 0.6, 1.3);
          dead = true;
          break;
        }
      }
      if (dead) G.projectiles.splice(i, 1);
    }
    for (const d of G.drops) d.age += dt;
    for (const box of G.itemBoxes) {
      if (!box.active) { box.respawn -= dt; if (box.respawn <= 0) box.active = true; }
    }
    for (const pad of G.boostPads) pad.flash = Math.max(0, pad.flash - dt);
  }

  function stepCollisions() {
    for (let i = 0; i < G.karts.length; i++) {
      for (let j = i + 1; j < G.karts.length; j++) {
        const a = G.karts[i], b = G.karts[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 7.3 || d2 === 0) continue;
        const d = Math.sqrt(d2), push = (2.7 - d) / 2;
        const ux = dx / d, uy = dy / d;
        a.x -= ux * push; a.y -= uy * push;
        b.x += ux * push; b.y += uy * push;
        const rel = (b.vx - a.vx) * ux + (b.vy - a.vy) * uy;
        if (rel < 0) {
          const impulse = -rel * 0.55;
          a.vx -= ux * impulse; a.vy -= uy * impulse;
          b.vx += ux * impulse; b.vy += uy * impulse;
          if ((a.isPlayer || b.isPlayer) && a.bumpCd <= 0 && Math.abs(rel) > 3) {
            audio.hit(); G.cam.shake = Math.max(G.cam.shake, 0.28);
            a.bumpCd = b.bumpCd = 0.4;
          }
        }
      }
    }
  }

  function showMessage(main, sub) {
    G.message = main; G.messageSub = sub || ''; G.messageT = 2.4;
  }

  function step(dt) {
    G.time += dt;
    G.messageT = Math.max(0, G.messageT - dt);
    for (let i = G.particles.length - 1; i >= 0; i--) {
      const p = G.particles[i];
      p.life -= dt;
      if (p.life <= 0) { G.particles.splice(i, 1); continue; }
      const drag = Math.exp(-(p.drag || 1) * dt);
      p.vx *= drag; p.vy *= drag;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.grow) p.size += p.grow * dt;
    }
    for (let i = G.skids.length - 1; i >= 0; i--) {
      G.skids[i].life -= dt;
      if (G.skids[i].life <= 0) G.skids.splice(i, 1);
    }
    if (G.paused) return;

    if (G.mode === 'menu') {
      // Attract mode: the whole field races itself behind the menu.
      for (const kart of G.karts) stepKart(kart, aiControl(kart, dt), dt);
      stepProjectiles(dt); stepCollisions(); updatePositions();
      const leader = G.karts.reduce((a, b) => (b.progress > a.progress ? b : a));
      followCam(leader, dt, 10.5);
      if (leader.progress > G.track.total * 2.6) setupRace(G.trackIndex, true);
      return;
    }
    if (G.mode === 'countdown') {
      if (!G.staged) {
        G.countdownT -= dt;
        const stepNow = Math.ceil(G.countdownT);
        if (stepNow !== G.countdownStep && stepNow >= 0) {
          G.countdownStep = stepNow;
          audio.countBeep(stepNow === 0);
          if (stepNow === 0) {
            G.mode = 'race';
            showMessage('GO!', '');
            const ctrl = G.autopilot ? { throttle: 1 } : playerControl();
            if (ctrl.throttle) player().boostT = 0.8; // held-throttle launch
            for (const kart of G.karts) {
              if (!kart.isPlayer && G.rng() < 0.6) kart.boostT = 0.5 + G.rng() * 0.5;
            }
          }
        }
      }
      // Revving exhaust puffs while the lights count down.
      for (const kart of G.karts) {
        if (G.rng() < 0.35) {
          puff(kart.x - Math.cos(kart.heading) * 1.9, kart.y - Math.sin(kart.heading) * 1.9,
            -Math.cos(kart.heading) * 3, -Math.sin(kart.heading) * 3,
            'rgba(230,230,235,0.5)', 0.6, 0.5);
        }
      }
      followCam(player(), dt, G.staged === 'grid' ? 9.7 : 13.2);
      return;
    }
    if (G.mode === 'race' || G.mode === 'results') {
      if (G.mode === 'race') G.raceTime += dt;
      for (const kart of G.karts) {
        const ctrl = (kart.isPlayer && !G.autopilot && G.mode === 'race')
          ? playerControl() : aiControl(kart, dt);
        stepKart(kart, ctrl, dt);
      }
      stepProjectiles(dt); stepCollisions(); updatePositions();
      followCam(player(), dt, null);
      if (G.finishDelay > 0) {
        G.finishDelay -= dt;
        if (G.finishDelay <= 0) {
          G.mode = 'results';
          G.results = updatePositions().map(k => ({
            name: k.name, body: k.body, accent: k.accent, isPlayer: k.isPlayer,
            finishTime: k.finishTime, bestLap: k.bestLap,
            gap: k.finished ? null : (G.track.def.laps * G.track.total - k.progress),
          }));
        }
      }
    }
  }

  function followCam(kart, dt, fixedZoom) {
    const look = 6 + Math.abs(kart.vf) * 0.16;
    const tx = kart.x + Math.cos(kart.heading) * look;
    const ty = kart.y + Math.sin(kart.heading) * look;
    const posRate = 1 - Math.exp(-5.5 * dt);
    G.cam.x = lerp(G.cam.x, tx, posRate);
    G.cam.y = lerp(G.cam.y, ty, posRate);
    const angRate = 1 - Math.exp(-3.4 * dt);
    G.cam.angle += angleWrap(kart.heading - G.cam.angle) * angRate;
    const targetZoom = fixedZoom != null ? fixedZoom
      : clamp(15.2 - Math.abs(kart.vf) * 0.055 - (kart.boostT > 0 ? 1.1 : 0), 11.6, 15.2);
    G.cam.zoom = lerp(G.cam.zoom, targetZoom, 1 - Math.exp(-2.2 * dt));
    G.cam.shake = Math.max(0, G.cam.shake - dt * 1.6);
  }

  // ------------------------------------------------------------- drawing
  // World -> screen: translate to centre, scale, rotate so the camera
  // heading points up-screen, then translate by the camera position.
  function applyWorld() {
    const shakeX = G.cam.shake ? (Math.random() - 0.5) * G.cam.shake * 12 : 0;
    const shakeY = G.cam.shake ? (Math.random() - 0.5) * G.cam.shake * 12 : 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.translate(W / 2 + shakeX, H / 2 + shakeY);
    ctx.scale(G.cam.zoom, G.cam.zoom);
    ctx.rotate(-G.cam.angle - Math.PI / 2);
    ctx.translate(-G.cam.x, -G.cam.y);
  }
  function worldToScreen(x, y) {
    const dx = x - G.cam.x, dy = y - G.cam.y;
    const a = -G.cam.angle - Math.PI / 2;
    const rx = dx * Math.cos(a) - dy * Math.sin(a);
    const ry = dx * Math.sin(a) + dy * Math.cos(a);
    return { x: W / 2 + rx * G.cam.zoom, y: H / 2 + ry * G.cam.zoom };
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawGround() {
    const theme = G.track.def.theme;
    ctx.fillStyle = theme.ground;
    ctx.fillRect(0, 0, W, H);
    applyWorld();
    const view = Math.max(W, H) / G.cam.zoom + 40;
    ctx.fillStyle = G.groundPattern;
    ctx.fillRect(G.cam.x - view, G.cam.y - view, view * 2, view * 2);
    // Drifting cloud shadows (meadow/desert) / aurora sheen (frost).
    ctx.fillStyle = theme.decor === 'frost' ? 'rgba(120,200,180,0.07)' : 'rgba(40,60,30,0.10)';
    for (let i = 0; i < 5; i++) {
      const cx = G.cam.x + Math.sin(G.time * 0.05 + i * 2.4) * 130 + (i - 2) * 90;
      const cy = G.cam.y + Math.cos(G.time * 0.04 + i * 1.7) * 110;
      ctx.beginPath(); ctx.ellipse(cx, cy, 46, 26, i, 0, 7); ctx.fill();
    }
  }

  function stripPath(halfWidth, offset) {
    const samples = G.track.samples;
    ctx.beginPath();
    for (let i = 0; i <= samples.length; i++) {
      const s = samples[i % samples.length];
      const x = s.x + s.nx * (offset + halfWidth), y = s.y + s.ny * (offset + halfWidth);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    for (let i = samples.length; i >= 0; i--) {
      const s = samples[i % samples.length];
      ctx.lineTo(s.x + s.nx * (offset - halfWidth), s.y + s.ny * (offset - halfWidth));
    }
    ctx.closePath();
  }

  function drawRoad() {
    const def = G.track.def, theme = def.theme, half = def.width / 2;
    const samples = G.track.samples;
    // Gravel shoulder, then asphalt.
    stripPath(half + 1.7, 0);
    ctx.fillStyle = theme.decor === 'frost' ? '#b9cbdd' : (theme.decor === 'desert' ? '#caa25e' : '#a8a29a');
    ctx.fill();
    stripPath(half, 0);
    ctx.fillStyle = theme.road;
    ctx.fill();
    // Asphalt shading + polished racing-line bands where tyres run.
    stripPath(half * 0.62, 0);
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    ctx.fill();
    for (const off of [-4.4, 4.4]) {
      stripPath(1.7, off);
      ctx.fillStyle = 'rgba(0,0,0,0.10)';
      ctx.fill();
    }

    // Edge kerbs, alternating per segment, plus centre dashes.
    for (let i = 0; i < samples.length; i++) {
      const a = samples[i], b = samples[(i + 1) % samples.length];
      const dx = a.x - G.cam.x, dy = a.y - G.cam.y;
      if (dx * dx + dy * dy > 150 * 150) continue;
      ctx.fillStyle = Math.floor(a.s / 6) % 2 === 0 ? theme.edgeB : theme.edgeA;
      for (const side of [-1, 1]) {
        const o1 = side * half, o2 = side * (half - 1.15);
        ctx.beginPath();
        ctx.moveTo(a.x + a.nx * o1, a.y + a.ny * o1);
        ctx.lineTo(b.x + b.nx * o1, b.y + b.ny * o1);
        ctx.lineTo(b.x + b.nx * o2, b.y + b.ny * o2);
        ctx.lineTo(a.x + a.nx * o2, a.y + a.ny * o2);
        ctx.closePath(); ctx.fill();
      }
      if (Math.floor(a.s / 7) % 2 === 0) {
        ctx.fillStyle = theme.line;
        ctx.globalAlpha = 0.75;
        ctx.beginPath();
        ctx.moveTo(a.x + a.nx * 0.32, a.y + a.ny * 0.32);
        ctx.lineTo(b.x + b.nx * 0.32, b.y + b.ny * 0.32);
        ctx.lineTo(b.x - b.nx * 0.32, b.y - b.ny * 0.32);
        ctx.lineTo(a.x - a.nx * 0.32, a.y - a.ny * 0.32);
        ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    // Painted grid slots behind the line.
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 0.32;
    for (let row = 0; row < 4; row++) {
      for (const colLat of [-def.width * 0.2, def.width * 0.2]) {
        const p = G.track.at(-9 - row * 7.5);
        ctx.save();
        ctx.translate(p.x + p.nx * colLat, p.y + p.ny * colLat);
        ctx.rotate(Math.atan2(p.ty, p.tx));
        ctx.strokeRect(-3.1, -2.3, 6.2, 4.6);
        ctx.restore();
      }
    }

    // Start/finish checker band.
    const s0 = G.track.at(-1.6), s1 = G.track.at(1.6), sMid = G.track.at(0);
    const cols = 10, rows = 2;
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const lat0 = -half + (c / cols) * def.width;
        const lat1 = -half + ((c + 1) / cols) * def.width;
        const pa = r === 0 ? s0 : sMid;
        const pb = r === 0 ? sMid : s1;
        ctx.fillStyle = (c + r) % 2 === 0 ? '#15181d' : '#f4f4f4';
        ctx.beginPath();
        ctx.moveTo(pa.x + pa.nx * lat0, pa.y + pa.ny * lat0);
        ctx.lineTo(pb.x + pb.nx * lat0, pb.y + pb.ny * lat0);
        ctx.lineTo(pb.x + pb.nx * lat1, pb.y + pb.ny * lat1);
        ctx.lineTo(pa.x + pa.nx * lat1, pa.y + pa.ny * lat1);
        ctx.closePath(); ctx.fill();
      }
    }

    // Boost pads: glowing chevrons.
    for (const pad of G.boostPads) {
      ctx.save();
      ctx.translate(pad.x, pad.y); ctx.rotate(pad.angle);
      const glow = 0.65 + Math.sin(G.time * 6) * 0.2 + pad.flash;
      ctx.fillStyle = 'rgba(30,60,90,0.85)';
      roundRect(-2.6, -2.6, 5.2, 5.2, 0.8); ctx.fill();
      ctx.strokeStyle = 'rgba(87,199,255,' + clamp(glow, 0, 1) + ')';
      ctx.lineWidth = 0.55; ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const x = -1.5 + i * 1.5;
        ctx.beginPath();
        ctx.moveTo(x, -1.7); ctx.lineTo(x + 1.1, 0); ctx.lineTo(x, 1.7);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Skid marks under everything else on the road.
    ctx.strokeStyle = 'rgba(20,20,25,0.4)';
    ctx.lineWidth = 0.42; ctx.lineCap = 'round';
    ctx.beginPath();
    for (const sk of G.skids) {
      ctx.moveTo(sk.x, sk.y);
      ctx.lineTo(sk.x + Math.cos(sk.a) * 0.9, sk.y + Math.sin(sk.a) * 0.9);
    }
    ctx.stroke();
  }

  function drawItemBox(box) {
    const bob = Math.sin(G.time * 3.4 + box.phase) * 0.35;
    const spin = G.time * 2.2 + box.phase;
    ctx.save();
    ctx.translate(box.x, box.y + bob * 0.2);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(0.4, 0.7, 1.7, 1.1, 0, 0, 7); ctx.fill();
    const grad = ctx.createRadialGradient(0, 0, 0.2, 0, 0, 3.4);
    grad.addColorStop(0, 'rgba(255,224,102,0.6)');
    grad.addColorStop(1, 'rgba(255,224,102,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(0, 0, 3.4, 0, 7); ctx.fill();
    ctx.rotate(spin);
    const sq = 1.65 * (0.82 + Math.abs(Math.cos(spin)) * 0.28);
    const body = ctx.createLinearGradient(-sq, -sq, sq, sq);
    body.addColorStop(0, '#ffe98a'); body.addColorStop(0.5, '#ffb03a'); body.addColorStop(1, '#f2762e');
    ctx.fillStyle = body;
    roundRect(-sq, -sq, sq * 2, sq * 2, 0.5); ctx.fill();
    ctx.strokeStyle = 'rgba(122,59,18,0.85)'; ctx.lineWidth = 0.22; ctx.stroke();
    ctx.fillStyle = '#fff7dd';
    ctx.font = 'bold 2.4px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 0.12);
    ctx.restore();
  }

  function drawDecorItem(d) {
    const theme = G.track.def.theme;
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.scale(d.scale, d.scale);
    // Soft shadow cast to the lower-right in world space.
    ctx.fillStyle = 'rgba(30,40,30,0.22)';
    ctx.beginPath(); ctx.ellipse(1.1, 1.3, 3.0, 1.9, 0.4, 0, 7); ctx.fill();
    if (d.type === 'tree') {
      // Trunk peeking out, then three offset canopy blobs with a lit rim —
      // reads as a tree from above instead of a billiard ball.
      ctx.fillStyle = '#6b4a2f';
      ctx.beginPath(); ctx.arc(0.5, 0.7, 0.62, 0, 7); ctx.fill();
      const blobs = [
        [0, 0, 3.15, '#2e7d46'], [-1.35, -0.9, 2.15, '#359152'],
        [1.3, -0.75, 2.0, '#3c9957'], [-0.35, -1.55, 1.8, '#55b56c'],
      ];
      for (const [bx, by, r, col] of blobs) {
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(bx + (d.seed - 0.5), by, r, 0, 7); ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,255,220,0.35)';
      ctx.beginPath(); ctx.arc(-1.15, -1.85, 0.95, 0, 7); ctx.fill();
      ctx.fillStyle = '#e23b3b';
      for (let i = 0; i < 4; i++) {
        const a = i * 1.9 + d.seed * 12;
        ctx.beginPath(); ctx.arc(Math.cos(a) * 2.0, Math.sin(a) * 1.7 - 0.5, 0.3, 0, 7); ctx.fill();
      }
    } else if (d.type === 'pine') {
      // Layered conifer rings, darkest outside, snow dusting on top.
      ctx.fillStyle = '#5d4230';
      ctx.beginPath(); ctx.arc(0.4, 0.6, 0.55, 0, 7); ctx.fill();
      const rings = [[3.2, '#27584a'], [2.45, '#2f6a58'], [1.7, '#387c66'], [0.95, '#448d74']];
      rings.forEach(([r, col], i) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        for (let k = 0; k <= 24; k++) {
          const a = k / 24 * Math.PI * 2;
          const rr = r * (1 + Math.sin(a * 9 + d.seed * 20) * 0.07);
          const px = Math.cos(a) * rr, py = Math.sin(a) * rr - i * 0.22;
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.fill();
      });
      ctx.fillStyle = 'rgba(245,250,255,0.85)';
      ctx.beginPath(); ctx.arc(-0.25, -0.95, 0.55, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(245,250,255,0.55)';
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4 + d.seed * 15;
        ctx.beginPath(); ctx.arc(Math.cos(a) * 2.0, Math.sin(a) * 2.0 - 0.4, 0.17, 0, 7); ctx.fill();
      }
    } else if (d.type === 'bush' || d.type === 'shrub') {
      ctx.fillStyle = theme.decor === 'desert' ? '#8a9a4e' : '#3c9957';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(Math.cos(i * 1.7 + d.seed * 6) * 1.1, Math.sin(i * 1.7) * 0.9, 1.25, 0, 7);
        ctx.fill();
      }
      if (theme.decor !== 'desert') {
        ctx.fillStyle = '#ef6aa5';
        for (let i = 0; i < 5; i++) {
          ctx.beginPath(); ctx.arc(Math.cos(i * 2.4 + d.seed * 9) * 1.5, Math.sin(i * 2.4) * 1.2, 0.3, 0, 7); ctx.fill();
        }
      }
    } else if (d.type === 'flowers') {
      const cols = ['#ef6aa5', '#ffd23f', '#ffffff', '#b388ff'];
      for (let i = 0; i < 16; i++) {
        const a = i * 2.399 + d.seed * 20, r = 0.5 + (i % 5) * 0.65;
        ctx.fillStyle = cols[i % 4];
        ctx.beginPath(); ctx.arc(Math.cos(a) * r, Math.sin(a) * r * 0.8, 0.34, 0, 7); ctx.fill();
      }
    } else if (d.type === 'cactus') {
      ctx.strokeStyle = '#3e7d4e'; ctx.lineCap = 'round';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(0, 1.6); ctx.lineTo(0, -2.2); ctx.stroke();
      ctx.lineWidth = 1.0;
      ctx.beginPath(); ctx.moveTo(0, -0.6); ctx.lineTo(-1.6, -0.6); ctx.lineTo(-1.6, -1.8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -1.2); ctx.lineTo(1.6, -1.2); ctx.lineTo(1.6, -2.4); ctx.stroke();
      ctx.fillStyle = '#ef6aa5';
      ctx.beginPath(); ctx.arc(0, -2.5, 0.42, 0, 7); ctx.fill();
    } else if (d.type === 'mesa') {
      ctx.fillStyle = '#c47b4a';
      roundRect(-4.6, -3.0, 9.2, 6.0, 1.6); ctx.fill();
      ctx.fillStyle = '#d98f57';
      roundRect(-3.6, -2.3, 7.2, 4.6, 1.3); ctx.fill();
      ctx.fillStyle = '#e8a96b';
      roundRect(-2.4, -1.6, 4.8, 3.2, 1.0); ctx.fill();
    } else if (d.type === 'lamp') {
      const glow = ctx.createRadialGradient(0, 0, 0.2, 0, 0, 5.2);
      glow.addColorStop(0, 'rgba(255,214,120,0.75)');
      glow.addColorStop(1, 'rgba(255,214,120,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(0, 0, 5.2, 0, 7); ctx.fill();
      ctx.fillStyle = '#39445a';
      ctx.beginPath(); ctx.arc(0, 0, 0.5, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffe6a3';
      ctx.beginPath(); ctx.arc(0, 0, 0.85, 0, 7); ctx.fill();
    } else if (d.type === 'snowman') {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(0, 0.9, 1.7, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(0, -1.1, 1.15, 0, 7); ctx.fill();
      ctx.fillStyle = '#f2762e';
      ctx.beginPath(); ctx.moveTo(0, -1.1); ctx.lineTo(1.7, -0.85); ctx.lineTo(0, -0.6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#22262e';
      ctx.beginPath(); ctx.arc(-0.4, -1.45, 0.16, 0, 7); ctx.arc(0.35, -1.45, 0.16, 0, 7); ctx.fill();
      ctx.strokeStyle = '#d64541'; ctx.lineWidth = 0.55;
      ctx.beginPath(); ctx.arc(0, -0.35, 0.95, 0.3, 2.8); ctx.stroke();
    } else if (d.type === 'tires') {
      const cols = ['#d64541', '#e8e4da', '#3f7fbf', '#d64541'];
      [[-0.85, -0.8], [0.85, -0.8], [-0.85, 0.85], [0.85, 0.85]].forEach(([tx, ty], i) => {
        ctx.fillStyle = cols[(i + Math.floor(d.seed * 4)) % 4];
        ctx.beginPath(); ctx.arc(tx, ty, 0.92, 0, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(20,24,32,0.45)'; ctx.lineWidth = 0.16; ctx.stroke();
        ctx.fillStyle = '#2b2f38';
        ctx.beginPath(); ctx.arc(tx, ty, 0.4, 0, 7); ctx.fill();
      });
    } else { // rock
      ctx.fillStyle = theme.decor === 'frost' ? '#9db4c8' : '#8d8578';
      ctx.beginPath();
      ctx.moveTo(-2.0, 1.2); ctx.lineTo(-1.2, -1.4); ctx.lineTo(0.6, -2.0);
      ctx.lineTo(2.1, -0.4); ctx.lineTo(1.6, 1.4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.moveTo(-1.2, -1.4); ctx.lineTo(0.6, -2.0); ctx.lineTo(0.2, -0.2); ctx.lineTo(-0.8, 0.2);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  function drawGantryAndStands() {
    const def = G.track.def, half = def.width / 2, theme = def.theme;
    const p = G.track.at(0);
    // Grandstand beside the start straight.
    const standS = G.track.at(-16);
    const sx = standS.x + standS.nx * (half + 13), sy = standS.y + standS.ny * (half + 13);
    ctx.save();
    ctx.translate(sx, sy); ctx.rotate(Math.atan2(standS.ty, standS.tx));
    ctx.fillStyle = 'rgba(30,40,30,0.25)';
    roundRect(-13, -6.4, 27, 13.5, 1.5); ctx.fill();
    ctx.fillStyle = '#e8e4da';
    roundRect(-14, -7.5, 27, 13.5, 1.5); ctx.fill();
    const crowd = ['#e23b3b', '#ffd23f', '#3f7fbf', '#7ac74f', '#ef6aa5', '#f2a81d', '#ffffff'];
    const rng = window.WW.mulberry32(42);
    for (let row = 0; row < 4; row++) {
      ctx.fillStyle = row % 2 ? '#cfd6de' : '#dde3ea';
      ctx.fillRect(-13, -6.5 + row * 3.1, 25, 2.7);
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = crowd[Math.floor(rng() * crowd.length)];
        ctx.beginPath();
        ctx.arc(-12 + i * 0.98 + rng() * 0.4, -5.2 + row * 3.1 + rng() * 0.7, 0.42, 0, 7);
        ctx.fill();
      }
    }
    ctx.fillStyle = theme.accent;
    roundRect(-14, -9.6, 27, 2.2, 0.8); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 1.7px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('WOBBLEWHEEL GRAND PRIX', -0.5, -8.45);
    ctx.restore();

    // Start gantry: two posts and a banner over the line.
    ctx.save();
    ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(p.ty, p.tx));
    ctx.fillStyle = 'rgba(30,40,30,0.3)';
    ctx.fillRect(-1.2, -half - 3.4, 3.4, def.width + 7.6);
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#39445a';
      ctx.beginPath(); ctx.arc(0, side * (half + 2.2), 1.5, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath(); ctx.arc(0, side * (half + 2.2), 0.8, 0, 7); ctx.fill();
    }
    ctx.translate(3.4, 0); // banner past the line: checkers stay visible
    const banner = ctx.createLinearGradient(0, -half, 0, half);
    banner.addColorStop(0, '#e23b3b'); banner.addColorStop(0.5, '#f2762e'); banner.addColorStop(1, '#e23b3b');
    ctx.fillStyle = banner;
    roundRect(-2.1, -half - 2.2, 4.2, def.width + 4.4, 0.9); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 0.3; ctx.stroke();
    ctx.save();
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 2.6px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('★ WOBBLEWHEEL GP ★', 0, 0.1);
    ctx.restore();
    // Bunting flags trailing from the gantry.
    const flagCols = ['#e23b3b', '#ffd23f', '#3f7fbf', '#7ac74f', '#ef6aa5'];
    for (let i = 0; i < 14; i++) {
      const y = -half + (i / 13) * def.width;
      const sway = Math.sin(G.time * 4 + i) * 0.35;
      ctx.fillStyle = flagCols[i % flagCols.length];
      ctx.beginPath();
      ctx.moveTo(2.1, y); ctx.lineTo(4.3 + sway, y + 0.9); ctx.lineTo(2.1, y + 1.8);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  function drawKart(kart) {
    ctx.save();
    ctx.translate(kart.x, kart.y);
    // Shadow first (unrotated offset reads as sun from the upper left).
    ctx.fillStyle = 'rgba(25,35,25,0.32)';
    ctx.beginPath(); ctx.ellipse(0.55, 0.8, 2.5, 1.65, kart.heading, 0, 7); ctx.fill();
    ctx.rotate(kart.heading);
    ctx.scale(1.08, 1.08);
    const squash = 1 + Math.sin(G.time * 22 + kart.idx * 2) * 0.012 * clamp(Math.abs(kart.vf) / 30, 0, 1);
    ctx.scale(squash, 1 / squash);

    // Wheels (front pair steers).
    const wheel = (x, y, steer) => {
      ctx.save(); ctx.translate(x, y); ctx.rotate(steer);
      ctx.fillStyle = '#1c1f26';
      roundRect(-0.85, -0.42, 1.7, 0.84, 0.36); ctx.fill();
      ctx.fillStyle = '#c8ccd4';
      ctx.beginPath(); ctx.arc(0, 0, 0.34, 0, 7); ctx.fill();
      ctx.strokeStyle = '#5b6672'; ctx.lineWidth = 0.14;
      const a = kart.wheelSpin;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 0.3, Math.sin(a) * 0.3);
      ctx.lineTo(-Math.cos(a) * 0.3, -Math.sin(a) * 0.3);
      ctx.moveTo(Math.cos(a + 1.57) * 0.3, Math.sin(a + 1.57) * 0.3);
      ctx.lineTo(-Math.cos(a + 1.57) * 0.3, -Math.sin(a + 1.57) * 0.3);
      ctx.stroke();
      ctx.restore();
    };
    wheel(1.55, -1.28, kart.steerVis * 0.45);
    wheel(1.55, 1.28, kart.steerVis * 0.45);
    wheel(-1.55, -1.34, 0);
    wheel(-1.55, 1.34, 0);

    // Body: nose, side pods, floor pan.
    const bodyGrad = ctx.createLinearGradient(-2.2, 0, 2.4, 0);
    bodyGrad.addColorStop(0, shade(kart.body, -28));
    bodyGrad.addColorStop(0.55, kart.body);
    bodyGrad.addColorStop(1, shade(kart.body, 34));
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(2.45, 0);
    ctx.quadraticCurveTo(2.3, -1.05, 1.2, -1.22);
    ctx.lineTo(-0.4, -1.3);
    ctx.quadraticCurveTo(-2.0, -1.35, -2.15, -0.7);
    ctx.lineTo(-2.15, 0.7);
    ctx.quadraticCurveTo(-2.0, 1.35, -0.4, 1.3);
    ctx.lineTo(1.2, 1.22);
    ctx.quadraticCurveTo(2.3, 1.05, 2.45, 0);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(20,20,30,0.35)'; ctx.lineWidth = 0.14; ctx.stroke();
    // Racing stripe + nose roundel.
    ctx.fillStyle = kart.accent;
    ctx.beginPath();
    ctx.moveTo(2.42, -0.34); ctx.lineTo(0.9, -0.34); ctx.lineTo(0.9, 0.34); ctx.lineTo(2.42, 0.34);
    ctx.quadraticCurveTo(2.55, 0, 2.42, -0.34);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(1.55, 0, 0.52, 0, 7); ctx.fill();
    ctx.fillStyle = '#22262e';
    ctx.font = 'bold 0.78px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(kart.idx + 1), 1.55, 0.04);
    // Side pods.
    ctx.fillStyle = shade(kart.body, -18);
    roundRect(-0.9, -1.52, 1.9, 0.55, 0.26); ctx.fill();
    roundRect(-0.9, 0.97, 1.9, 0.55, 0.26); ctx.fill();
    // Seat + driver.
    ctx.fillStyle = '#2b2f38';
    roundRect(-1.75, -0.85, 1.7, 1.7, 0.5); ctx.fill();
    ctx.fillStyle = kart.accent;
    ctx.beginPath(); ctx.ellipse(-0.55, 0, 0.95, 0.78, 0, 0, 7); ctx.fill(); // torso suit
    ctx.strokeStyle = kart.accent; ctx.lineWidth = 0.42; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-0.35, -0.62); ctx.lineTo(0.55, -0.5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-0.35, 0.62); ctx.lineTo(0.55, 0.5); ctx.stroke();
    // Steering wheel.
    ctx.strokeStyle = '#1c1f26'; ctx.lineWidth = 0.22;
    ctx.beginPath(); ctx.arc(0.72, 0, 0.52, 0, 7); ctx.stroke();
    // Helmet with visor + stripe.
    const helmGrad = ctx.createRadialGradient(-0.85, -0.35, 0.15, -0.55, 0, 1.0);
    helmGrad.addColorStop(0, '#ffffff');
    helmGrad.addColorStop(0.35, kart.helmet);
    helmGrad.addColorStop(1, shade(kart.helmet, -40));
    ctx.fillStyle = helmGrad;
    ctx.beginPath(); ctx.arc(-0.55, 0, 0.82, 0, 7); ctx.fill();
    ctx.fillStyle = kart.body;
    ctx.beginPath(); ctx.arc(-0.55, 0, 0.82, -0.5, 0.5); ctx.lineTo(-0.55, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#1c2b3a';
    ctx.beginPath(); ctx.ellipse(0.02, 0, 0.34, 0.58, 0, 0, 7); ctx.fill(); // visor
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath(); ctx.ellipse(0.1, -0.22, 0.12, 0.2, 0.4, 0, 7); ctx.fill();
    // Spoiler + exhausts.
    ctx.fillStyle = shade(kart.body, -34);
    roundRect(-2.45, -1.45, 0.55, 2.9, 0.24); ctx.fill();
    ctx.fillStyle = kart.accent;
    roundRect(-2.45, -1.45, 0.55, 0.5, 0.2); ctx.fill();
    roundRect(-2.45, 0.95, 0.55, 0.5, 0.2); ctx.fill();
    ctx.fillStyle = '#9aa3ae';
    ctx.beginPath(); ctx.arc(-2.2, -0.55, 0.24, 0, 7); ctx.arc(-2.2, 0.55, 0.24, 0, 7); ctx.fill();
    ctx.fillStyle = '#3a4048';
    ctx.beginPath(); ctx.arc(-2.2, -0.55, 0.13, 0, 7); ctx.arc(-2.2, 0.55, 0.13, 0, 7); ctx.fill();
    // Boost flame cones.
    if (kart.boostT > 0 && kart.vf > 6) {
      const flick = 1.6 + Math.sin(G.time * 40 + kart.idx) * 0.7;
      for (const ey of [-0.55, 0.55]) {
        const fg = ctx.createLinearGradient(-2.3, ey, -2.3 - flick * 1.7, ey);
        fg.addColorStop(0, 'rgba(255,240,180,0.95)');
        fg.addColorStop(0.4, 'rgba(87,199,255,0.85)');
        fg.addColorStop(1, 'rgba(87,199,255,0)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(-2.3, ey - 0.3);
        ctx.lineTo(-2.3 - flick * 1.7, ey);
        ctx.lineTo(-2.3, ey + 0.3);
        ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();

    // Bubble shield + spin stars, in world space above the kart.
    if (kart.shield) {
      const pulse = 3.25 + Math.sin(G.time * 5) * 0.18;
      const sg = ctx.createRadialGradient(kart.x - 1, kart.y - 1, 0.4, kart.x, kart.y, pulse);
      sg.addColorStop(0, 'rgba(190,240,255,0.10)');
      sg.addColorStop(0.8, 'rgba(120,210,255,0.20)');
      sg.addColorStop(1, 'rgba(120,210,255,0.5)');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(kart.x, kart.y, pulse, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(200,245,255,0.8)'; ctx.lineWidth = 0.16;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath(); ctx.ellipse(kart.x - 1.4, kart.y - 1.7, 0.8, 0.42, -0.6, 0, 7); ctx.fill();
    }
    if (kart.spinT > 0) {
      ctx.fillStyle = '#ffe066';
      for (let i = 0; i < 3; i++) {
        const a = G.time * 7 + i * 2.09;
        star(kart.x + Math.cos(a) * 2.1, kart.y + Math.sin(a) * 1.3 - 1.2, 0.55);
      }
    }
  }

  function star(x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? r : r * 0.45;
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  }

  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const r = clamp((n >> 16) + amt, 0, 255);
    const g = clamp(((n >> 8) & 255) + amt, 0, 255);
    const b = clamp((n & 255) + amt, 0, 255);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function drawDropsAndProjectiles() {
    for (const d of G.drops) {
      ctx.save();
      ctx.translate(d.x, d.y); ctx.rotate(d.rot);
      ctx.fillStyle = 'rgba(25,35,25,0.28)';
      ctx.beginPath(); ctx.ellipse(0.3, 0.45, 1.5, 0.95, 0, 0, 7); ctx.fill();
      if (d.type === 'peel') {
        ctx.strokeStyle = '#f7c948'; ctx.lineWidth = 0.62; ctx.lineCap = 'round';
        for (let i = 0; i < 4; i++) {
          const a = i * Math.PI / 2 + 0.4;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(Math.cos(a) * 1.1, Math.sin(a) * 1.1,
            Math.cos(a + 0.7) * 1.65, Math.sin(a + 0.7) * 1.65);
          ctx.stroke();
        }
        ctx.fillStyle = '#8a6d1f';
        ctx.beginPath(); ctx.arc(0, 0, 0.42, 0, 7); ctx.fill();
      } else {
        const og = ctx.createRadialGradient(-0.5, -0.5, 0.2, 0, 0, 2.0);
        og.addColorStop(0, 'rgba(90,80,140,0.95)');
        og.addColorStop(0.6, 'rgba(35,30,60,0.95)');
        og.addColorStop(1, 'rgba(20,18,40,0.9)');
        ctx.fillStyle = og;
        ctx.beginPath();
        for (let i = 0; i <= 10; i++) {
          const a = i / 10 * Math.PI * 2;
          const r = 1.75 + Math.sin(a * 3 + d.rot) * 0.4;
          const px = Math.cos(a) * r, py = Math.sin(a) * r * 0.82;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(180,200,255,0.5)';
        ctx.beginPath(); ctx.ellipse(-0.6, -0.55, 0.65, 0.3, -0.5, 0, 7); ctx.fill();
      }
      ctx.restore();
    }
    for (const p of G.projectiles) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.fillStyle = 'rgba(25,35,25,0.3)';
      ctx.beginPath(); ctx.ellipse(0.4, 0.6, 1.3, 0.85, 0, 0, 7); ctx.fill();
      ctx.rotate(p.spin);
      // A chunky brass sprocket with a determined red eye.
      ctx.fillStyle = '#c98a2d';
      for (let i = 0; i < 8; i++) {
        ctx.save(); ctx.rotate(i * Math.PI / 4);
        roundRect(0.85, -0.34, 0.62, 0.68, 0.16); ctx.fill();
        ctx.restore();
      }
      const sg = ctx.createRadialGradient(-0.4, -0.4, 0.2, 0, 0, 1.25);
      sg.addColorStop(0, '#ffd98a'); sg.addColorStop(1, '#b06f1d');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(0, 0, 1.18, 0, 7); ctx.fill();
      ctx.fillStyle = '#7a4a12';
      ctx.beginPath(); ctx.arc(0, 0, 0.55, 0, 7); ctx.fill();
      ctx.fillStyle = '#e23b3b';
      ctx.beginPath(); ctx.arc(0, 0, 0.3, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(-0.1, -0.1, 0.11, 0, 7); ctx.fill();
      ctx.restore();
    }
  }

  function drawWorld() {
    drawGround();
    applyWorld();
    drawRoad();
    drawGantryAndStands();
    const viewR = Math.max(W, H) / G.cam.zoom * 0.75 + 30;
    for (const d of G.decor) {
      const dx = d.x - G.cam.x, dy = d.y - G.cam.y;
      if (dx * dx + dy * dy < viewR * viewR) drawDecorItem(d);
    }
    for (const box of G.itemBoxes) if (box.active) drawItemBox(box);
    drawDropsAndProjectiles();
    for (const kart of G.karts) drawKart(kart);
    // Particles.
    for (const p of G.particles) {
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1) * 0.9;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawNameTags();
  }

  // Floating name tags so the field reads at a glance (and in screenshots).
  function drawNameTags() {
    if (G.mode === 'menu') return;
    for (const kart of G.karts) {
      const s = worldToScreen(kart.x, kart.y);
      if (s.x < -60 || s.x > W + 60 || s.y < -40 || s.y > H + 40) continue;
      const label = kart.isPlayer ? 'YOU' : kart.name;
      ctx.font = 'bold 13px "Trebuchet MS", sans-serif';
      const w = ctx.measureText(label).width + 22;
      const x = s.x - w / 2, y = s.y - 52;
      ctx.fillStyle = kart.isPlayer ? 'rgba(255,176,58,0.92)' : 'rgba(16,22,36,0.72)';
      roundRect(x, y, w, 20, 10); ctx.fill();
      ctx.fillStyle = kart.body;
      ctx.beginPath(); ctx.arc(x + 11, y + 10, 5.5, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = kart.isPlayer ? '#4a2c05' : '#ffffff';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(label, x + 20, y + 10.5);
      if (kart.isPlayer) {
        const bob = Math.sin(G.time * 5) * 3;
        ctx.fillStyle = '#ffb03a';
        ctx.beginPath();
        ctx.moveTo(s.x - 8, y - 12 + bob);
        ctx.lineTo(s.x + 8, y - 12 + bob);
        ctx.lineTo(s.x, y - 2 + bob);
        ctx.closePath(); ctx.fill();
      }
    }
  }

  // ------------------------------------------------------------- HUD
  function panel(x, y, w, h, alpha) {
    ctx.fillStyle = 'rgba(18,24,38,' + (alpha == null ? 0.72 : alpha) + ')';
    roundRect(x, y, w, h, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  function text(str, x, y, size, color, align, weight) {
    ctx.font = (weight || 'bold') + ' ' + size + 'px "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(10,14,24,0.55)';
    ctx.fillText(str, x + 2, y + 2);
    ctx.fillStyle = color || '#ffffff';
    ctx.fillText(str, x, y);
  }

  function drawItemIcon(icon, cx, cy, size) {
    ctx.save();
    ctx.translate(cx, cy);
    const s = size / 2;
    if (icon === 'comet' || icon === 'triple') {
      const n = icon === 'triple' ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const ox = (i - (n - 1) / 2) * s * 0.72, oy = (i % 2) * s * 0.3 - s * 0.15;
        const fg = ctx.createLinearGradient(ox - s, oy + s * 0.7, ox + s * 0.5, oy - s * 0.5);
        fg.addColorStop(0, 'rgba(87,199,255,0)');
        fg.addColorStop(0.55, '#57c7ff');
        fg.addColorStop(1, '#fff3c4');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(ox + s * 0.62, oy - s * 0.62);
        ctx.lineTo(ox - s * 0.85, oy + s * 0.25);
        ctx.lineTo(ox - s * 0.25, oy + s * 0.85);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ffd23f';
        ctx.beginPath(); ctx.arc(ox + s * 0.45, oy - s * 0.45, s * 0.34, 0, 7); ctx.fill();
      }
    } else if (icon === 'peel') {
      ctx.strokeStyle = '#f7c948'; ctx.lineWidth = s * 0.34; ctx.lineCap = 'round';
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(Math.cos(a) * s * 0.6, Math.sin(a) * s * 0.6,
          Math.cos(a + 0.75) * s * 0.95, Math.sin(a + 0.75) * s * 0.95);
        ctx.stroke();
      }
      ctx.fillStyle = '#8a6d1f';
      ctx.beginPath(); ctx.arc(0, 0, s * 0.26, 0, 7); ctx.fill();
    } else if (icon === 'oil') {
      ctx.fillStyle = '#2a2440';
      ctx.beginPath(); ctx.ellipse(0, s * 0.25, s * 0.95, s * 0.62, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#4a3f78';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.95);
      ctx.quadraticCurveTo(s * 0.55, -s * 0.1, s * 0.42, s * 0.3);
      ctx.quadraticCurveTo(0, s * 0.55, -s * 0.42, s * 0.3);
      ctx.quadraticCurveTo(-s * 0.55, -s * 0.1, 0, -s * 0.95);
      ctx.fill();
      ctx.fillStyle = 'rgba(200,220,255,0.7)';
      ctx.beginPath(); ctx.ellipse(-s * 0.18, -s * 0.15, s * 0.13, s * 0.3, 0.3, 0, 7); ctx.fill();
    } else if (icon === 'sprocket') {
      ctx.fillStyle = '#c98a2d';
      for (let i = 0; i < 8; i++) {
        ctx.save(); ctx.rotate(i * Math.PI / 4);
        roundRect(s * 0.55, -s * 0.2, s * 0.42, s * 0.4, s * 0.1); ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#e8a83e';
      ctx.beginPath(); ctx.arc(0, 0, s * 0.68, 0, 7); ctx.fill();
      ctx.fillStyle = '#e23b3b';
      ctx.beginPath(); ctx.arc(0, 0, s * 0.3, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(-s * 0.1, -s * 0.1, s * 0.11, 0, 7); ctx.fill();
    } else if (icon === 'shield') {
      const sg = ctx.createRadialGradient(-s * 0.3, -s * 0.35, s * 0.1, 0, 0, s);
      sg.addColorStop(0, 'rgba(220,250,255,0.95)');
      sg.addColorStop(0.7, 'rgba(120,210,255,0.55)');
      sg.addColorStop(1, 'rgba(80,170,240,0.85)');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(0, 0, s * 0.92, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.ellipse(-s * 0.38, -s * 0.45, s * 0.3, s * 0.16, -0.6, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  function drawMinimap(x, y, w, h) {
    panel(x, y, w, h, 0.88);
    const b = G.track.bounds;
    const scale = Math.min((w - 22) / (b.maxX - b.minX), (h - 22) / (b.maxY - b.minY));
    const ox = x + w / 2 - (b.minX + b.maxX) / 2 * scale;
    const oy = y + h / 2 - (b.minY + b.maxY) / 2 * scale;
    ctx.beginPath();
    G.track.samples.forEach((s, i) => {
      const px = ox + s.x * scale, py = oy + s.y * scale;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.strokeStyle = 'rgba(70,80,100,0.95)'; ctx.lineWidth = 3; ctx.stroke();
    const s0 = G.track.samples[0];
    ctx.fillStyle = '#ffd23f';
    ctx.fillRect(ox + s0.x * scale - 3, oy + s0.y * scale - 3, 6, 6);
    for (const kart of G.karts) {
      ctx.fillStyle = kart.body;
      ctx.strokeStyle = kart.isPlayer ? '#ffffff' : 'rgba(0,0,0,0.4)';
      ctx.lineWidth = kart.isPlayer ? 2.4 : 1.2;
      ctx.beginPath();
      ctx.arc(ox + kart.x * scale, oy + kart.y * scale, kart.isPlayer ? 6 : 4.4, 0, 7);
      ctx.fill(); ctx.stroke();
    }
  }

  function ordinal(n) { return n + (['th', 'st', 'nd', 'rd'][n] || 'th'); }

  function drawHUD() {
    const p = player(), def = G.track.def;
    const sorted = updatePositions();

    // Standings tower, top-left.
    panel(16, 16, 196, 34 + sorted.length * 30, 0.82);
    text(def.name.toUpperCase(), 30, 36, 14, '#ffd23f');
    sorted.forEach((kart, i) => {
      const y = 66 + i * 30;
      if (kart.isPlayer) {
        ctx.fillStyle = 'rgba(255,210,63,0.22)';
        roundRect(23, y - 13, 182, 26, 8); ctx.fill();
      }
      text(String(i + 1), 34, y, 17, kart.isPlayer ? '#ffd23f' : '#cfd6de');
      ctx.fillStyle = kart.body;
      roundRect(52, y - 9, 26, 18, 5); ctx.fill();
      ctx.fillStyle = kart.accent;
      ctx.fillRect(52, y - 2, 26, 4);
      text(kart.name, 88, y, 16, kart.isPlayer ? '#ffffff' : '#e6ebf2');
      if (kart.finished) text('FIN', 196, y, 12, '#7ac74f', 'right');
    });

    // Lap + clock, top-centre.
    panel(W / 2 - 170, 16, 340, 74, 0.82);
    text('LAP ' + p.lap + ' / ' + def.laps, W / 2 - 150, 42, 30, '#ffffff');
    text(fmtTime(G.raceTime), W / 2 + 150, 42, 26, '#ffd23f', 'right');
    text('Best ' + fmtTime(p.bestLap) + (p.lapTimes.length ? '   Last ' + fmtTime(p.lapTimes[p.lapTimes.length - 1]) : ''),
      W / 2, 72, 15, '#b9c4d4', 'center', 'normal');

    drawMinimap(W - 216, 16, 200, 168);

    // Position + item slot, bottom-left.
    const posLabel = ordinal(p.position);
    text(posLabel, 30, H - 140, 80, p.position === 1 ? '#ffd23f' : '#ffffff');
    ctx.font = 'bold 80px "Trebuchet MS", sans-serif';
    const posWidth = ctx.measureText(posLabel).width;
    text('of 8', 50 + posWidth, H - 114, 20, '#e6ebf2');
    panel(28, H - 92, 84, 84, 0.85);
    if (p.rouletteT > 0) {
      drawItemIcon(p.rouletteIcon, 70, H - 50, 56);
    } else if (p.item) {
      const pulse = 1 + Math.sin(G.time * 6) * 0.05;
      drawItemIcon(ITEMS[p.item].icon, 70, H - 50, 58 * pulse);
      if (p.item === 'triple') text('×' + p.itemCharges, 102, H - 24, 18, '#ffd23f', 'right');
    } else {
      text('—', 70, H - 50, 34, 'rgba(255,255,255,0.35)', 'center');
    }
    panel(118, H - 92, 168, 84, 0.55);
    text(p.item ? ITEMS[p.item].name : (p.rouletteT > 0 ? 'Rolling…' : 'Item'),
      130, H - 48, 16, '#e6ebf2');
    if (p.shield) text('SHIELD UP', 130, H - 74, 14, '#9fe8ff');

    // Speedometer, bottom-right: arc gauge + km/h.
    const kmh = Math.round(Math.abs(p.vf) * 3.6);
    const cx = W - 108, cy = H - 96, r = 72;
    panel(cx - 92, cy - 84, 184, 168, 0.82);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 13; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(cx, cy + 12, r - 14, Math.PI * 0.85, Math.PI * 2.15); ctx.stroke();
    const frac = clamp(Math.abs(p.vf) / 58, 0, 1);
    ctx.strokeStyle = p.boostT > 0 ? '#57c7ff' : (frac > 0.8 ? '#ffb03a' : '#7ac74f');
    ctx.beginPath();
    ctx.arc(cx, cy + 12, r - 14, Math.PI * 0.85, Math.PI * (0.85 + 1.3 * frac));
    ctx.stroke();
    text(String(kmh), cx, cy + 6, 46, '#ffffff', 'center');
    text('km/h', cx, cy + 40, 15, '#b9c4d4', 'center', 'normal');
    if (p.drift) {
      const tier = p.driftCharge > 1.5 ? '#ff8c42' : p.driftCharge > 0.7 ? '#57c7ff' : '#cfd6de';
      text('DRIFT!', cx, cy - 62, 18, tier, 'center');
    }

    // Centre messages + wrong way.
    if (G.messageT > 0 && G.mode === 'race') {
      const scale = 1 + Math.max(0, G.messageT - 2.1) * 1.6;
      ctx.save();
      ctx.translate(W / 2, 168); ctx.scale(scale, scale);
      text(G.message, 0, 0, 52, '#ffd23f', 'center');
      if (G.messageSub) text(G.messageSub, 0, 42, 20, '#ffffff', 'center', 'normal');
      ctx.restore();
    }
    if (p.wrongWayT > 0.7 && G.mode === 'race') {
      const blink = Math.floor(G.time * 3) % 2 === 0;
      if (blink) text('⚠ WRONG WAY ⚠', W / 2, 250, 40, '#ff5a4e', 'center');
    }
    if (p.offroad && Math.abs(p.vf) > 10 && G.mode === 'race') {
      text('OFF-ROAD!', W / 2, H - 52, 20, 'rgba(255,255,255,0.85)', 'center');
    }

    // Mute button (clickable).
    addButton(W - 56, H - 56, 40, 40, () => audio.toggleMute());
    panel(W - 56, H - 56, 40, 40, 0.75);
    text(audio.muted ? '✕' : '♪', W - 36, H - 35, 22, '#ffffff', 'center');
  }

  function addButton(x, y, w, h, action) {
    G.buttons.push({ x, y, w, h, action });
  }
  function drawButton(x, y, w, h, label, primary) {
    addButton(x, y, w, h, label.action);
    const hover = G.mouse.x >= x && G.mouse.x <= x + w && G.mouse.y >= y && G.mouse.y <= y + h;
    ctx.fillStyle = primary ? (hover ? '#ffcf4d' : '#ffb03a') : (hover ? 'rgba(70,84,110,0.95)' : 'rgba(40,50,72,0.92)');
    roundRect(x, y, w, h, 13); ctx.fill();
    ctx.strokeStyle = primary ? '#a86a10' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2; ctx.stroke();
    text(label.text, x + w / 2, y + h / 2 + 1, label.size || 22,
      primary ? '#4a2c05' : '#ffffff', 'center');
  }

  // ------------------------------------------------------------- screens
  function drawMenu() {
    // Dim the attract race a little so the panels read clearly.
    ctx.fillStyle = 'rgba(14,20,36,0.42)';
    ctx.fillRect(0, 0, W, H);

    // Title block.
    ctx.save();
    ctx.translate(64, 58);
    ctx.rotate(-0.02);
    text('WOBBLEWHEEL', 0, 34, 64, '#ffd23f');
    text('GRAND PRIX', 2, 92, 64, '#ffffff');
    text('Eight karts. Three circuits. One very smug trophy.', 4, 132, 19, '#dbe6f4', 'left', 'normal');
    ctx.restore();

    // Track cards.
    const cardY = 268, cardW = 372, cardH = 196;
    window.WW.TRACKS.forEach((def, i) => {
      const x = 48 + i * (cardW + 24);
      const selected = i === G.trackIndex;
      const hover = G.mouse.x >= x && G.mouse.x <= x + cardW && G.mouse.y >= cardY && G.mouse.y <= cardY + cardH;
      addButton(x, cardY, cardW, cardH, () => {
        if (G.trackIndex !== i) { setupRace(i, true); audio.click(); }
      });
      ctx.fillStyle = selected ? 'rgba(255,210,63,0.96)' : 'rgba(18,24,38,0.85)';
      roundRect(x, cardY, cardW, cardH, 16); ctx.fill();
      ctx.strokeStyle = selected ? '#a86a10' : (hover ? '#ffffff' : 'rgba(255,255,255,0.3)');
      ctx.lineWidth = selected ? 3.5 : 2; ctx.stroke();
      // Mini circuit outline.
      const track = window.WW.buildTrack(def);
      const b = track.bounds;
      const scale = Math.min(132 / (b.maxX - b.minX), 118 / (b.maxY - b.minY));
      const ox = x + 82 - (b.minX + b.maxX) / 2 * scale;
      const oy = cardY + 84 - (b.minY + b.maxY) / 2 * scale;
      ctx.beginPath();
      track.samples.forEach((s, j) => {
        const px = ox + s.x * scale, py = oy + s.y * scale;
        if (j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.strokeStyle = selected ? '#7a4a12' : def.theme.accent;
      ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.strokeStyle = selected ? '#4a2c05' : '#e8eef6';
      ctx.lineWidth = 2.4; ctx.stroke();
      const ink = selected ? '#4a2c05' : '#ffffff';
      const sub = selected ? '#7a4a12' : '#b9c4d4';
      text(def.name, x + 164, cardY + 50, 22, ink);
      // Wrap the tagline by hand into short lines that fit the card.
      const words = def.tagline.split(' ');
      let line = '', lines = [];
      for (const word of words) {
        if ((line + ' ' + word).trim().length > 22) { lines.push(line.trim()); line = word; }
        else line += ' ' + word;
      }
      lines.push(line.trim());
      lines.slice(0, 3).forEach((l, j) => text(l, x + 164, cardY + 86 + j * 24, 16, sub, 'left', 'normal'));
      text(def.laps + ' laps · 8 karts', x + 164, cardY + 166, 15, sub, 'left', 'normal');
      if (selected) text('✓ SELECTED', x + cardW - 18, cardY + 24, 14, '#7a4a12', 'right');
    });

    // Kart colour picker + start.
    panel(48, 492, 760, 196, 0.85);
    text('YOUR KART', 76, 528, 18, '#ffd23f');
    KART_COLORS.forEach((c, i) => {
      const x = 76 + i * 118, y = 556;
      addButton(x, y, 104, 78, () => { G.kartColor = i; setupRace(G.trackIndex, true); audio.click(); });
      ctx.fillStyle = i === G.kartColor ? 'rgba(255,210,63,0.28)' : 'rgba(255,255,255,0.07)';
      roundRect(x, y, 104, 78, 12); ctx.fill();
      if (i === G.kartColor) { ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 3; ctx.stroke(); }
      // Little kart glyph.
      ctx.save();
      ctx.translate(x + 52, y + 34);
      ctx.fillStyle = '#1c1f26';
      for (const [wx, wy] of [[-26, -17], [26, -17], [-26, 17], [26, 17]]) {
        roundRect(wx - 9, wy - 6, 18, 12, 5); ctx.fill();
      }
      ctx.fillStyle = c.body;
      roundRect(-34, -20, 68, 40, 14); ctx.fill();
      ctx.fillStyle = c.accent;
      ctx.fillRect(-34, -5, 68, 10);
      ctx.fillStyle = c.helmet;
      ctx.beginPath(); ctx.arc(-6, 0, 13, 0, 7); ctx.fill();
      ctx.fillStyle = '#1c2b3a';
      ctx.beginPath(); ctx.ellipse(2, 0, 6, 9, 0, 0, 7); ctx.fill();
      ctx.restore();
      text(c.label, x + 52, y + 68, 14, i === G.kartColor ? '#ffd23f' : '#cfd6de', 'center');
    });
    text('Arrows/WASD drive · Shift drift · Space/click item · hold-drag mouse steers · Esc pause · M mute',
      76, 664, 15.5, '#b9c4d4', 'left', 'normal');

    drawButton(852, 492, 380, 96, { text: '🏁  START RACE', size: 34, action: startCountdown }, true);
    drawButton(852, 604, 380, 60, {
      text: audio.muted ? '♪   Sound: OFF' : '♪   Sound: ON', size: 20,
      action: () => { audio.unlock(); audio.toggleMute(); },
    }, false);
    text('Tip: hold Shift through a corner, release for a mini-turbo.',
      1042, 688, 15, '#dbe6f4', 'center', 'normal');
  }

  function drawCountdown() {
    drawHUD();
    const n = Math.ceil(G.countdownT);
    const frac = G.countdownT - Math.floor(G.countdownT);
    // Start lights, kept clear of the gantry banner behind them.
    panel(W / 2 - 112, 104, 224, 62, 0.85);
    for (let i = 0; i < 3; i++) {
      const lit = G.countdownT <= 3 - i;
      const cx = W / 2 - 62 + i * 62;
      if (lit) {
        ctx.fillStyle = 'rgba(255,90,80,0.35)';
        ctx.beginPath(); ctx.arc(cx, 135, 29, 0, 7); ctx.fill();
      }
      ctx.fillStyle = lit ? '#e23b3b' : 'rgba(255,255,255,0.16)';
      ctx.beginPath(); ctx.arc(cx, 135, 21, 0, 7); ctx.fill();
    }
    if (n >= 1 && n <= 3) {
      const scale = 1.45 - frac * 0.45;
      ctx.save();
      ctx.translate(W / 2, 272); ctx.scale(scale, scale);
      text(String(n), 0, 0, 118, '#ffffff', 'center');
      ctx.restore();
    }
    text(G.track.def.name + ' — ' + G.track.def.laps + ' laps', W / 2, 600, 27, '#ffd23f', 'center');
    text('Hold ↑ / W to launch with a boost!', W / 2, 636, 19, '#ffffff', 'center', 'normal');
  }

  function drawResults() {
    ctx.fillStyle = 'rgba(14,20,36,0.45)';
    ctx.fillRect(0, 0, W, H);
    const p = player();
    const won = p.position === 1;
    panel(W / 2 - 360, 64, 720, 520, 0.9);
    // Trophy.
    ctx.save();
    ctx.translate(W / 2, 138);
    const gold = ctx.createLinearGradient(0, -44, 0, 44);
    gold.addColorStop(0, '#ffe98a'); gold.addColorStop(1, '#e8a83e');
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.moveTo(-30, -42); ctx.lineTo(30, -42); ctx.lineTo(24, 2);
    ctx.quadraticCurveTo(0, 20, -24, 2); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#c98a2d'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(-36, -26, 13, Math.PI * 0.5, Math.PI * 1.6); ctx.stroke();
    ctx.beginPath(); ctx.arc(36, -26, 13, -Math.PI * 0.6, Math.PI * 0.5); ctx.stroke();
    ctx.fillRect(-6, 14, 12, 16);
    roundRect(-24, 30, 48, 10, 4); ctx.fill();
    ctx.fillStyle = '#fff7dd';
    star(0, -18, 13);
    ctx.restore();
    text(won ? 'YOU WIN THE GRAND PRIX!' : 'Finished ' + ordinal(p.position) + ' of 8',
      W / 2, 216, 38, won ? '#ffd23f' : '#ffffff', 'center');
    text(G.track.def.name + ' · your time ' + fmtTime(p.finishTime) + ' · best lap ' + fmtTime(p.bestLap),
      W / 2, 252, 17, '#b9c4d4', 'center', 'normal');

    G.results.forEach((r, i) => {
      const y = 296 + i * 34;
      if (r.isPlayer) {
        ctx.fillStyle = 'rgba(255,210,63,0.2)';
        roundRect(W / 2 - 330, y - 15, 660, 30, 9); ctx.fill();
      }
      text(ordinal(i + 1), W / 2 - 310, y, 19, i === 0 ? '#ffd23f' : '#cfd6de');
      ctx.fillStyle = r.body;
      roundRect(W / 2 - 252, y - 10, 30, 20, 6); ctx.fill();
      ctx.fillStyle = r.accent; ctx.fillRect(W / 2 - 252, y - 2, 30, 4);
      text(r.name, W / 2 - 208, y, 19, r.isPlayer ? '#ffffff' : '#e6ebf2');
      const result = r.finishTime != null ? fmtTime(r.finishTime)
        : '+' + Math.round(r.gap) + ' m behind';
      text(result, W / 2 + 180, y, 18, '#ffffff', 'right');
      text('best ' + fmtTime(r.bestLap), W / 2 + 318, y, 15, '#b9c4d4', 'right', 'normal');
    });

    drawButton(W / 2 - 340, 600, 320, 64, { text: '↻  RACE AGAIN', size: 24, action: startCountdown }, true);
    drawButton(W / 2 + 20, 600, 320, 64, {
      text: 'NEXT TRACK  →', size: 24,
      action: () => { setupRace((G.trackIndex + 1) % 3, false); startCountdown(); },
    }, false);
    drawButton(W / 2 - 140, 676, 280, 40, {
      text: 'Back to menu', size: 17,
      action: () => { G.mode = 'menu'; setupRace(G.trackIndex, true); },
    }, false);
  }

  function drawPause() {
    ctx.fillStyle = 'rgba(10,14,26,0.62)';
    ctx.fillRect(0, 0, W, H);
    panel(W / 2 - 220, 180, 440, 360, 0.92);
    text('PAUSED', W / 2, 232, 44, '#ffffff', 'center');
    text(G.track.def.name + ' · Lap ' + player().lap + ' / ' + G.track.def.laps,
      W / 2, 272, 17, '#b9c4d4', 'center', 'normal');
    drawButton(W / 2 - 170, 302, 340, 58, { text: '▶  RESUME', size: 23, action: () => { G.paused = false; } }, true);
    drawButton(W / 2 - 170, 374, 340, 58, { text: '↻  RESTART RACE', size: 23, action: () => { G.paused = false; startCountdown(); } }, false);
    drawButton(W / 2 - 170, 446, 340, 58, {
      text: 'QUIT TO MENU', size: 23,
      action: () => { G.paused = false; G.mode = 'menu'; setupRace(G.trackIndex, true); },
    }, false);
  }

  function draw() {
    G.buttons = [];
    drawWorld();
    if (G.mode === 'menu') drawMenu();
    else if (G.mode === 'countdown') drawCountdown();
    else if (G.mode === 'race') drawHUD();
    else if (G.mode === 'results') drawResults();
    if (G.paused) drawPause();
    // Vignette for a finished, photographic edge.
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.52, W / 2, H / 2, H * 0.98);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(8,12,22,0.30)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }

  // ------------------------------------------------------------- flow
  function startCountdown() {
    audio.unlock();
    setupRace(G.trackIndex, false);
    G.mode = 'countdown';
    G.countdownT = 3.999;
    G.countdownStep = 4;
    G.paused = false;
    G.staged = null;
  }

  // Deterministic staging used for screenshots and the headless play-test.
  // It fast-forwards the real simulation and *searches* for a representative
  // moment (item row ahead, pack in frame, a corner to drift) rather than
  // posing anything by hand, then hands control back to the normal loop.
  function fastForward(seconds) {
    const dt = 1 / 60;
    const steps = Math.floor(seconds / dt);
    for (let i = 0; i < steps; i++) step(dt);
  }
  function rivalsNear(kart, ahead, behind) {
    return G.karts.filter(k => k !== kart &&
      k.progress - kart.progress < ahead && kart.progress - k.progress < behind).length;
  }
  function stage(name) {
    G.autopilot = true;
    if (name === 'grid') {
      setupRace(0, false);
      G.mode = 'countdown';
      G.countdownT = 1.999; G.countdownStep = 2;
      G.staged = 'grid';
      const p = player();
      G.cam.x = p.x - Math.cos(p.heading) * 13;
      G.cam.y = p.y - Math.sin(p.heading) * 13;
      G.cam.angle = p.heading;
      G.cam.zoom = 9.7;
      fastForward(0.6); // exhaust puffs settle; countdown stays frozen
    } else if (name === 'race') {
      setupRace(1, false);
      G.mode = 'race'; G.staged = 'race';
      player().boostT = 0.8;
      // Hunt for: an active item row 14–36 m ahead, at least three rivals
      // in frame, player in the fight (2nd–5th), past the opening lap chaos.
      for (let t = 0; t < 110; t += 0.4) {
        fastForward(0.4);
        const p = player();
        const rowAhead = G.itemBoxes.some(b => b.active &&
          ((b.s - (p.progress % G.track.total)) + G.track.total) % G.track.total > 14 &&
          ((b.s - (p.progress % G.track.total)) + G.track.total) % G.track.total < 36);
        if (G.raceTime > 18 && rowAhead && rivalsNear(p, 46, 30) >= 3 &&
            p.position >= 2 && p.position <= 5) break;
      }
      const p = player();
      p.rouletteT = 0;
      if (!p.item) { p.item = 'sprocket'; p.itemCharges = 1; }
      showMessage('', '');
      G.messageT = 0;
    } else if (name === 'drift') {
      setupRace(2, false);
      G.mode = 'race'; G.staged = 'drift';
      // Hunt for a real corner with a rival just ahead to have just tagged.
      for (let t = 0; t < 110; t += 0.4) {
        fastForward(0.4);
        const p = player();
        const curveAhead = Math.abs(G.track.at(p.progress + 26).curve);
        const rivalAhead = G.karts.some(k => k !== p &&
          k.progress - p.progress > 6 && k.progress - p.progress < 30);
        if (G.raceTime > 24 && curveAhead > 0.01 && rivalAhead &&
            rivalsNear(p, 40, 30) >= 3 && p.position >= 2 && p.position <= 5 &&
            Math.abs(p.vf) > 24) break;
      }
      const p = player();
      p.drift = 1; p.driftCharge = 1.7; p.boostT = Math.max(p.boostT, 1.3);
      p.rouletteT = 0;
      if (!p.item) { p.item = 'comet'; p.itemCharges = 1; }
      const rival = G.karts.reduce((best, k) =>
        (k !== p && k.progress > p.progress && k.progress - p.progress < 34 &&
          (!best || k.progress < best.progress)) ? k : best, null);
      if (rival) { rival.shield = false; spinKart(rival, 'sprocket'); }
      G.messageT = 0;
      fastForward(0.4);
      p.drift = 1; p.driftCharge = 1.7; p.boostT = Math.max(p.boostT, 1.3);
      if (!p.item) { p.item = 'comet'; p.itemCharges = 1; }
      // Lay the drift's skid trail + smoke behind the kart.
      for (let i = 1; i <= 16; i++) {
        const bx = p.x - Math.cos(p.heading) * i * 1.15;
        const by = p.y - Math.sin(p.heading) * i * 1.15;
        G.skids.push({ x: bx, y: by, a: p.heading, life: 7 });
        if (i % 3 === 0) puff(bx, by, 0, 0, 'rgba(240,240,245,0.5)', 0.9 + i * 0.05, 0.7);
      }
    } else if (name === 'finish') {
      setupRace(0, false);
      G.mode = 'race'; G.staged = 'finish';
      fastForward(20);
      const p = player();
      // The player first on the final lap, charging at the line with the
      // pack in the mirrors — the "cross first" moment.
      const total = G.track.total;
      const place = (kart, progress, lat) => {
        const pt = G.track.at(progress);
        kart.x = pt.x + pt.nx * lat; kart.y = pt.y + pt.ny * lat;
        kart.heading = Math.atan2(pt.ty, pt.tx);
        kart.vx = pt.tx * 38; kart.vy = pt.ty * 38; kart.vf = 38;
        kart.progress = progress;
        const near = G.track.nearest(kart.x, kart.y, null);
        kart.nearIdx = near.index; kart.lastS = near.s; kart.lateral = lat;
        kart.lap = G.track.def.laps; kart.finished = false; kart.spinT = 0;
      };
      place(p, G.track.def.laps * total - 54, 0);
      let gap = 14;
      for (const kart of G.karts) {
        if (kart === p) continue;
        place(kart, G.track.def.laps * total - 54 - gap, (gap % 3 - 1) * 6);
        gap += 9;
      }
      p.boostT = 1.4;
      p.shield = true;
      G.raceTime = 132.47;
      p.bestLap = 41.208; p.lapTimes = [44.512, 41.208];
      p.lapStart = G.raceTime - 38.4;
      showMessage('FINAL LAP!', 'Bring it home!');
      updatePositions();
      G.cam.x = p.x; G.cam.y = p.y; G.cam.angle = p.heading; G.cam.zoom = 12.4;
      fastForward(0.35);
      p.rouletteT = 0;
      p.item = 'shield'; p.itemCharges = 1;
      showMessage('FINAL LAP!', 'Bring it home!');
    } else if (name === 'results') {
      setupRace(G.trackIndex, false);
      G.mode = 'race'; G.staged = null;
      player().boostT = 0.8;
      fastForward(400);
    }
    draw();
    return snapshot();
  }
  function snapshot() {
    const p = player();
    return {
      mode: G.mode, track: G.track.def.id, raceTime: +G.raceTime.toFixed(2),
      playerPosition: p.position, playerLap: p.lap, playerFinished: p.finished,
      playerFinishTime: p.finishTime, bestLap: p.bestLap,
      standings: updatePositions().map(k => k.name),
      karts: G.karts.map(k => ({
        name: k.name, position: k.position, lap: k.lap,
        progress: Math.round(k.progress), finished: k.finished,
      })),
    };
  }

  // ------------------------------------------------------------- input
  function fitCanvas() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    canvas.style.width = Math.floor(W * scale) + 'px';
    canvas.style.height = Math.floor(H * scale) + 'px';
  }
  window.addEventListener('resize', fitCanvas);
  fitCanvas();

  function toGameCoords(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / rect.width * W,
      y: (e.clientY - rect.top) / rect.height * H,
    };
  }
  canvas.addEventListener('mousemove', (e) => {
    const p = toGameCoords(e);
    G.mouse.x = p.x; G.mouse.y = p.y;
  });
  canvas.addEventListener('mousedown', (e) => {
    audio.unlock();
    const p = toGameCoords(e);
    G.mouse.x = p.x; G.mouse.y = p.y;
    G.mouse.down = true; G.mouse.downAt = G.time; G.mouse.downX = p.x;
    for (let i = G.buttons.length - 1; i >= 0; i--) {
      const b = G.buttons[i];
      if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
        b.action();
        G.mouse.down = false;
        return;
      }
    }
  });
  window.addEventListener('mouseup', (e) => {
    if (G.mouse.down && G.mode === 'race' && !G.paused) {
      const p = toGameCoords(e);
      const quick = G.time - G.mouse.downAt < 0.25 && Math.abs(p.x - G.mouse.downX) < 14;
      if (quick) useItem(player());
    }
    G.mouse.down = false;
  });
  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    audio.unlock();
    if (e.repeat) { G.keys[e.code] = true; return; }
    G.keys[e.code] = true;
    if (e.code === 'KeyM') audio.toggleMute();
    if ((e.code === 'Escape' || e.code === 'KeyP') && (G.mode === 'race' || G.mode === 'countdown')) {
      G.paused = !G.paused;
    }
    if (e.code === 'KeyR' && (G.mode === 'race' || G.mode === 'results')) startCountdown();
    if ((e.code === 'Space' || e.code === 'KeyE') && G.mode === 'race' && !G.paused) useItem(player());
    if (e.code === 'Enter' && G.mode === 'menu') startCountdown();
    if (e.code === 'Enter' && G.mode === 'results') startCountdown();
  });
  window.addEventListener('keyup', (e) => { G.keys[e.code] = false; });

  // ------------------------------------------------------------- main loop
  setupRace(0, true);
  G.mode = 'menu';
  const params = new URLSearchParams(window.location.search);
  if (params.get('auto') === '1') {
    G.autopilot = true;
    setupRace(Number(params.get('track') || 0), false);
    G.mode = 'countdown';
    G.countdownT = 0.999; G.countdownStep = 1;
  }
  if (params.get('stage')) stage(params.get('stage'));

  let last = performance.now(), accumulator = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    accumulator += dt;
    const stepDt = 1 / 60;
    let guard = 0;
    while (accumulator >= stepDt && guard++ < 8) {
      step(stepDt);
      accumulator -= stepDt;
    }
    // Engine + skid audio follow the player.
    const p = player();
    const racing = (G.mode === 'race' || G.mode === 'countdown') && !G.paused;
    audio.engine(clamp(Math.abs(p.vf) / 46, 0, 1),
      (G.keys.ArrowUp || G.keys.KeyW || G.mode === 'countdown') ? 1 : 0.25, racing);
    audio.skid(p.drift && G.mode === 'race' ? clamp(Math.abs(p.vf) / 40, 0, 1) : 0);
    draw();
  }
  requestAnimationFrame(frame);

  // Headless-test / screenshot hooks (read-only state + staging).
  window.__ww = {
    snapshot, stage, startCountdown, version: 2,
    setTrack(i) { setupRace(i, false); G.mode = 'race'; },
  };
})();
