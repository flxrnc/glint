// Glint engine core.
// A film is a pure function of time t (seconds). Every output frame is n jittered subframes
// accumulated in linear light: anti-aliasing (sub-pixel jitter), motion blur (times inside the shutter),
// depth of field (thin lens: the eye moves over the aperture, the focus plane stays put) and soft
// shadows (lights move over their area). Then bloom, tone, vignette, the 2D overlay and grain.
//
//   const F = await createFilm();             // reads ./film.json and ?res=
//   F.scene.add(...); ENV.studio(F, {...});    // build the world once
//   F.animate(t => { ... });                   // pose everything from t (no state, no Math.random)
//   F.camera(cameraPath([...]));               // t -> camera state
//   F.cue(2.4, 'clink', { gain: .8 });         // one sound cue per visible action
//   F.start();                                 // sets window.READY, INFO, renderAt, renderFrame, grab, EVENTS, CONFLICTS
import * as THREE from 'three';
export { THREE };

// ============================================================ math + easing
export const TAU = Math.PI * 2, DEG = Math.PI / 180, PI = Math.PI;
export const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
export const lerp = (a, b, t) => a + (b - a) * t;
export const lin = (a, b, x) => clamp((x - a) / (b - a));
export const sst = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const s5 = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * t * (t * (t * 6 - 15) + 10); };
export const eoc = x => 1 - Math.pow(1 - clamp(x), 3);           // ease out cubic
export const eoq = x => 1 - Math.pow(1 - clamp(x), 5);           // ease out quint
export const eic = x => Math.pow(clamp(x), 3);                   // ease in cubic
export const eio = x => { x = clamp(x); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
export const backOut = (x, k = 1.70158) => { x = clamp(x); return 1 + (k + 1) * Math.pow(x - 1, 3) + k * Math.pow(x - 1, 2); };
export const backIn = (x, k = 1.70158) => { x = clamp(x); return (k + 1) * x * x * x - k * x * x; };
export const elasticOut = (x, p = .32) => { x = clamp(x); return x === 0 || x === 1 ? x : Math.pow(2, -10 * x) * Math.sin((x - p / 4) * TAU / p) + 1; };
// damped spring 0 -> 1 after t seconds (f = Hz, z < 1 overshoots)
export const spring = (t, f = 2.2, z = .32) => { if (t <= 0) return 0; const w = TAU * f, wd = w * Math.sqrt(1 - z * z); return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + z * w / wd * Math.sin(wd * t)); };
// 0 -> 1 over [a, b], 1 until c, back to 0 at d
export const bump = (a, b, c, d, x) => sst(a, b, x) * (1 - sst(c, d, x));
export const fract = x => x - Math.floor(x);
export const mod = (a, n) => ((a % n) + n) % n;
// seeded hash in [0, 1): hsh(i, seed). Use it instead of Math.random (frames must be pure functions of t)
export const hsh = (i, s = 0) => { const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); };
export function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
// seeded generator for building the world (call it in setup, never per frame)
export function rng(seed = 1) { const r = mulberry(seed); return { next: r, range: (a, b) => a + (b - a) * r(), int: (a, b) => a + Math.floor(r() * (b - a + 1)), pick: arr => arr[Math.floor(r() * arr.length)], sign: () => r() < .5 ? -1 : 1, normal: () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(TAU * r()) }; }
// smooth 1D value noise in [-1, 1] (organic drift, hand-held camera)
export const noise1 = (x, s = 0) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return lerp(hsh(i, s), hsh(i + 1, s), u) * 2 - 1; };
export const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// monotone Hermite through keys [[t, value, hold?], ...]; hold = 1 -> zero speed at that key (eases in and out of it)
export function track(keys) {
  const K = keys.map(k => [k[0], k[1], k[2] ? 1 : 0]).sort((a, b) => a[0] - b[0]);
  const tg = j => { if (K[j][2] || j === 0 || j === K.length - 1) return 0; const s0 = (K[j][1] - K[j - 1][1]) / (K[j][0] - K[j - 1][0]), s1 = (K[j + 1][1] - K[j][1]) / (K[j + 1][0] - K[j][0]); return s0 * s1 <= 0 ? 0 : 2 / (1 / s0 + 1 / s1); };
  const T = K.map((_, j) => tg(j));
  return t => { if (t <= K[0][0]) return K[0][1]; const L = K.length - 1; if (t >= K[L][0]) return K[L][1]; let i = 0; while (i < L - 1 && t >= K[i + 1][0]) i++;
    const [t0, a] = K[i], [t1, b] = K[i + 1], h = t1 - t0, x = (t - t0) / h, x2 = x * x, x3 = x2 * x; return (2 * x3 - 3 * x2 + 1) * a + (x3 - 2 * x2 + x) * T[i] * h + (-2 * x3 + 3 * x2) * b + (x3 - x2) * T[i + 1] * h; };
}

// ============================================================ camera
// A camera state (all optional except target):
//   target [x,y,z] aim point (m) · az degrees round to the right · el degrees above · roll degrees · dist metres from the target
//   or pos [x,y,z] (then az / el / dist are ignored)
//   mm focal length (35 mm equivalent on the frame diagonal) · fstop (0 = everything sharp) · focus metres (default: dist)
//   shift [px, py]: the aim sits this many output px right of / above the middle of the frame
export const CAM_KEYS = ['az', 'el', 'roll', 'dist', 'mm', 'fstop', 'focus', 'tx', 'ty', 'tz', 'px', 'py', 'pz', 'sx', 'sy'];
const flatCam = c => { const o = { ...c }; if (c.target) { o.tx = c.target[0]; o.ty = c.target[1]; o.tz = c.target[2]; } if (c.pos) { o.px = c.pos[0]; o.py = c.pos[1]; o.pz = c.pos[2]; } if (c.shift) { o.sx = c.shift[0]; o.sy = c.shift[1]; } return o; };
const unflatCam = o => { const c = { az: o.az || 0, el: o.el || 0, roll: o.roll || 0, dist: o.dist ?? 3, mm: o.mm || 50, fstop: o.fstop || 0, focus: o.focus || 0, target: [o.tx || 0, o.ty || 0, o.tz || 0], shift: [o.sx || 0, o.sy || 0] }; if (o.px !== undefined) c.pos = [o.px, o.py, o.pz]; return c; };
// keys: [{ t, hold?, ...state }], a missing value is taken from the key before. Monotone Hermite per value; hold keys rest.
export function cameraPath(keys) {
  const ks = [...keys].sort((a, b) => a.t - b.t).map(flatCam); for (let i = 1; i < ks.length; i++) for (const p of CAM_KEYS) if (ks[i][p] === undefined && ks[i - 1][p] !== undefined) ks[i][p] = ks[i - 1][p];
  for (let i = ks.length - 2; i >= 0; i--) for (const p of CAM_KEYS) if (ks[i][p] === undefined && ks[i + 1][p] !== undefined) ks[i][p] = ks[i + 1][p];
  const tr = {}; for (const p of CAM_KEYS) if (ks[0][p] !== undefined) tr[p] = track(ks.map(k => [k.t, k[p], k.hold]));
  return t => { const o = {}; for (const p in tr) o[p] = tr[p](t); return unflatCam(o); };
}
// smooth noise in about [-1, 1] that repeats every `period` seconds (value AND slope match at t and t + period): drift in a loop.
// rate = the rough wobbles per second (rounded so a whole number of them fits the period)
export function loopNoise(t, period, seed = 0, rate = .4) {
  let s = 0, tot = 0; for (let k = 0; k < 3; k++) { const n = Math.max(1, Math.round(period * rate * (1 + k * .9))), a = 1 / (1 + k * 1.4);
    s += a * Math.sin(TAU * n * t / period + hsh(k, seed) * TAU) * (.75 + .5 * hsh(k + 7, seed)); tot += a; } return s / tot * 1.35; }
// a breathing, hand-held feel: small slow drifts of az / el / roll / dist (amount 1 = about a third of a degree).
// In a loop pass the period (F.LEN): handheld(c, t, 1, 7, F.LEN) repeats exactly, so the seam never jumps.
export function handheld(c, t, amount = 1, seed = 7, period = 0) { if (!amount) return c;
  const nz = period > 0 ? (r, sd) => loopNoise(t, period, sd, r) : (r, sd) => noise1(t * r, sd);
  return { ...c, az: (c.az || 0) + .35 * amount * nz(.45, seed), el: (c.el || 0) + .22 * amount * nz(.38, seed + 1), roll: (c.roll || 0) + .12 * amount * nz(.3, seed + 2), dist: (c.dist ?? 3) * (1 + .004 * amount * nz(.25, seed + 3)) }; }
// a periodic camera path for loops: keys [{ t, hold?, ...state }] with t in [0, L); the path runs on through the last key back
// into the first one (cyclic Hermite), so position AND velocity at t = L equal those at t = 0. A key at t = L sets how much a
// value has gained over one loop (az: 360 = one full orbit per loop); every other value comes back to where it started.
export function loopPath(keys, L) {
  const ks = [...keys].sort((a, b) => a.t - b.t).map(flatCam); if (!ks.length) throw new Error('loopPath: no keys');
  const endGiven = ks.length > 1 && Math.abs(ks[ks.length - 1].t - L) < 1e-6 ? new Set(Object.keys(ks[ks.length - 1])) : null;
  for (let i = 1; i < ks.length; i++) for (const p of CAM_KEYS) if (ks[i][p] === undefined && ks[i - 1][p] !== undefined) ks[i][p] = ks[i - 1][p];
  for (let i = ks.length - 2; i >= 0; i--) for (const p of CAM_KEYS) if (ks[i][p] === undefined && ks[i + 1][p] !== undefined) ks[i][p] = ks[i + 1][p];
  let end = null; if (ks.length > 1 && Math.abs(ks[ks.length - 1].t - L) < 1e-6) end = ks.pop();
  const n = ks.length, tr = {};
  for (const p of CAM_KEYS) { if (ks[0][p] === undefined) continue;
    const gain = end && endGiven.has(p) ? end[p] - ks[0][p] : 0, T = ks.map(k => k.t), Y = ks.map(k => k[p] - gain * k.t / L);   // a periodic residual + a steady drift
    const at = j => { const q = ((j % n) + n) % n, w = Math.floor(j / n); return [T[q] + w * L, Y[q]]; };
    const M = ks.map((k, j) => { if (k.hold) return -gain / L; const [t0, y0] = at(j - 1), [t1, y1] = at(j + 1); return (y1 - y0) / (t1 - t0); });
    tr[p] = t => { const u = mod(t, L); let j = -1; for (let i = 0; i < n; i++) if (T[i] <= u) j = i;
      const [t0, a] = at(j), [t1, b] = at(j + 1), h = t1 - t0, x = (u - t0) / h, x2 = x * x, x3 = x2 * x, m0 = M[mod(j, n)], m1 = M[mod(j + 1, n)];
      return (2 * x3 - 3 * x2 + 1) * a + (x3 - 2 * x2 + x) * m0 * h + (-2 * x3 + 3 * x2) * b + (x3 - x2) * m1 * h + gain * t / L; };
  }
  return t => { const o = {}; for (const p in tr) o[p] = tr[p](t); return unflatCam(o); };
}
// a periodic orbit for loops (everything comes back with the same speed at t = L): turns = whole orbits per loop (0 = a swing),
// sweep = degrees of az swing either side, bob = degrees of el swing, breathe = fraction of dist, cycles = swings per loop
export function orbitLoop({ L, target = [0, 0, 0], az = 0, el = 12, dist = 1, mm = 50, fstop = 0, focus = 0, roll = 0, turns = 0, sweep = 0, bob = 0, breathe = 0, cycles = 1, phase = 0, shift = null } = {}) {
  if (!(L > 0)) throw new Error('orbitLoop needs L (the loop length, F.LEN)');
  const w = TAU * Math.max(1, Math.round(cycles)) / L;
  return t => { const a = w * t + phase * DEG; return { target, az: az + 360 * Math.round(turns) * t / L + sweep * Math.sin(a), el: el + bob * Math.sin(2 * a + .7), dist: dist * (1 + breathe * Math.sin(a + 1.9)), mm, fstop, focus: focus ? focus * (1 + breathe * Math.sin(a + 1.9)) : 0, roll, ...(shift ? { shift } : {}) }; };
}
const _UP = V3(0, 1, 0), _UPZ = V3(0, 0, -1);
const basis = (f, r, u) => { r.crossVectors(f, Math.abs(f.y) > .995 ? _UPZ : _UP).normalize(); u.crossVectors(r, f).normalize(); };
// state -> { e eye, f forward, r right, u up, F focal px (output), A lens radius m, fo focus m, sx, sy }
export function camSolve(c, W1, H1) {
  const tgt = V3(...(c.target || [0, 0, 0])); let f, e;
  if (c.pos) { e = V3(...c.pos); f = tgt.clone().sub(e); const d = f.length(); f.divideScalar(d || 1); c = { ...c, dist: d }; }
  else { const az = (c.az || 0) * DEG, el = (c.el || 0) * DEG, cp = Math.cos(el); f = V3(-Math.sin(az) * cp, -Math.sin(el), -Math.cos(az) * cp); e = tgt.clone().addScaledVector(f, -(c.dist ?? 3)); }
  const r = V3(), u = V3(); basis(f, r, u);
  if (c.roll) { const co = Math.cos(c.roll * DEG), si = Math.sin(c.roll * DEG), r0 = r.clone(); r.multiplyScalar(co).addScaledVector(u, si); u.multiplyScalar(co).addScaledVector(r0, -si); }
  const mm = c.mm || 50, F = mm * Math.hypot(W1, H1) / 43.27, fo = c.focus || c.dist || 3, A = c.fstop > 0 ? (mm / 1000) / (2 * c.fstop) : 0;
  return { e, f, r, u, F, A, fo, sx: (c.shift || [0, 0])[0], sy: (c.shift || [0, 0])[1], mm };
}

// ============================================================ canvas 2D helpers (overlay, printed faces, labels)
export const SANS = '"Inter", "Helvetica Neue", "Segoe UI", "Roboto", Arial, sans-serif';
export const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
export const MONO = '"JetBrains Mono", "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace';
export const font = (w, px, fam = SANS) => `${w} ${px}px ${fam}`;
export const mkC = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export function rr(X, x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); X.beginPath(); X.moveTo(x + r, y); X.arcTo(x + w, y, x + w, y + h, r); X.arcTo(x + w, y + h, x, y + h, r); X.arcTo(x, y + h, x, y, r); X.arcTo(x, y, x + w, y, r); X.closePath(); }
export const fRR = (X, x, y, w, h, r, c) => { rr(X, x, y, w, h, r); X.fillStyle = c; X.fill(); };
export const sRR = (X, x, y, w, h, r, c, lw = 1) => { rr(X, x, y, w, h, r); X.strokeStyle = c; X.lineWidth = lw; X.stroke(); };
// text: T(X, 'Hello', x, y, font(600, 64), '#111', 'center', 'alphabetic', '-0.5px')
export function T(X, s, x, y, f, c, al = 'left', bl = 'alphabetic', ls = '0px') { X.font = f; X.fillStyle = c; X.textAlign = al; X.textBaseline = bl; X.letterSpacing = ls; X.fillText(s, x, y); X.letterSpacing = '0px'; }
export function LG(X, x0, y0, x1, y1, st) { const g = X.createLinearGradient(x0, y0, x1, y1); st.forEach(([o, c]) => g.addColorStop(o, c)); return g; }
export function RG(X, x, y, r0, r1, st) { const g = X.createRadialGradient(x, y, r0, x, y, r1); st.forEach(([o, c]) => g.addColorStop(o, c)); return g; }
// word wrap to maxW (set X.font first); balances a one-word second line
export function wrap(X, s, maxW) { const words = s.split(' '), L = []; let cur = ''; for (const w of words) { const t = cur ? cur + ' ' + w : w; if (X.measureText(t).width > maxW && cur) { L.push(cur); cur = w; } else cur = t; } if (cur) L.push(cur);
  if (L.length === 2 && !L[1].includes(' ') && L[0].includes(' ')) { const a = L[0].split(' '), last = a.pop(), nl = last + ' ' + L[1]; if (X.measureText(nl).width <= maxW) { L[0] = a.join(' '); L[1] = nl; } } return L; }
// the largest px (<= px) at which s fits maxW
export function fitPx(X, s, maxW, w, px, fam = SANS, minPx = 8) { for (; px > minPx; px -= 1) { X.font = font(w, px, fam); if (X.measureText(s).width <= maxW) break; } return px; }
// ink box of a string (use it to keep text rows from touching: measure descenders)
export function inkBox(X, s, f) { X.font = f; const m = X.measureText(s); return { w: m.width, asc: m.actualBoundingBoxAscent, desc: m.actualBoundingBoxDescent }; }
// a canvas as a texture (sRGB colour, mipmapped). Set tex.needsUpdate = true after redrawing the canvas.
export function canvasTex(c, { srgb = true, aniso = 8, repeat = null } = {}) { const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); } return t; }
// load font files that ship with the project: loadFonts([{ family: 'Inter', url: 'fonts/Inter-600.woff2', weight: '600' }])
export async function loadFonts(list) { const ok = []; for (const f of list) { try { const ff = new FontFace(f.family, `url(${f.url})`, { weight: f.weight || '400', style: f.style || 'normal' }); await ff.load(); document.fonts.add(ff); ok.push(f.family); } catch (e) { console.warn('font failed', f.url, String(e)); } } await document.fonts.ready; return ok; }

// ============================================================ geometry helpers
// rounded box: w x h x d, edge radius r, seg segments per rounded edge. Groups and UV orientation per face as BoxGeometry.
// uv: 'grid' (default, as BoxGeometry: the flat part of a face gets only the middle of the UV range, the rounded edges the rest)
//     'planar' (each face's UV follows the position: 0..1 spans the whole face edge to edge, so a print or a texture on the
//     flat top is not squeezed into the centre; the rounded edges take only their real share)
export function roundedBox(w, h, d, r = .02, seg = 5, { uv = 'grid' } = {}) {
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4); const n = 2 * seg + 1, g = new THREE.BoxGeometry(2, 2, 2, n, n, n), P = g.attributes.position, N = g.attributes.normal, hs = [w / 2, h / 2, d / 2];
  const map = (c, hh) => { const k = Math.round((c + 1) * n / 2); return k <= seg ? -(hh - r) - r * (seg - k) / seg : (hh - r) + r * (k - seg - 1) / seg; };
  const p = V3(), q = V3(), o = V3();
  for (let i = 0; i < P.count; i++) { p.set(map(P.getX(i), hs[0]), map(P.getY(i), hs[1]), map(P.getZ(i), hs[2])); q.set(clamp(p.x, -(hs[0] - r), hs[0] - r), clamp(p.y, -(hs[1] - r), hs[1] - r), clamp(p.z, -(hs[2] - r), hs[2] - r)); o.subVectors(p, q);
    const L = o.length(); if (L > 1e-7) { o.divideScalar(L); p.copy(q).addScaledVector(o, r); N.setXYZ(i, o.x, o.y, o.z); } P.setXYZ(i, p.x, p.y, p.z); }
  if (uv === 'planar') { const U = g.attributes.uv, per = (n + 1) * (n + 1), D = { x: w, y: h, z: d };
    // BoxGeometry's faces in order (+x, -x, +y, -y, +z, -z): which axes carry u and v, and their directions
    const F = [['z', 'y', -1, -1], ['z', 'y', 1, -1], ['x', 'z', 1, 1], ['x', 'z', 1, -1], ['x', 'y', 1, -1], ['x', 'y', -1, -1]];
    for (let i = 0; i < P.count; i++) { const [a, b, da, db] = F[Math.min(5, Math.floor(i / per))], p = { x: P.getX(i), y: P.getY(i), z: P.getZ(i) };
      U.setXY(i, (p[a] * da + D[a] / 2) / D[a], 1 - (p[b] * db + D[b] / 2) / D[b]); }
    U.needsUpdate = true; }
  P.needsUpdate = N.needsUpdate = true; g.computeBoundingBox(); g.computeBoundingSphere(); return g;
}
// a rounded-rect shape (for slabs, cards, tiles)
export function rrShape(w, h, r) { const s = new THREE.Shape(), x = -w / 2, y = -h / 2; r = Math.min(r, w / 2, h / 2); s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; }
// a slab (card, tile, plaque blank): w x h, depth d, corner radius r, bevel b. Centred, faces +z / -z.
// Groups: 0 = front + back faces (UV 0..1 across the face, back mirrored so a print reads right), 1 = the sides.
export function slab(w, h, d, r = .01, b = .002, curveSeg = 8) {
  const g = new THREE.ExtrudeGeometry(rrShape(w - 2 * b, h - 2 * b, Math.max(r - b, 0)), { depth: d - 2 * b, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: curveSeg }); g.translate(0, 0, -(d - 2 * b) / 2);
  const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv; for (let i = 0; i < P.count; i++) { const nz = N.getZ(i); U.setXY(i, (nz < 0 ? -P.getX(i) : P.getX(i)) / w + .5, P.getY(i) / h + .5); }
  U.needsUpdate = true; return g;
}
// lathe from a 2D profile [[radius, y], ...] (bottom to top), smooth normals
export function lathe(profile, seg = 96) { const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-5), y)), seg); g.computeVertexNormals(); return g; }
// bend any geometry in object space: fn(v) moves the Vector3 v in place. Normals follow exactly (inverse transpose of
// the numerical Jacobian at each vertex), so rounded edges and hard edges stay as they were. Returns geo.
export function warp(geo, fn, eps = 1e-4) {
  const P = geo.attributes.position, N = geo.attributes.normal, p = V3(), q = V3(), a = V3(), b = V3(), c = V3(), n = V3(), J = new THREE.Matrix3();
  const at = (x, y, z, o) => { o.set(x, y, z); fn(o); return o; };
  for (let i = 0; i < P.count; i++) { p.fromBufferAttribute(P, i);
    if (N) { at(p.x, p.y, p.z, q); at(p.x + eps, p.y, p.z, a).sub(q).divideScalar(eps); at(p.x, p.y + eps, p.z, b).sub(q).divideScalar(eps); at(p.x, p.y, p.z + eps, c).sub(q).divideScalar(eps);
      J.set(a.x, b.x, c.x, a.y, b.y, c.y, a.z, b.z, c.z); if (Math.abs(J.determinant()) > 1e-12) { J.invert().transpose(); n.fromBufferAttribute(N, i).applyMatrix3(J).normalize(); N.setXYZ(i, n.x, n.y, n.z); } }
    fn(p); P.setXYZ(i, p.x, p.y, p.z); }
  P.needsUpdate = true; if (N) N.needsUpdate = true; geo.computeBoundingBox(); geo.computeBoundingSphere(); return geo;
}
// folded paper, card or sheet metal: a flat-faceted mesh (an origami crane, a folded card) gets soft creases. Every fold edge
// (two faces meeting at more than `angle` degrees) is rounded over `radius` metres: the faces are split finer near the folds
// (edges no longer than `maxEdge`, default radius / 1.5) and the normals blend across the fold, so a fold catches a thin soft
// highlight instead of a hard facet line. Writes the attribute aCrease (+1 on a mountain fold seen from the front face, -1 on a
// valley, 0 away from folds) that M.paper reads for its crease line. Returns a new non-indexed geometry (uv kept).
export function creased(geo, { angle = 8, radius = .0018, maxEdge = null, maxTris = 400000 } = {}) {
  const g0 = geo.index ? geo.toNonIndexed() : geo.clone(), P = g0.attributes.position, UV = g0.attributes.uv, nT = P.count / 3, q = 1e5;
  const key = (x, y, z) => `${Math.round(x * q)},${Math.round(y * q)},${Math.round(z * q)}`;
  const tri = i => [0, 1, 2].map(k => V3().fromBufferAttribute(P, 3 * i + k)), fn = [], cen = [];
  for (let i = 0; i < nT; i++) { const [a, b, c] = tri(i); fn.push(V3().subVectors(b, a).cross(V3().subVectors(c, a)).normalize()); cen.push(a.clone().add(b).add(c).divideScalar(3)); }
  // fold edges: shared by exactly two faces whose normals differ by more than `angle`
  const E = new Map(); for (let i = 0; i < nT; i++) for (let k = 0; k < 3; k++) { const a = V3().fromBufferAttribute(P, 3 * i + k), b = V3().fromBufferAttribute(P, 3 * i + (k + 1) % 3), ka = key(a.x, a.y, a.z), kb = key(b.x, b.y, b.z), ek = ka < kb ? ka + '|' + kb : kb + '|' + ka;
    if (!E.has(ek)) E.set(ek, { a, b, t: [] }); E.get(ek).t.push(i); }
  const cosA = Math.cos(angle * DEG), folds = Array.from({ length: nT }, () => []);
  for (const e of E.values()) { if (e.t.length !== 2) continue; const [i, j] = e.t; if (fn[i].dot(fn[j]) > cosA) continue;
    const mid = e.a.clone().add(e.b).multiplyScalar(.5), sgn = fn[i].dot(V3().subVectors(cen[j], mid)) < 0 ? 1 : -1;   // the other face bends away from the front: a mountain
    folds[i].push({ a: e.a, b: e.b, other: fn[j], sgn }); folds[j].push({ a: e.a, b: e.b, other: fn[i], sgn }); }
  // split faces near folds finer (4-way midpoint splits), carry uv
  const me = maxEdge ?? radius / 1.5, out = [], ouv = [], src = [];
  const split = (v, u, i, depth) => { const L = Math.max(v[0].distanceTo(v[1]), v[1].distanceTo(v[2]), v[2].distanceTo(v[0]));
    const near = folds[i].length > 0 && (depth < 1 || folds[i].some(f => Math.min(...v.map(p => segDist(p, f.a, f.b))) < radius + L));
    if (!near || L <= me || depth > 9 || out.length / 9 > maxTris) { out.push(...v.flatMap(p => [p.x, p.y, p.z])); if (u) ouv.push(...u.flatMap(w => [w.x, w.y])); src.push(i); return; }
    const m = [0, 1, 2].map(k => v[k].clone().add(v[(k + 1) % 3]).multiplyScalar(.5)), mu = u ? [0, 1, 2].map(k => u[k].clone().add(u[(k + 1) % 3]).multiplyScalar(.5)) : null;
    const T = [[v[0], m[0], m[2]], [m[0], v[1], m[1]], [m[2], m[1], v[2]], [m[0], m[1], m[2]]], TU = u ? [[u[0], mu[0], mu[2]], [mu[0], u[1], mu[1]], [mu[2], mu[1], u[2]], [mu[0], mu[1], mu[2]]] : [null, null, null, null];
    for (let k = 0; k < 4; k++) split(T[k], TU[k], i, depth + 1); };
  for (let i = 0; i < nT; i++) split(tri(i), UV ? [0, 1, 2].map(k => new THREE.Vector2().fromBufferAttribute(UV, 3 * i + k)) : null, i, 0);
  const nV = out.length / 3, nor = new Float32Array(nV * 3), cr = new Float32Array(nV), p = V3(), n = V3();
  for (let v = 0; v < nV; v++) { const i = src[Math.floor(v / 3)]; p.set(out[3 * v], out[3 * v + 1], out[3 * v + 2]); n.copy(fn[i]); let c = 0;
    for (const f of folds[i]) { const d = segDist(p, f.a, f.b); if (d >= radius) continue; const w = 1 - sst(0, radius, d); n.addScaledVector(V3().addVectors(fn[i], f.other).normalize().sub(fn[i]), w); if (w > Math.abs(c)) c = w * f.sgn; }
    n.normalize(); nor.set([n.x, n.y, n.z], 3 * v); cr[v] = c; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('aCrease', new THREE.BufferAttribute(cr, 1));
  if (UV) g.setAttribute('uv', new THREE.Float32BufferAttribute(ouv, 2)); g.computeBoundingBox(); g.computeBoundingSphere(); return g;
}
function segDist(p, a, b) { const ab = V3().subVectors(b, a), t = clamp(V3().subVectors(p, a).dot(ab) / Math.max(ab.lengthSq(), 1e-18)); return p.distanceTo(V3().copy(a).addScaledVector(ab, t)); }
const _AX = { x: 'x', y: 'y', z: 'z' };
// shear: p[along] += k * p[by]. A wedge-shaped case (taller at the back): shear(roundedBox(...), { along: 'y', by: 'z', k: -.12 })
export function shear(geo, { along = 'y', by = 'z', k = .1 } = {}) { const A = _AX[along], B = _AX[by]; return warp(geo, v => { v[A] += k * v[B]; }); }
// taper: the `scale` axes shrink or grow linearly from `from` at the lowest point to `to` at the highest along `axis`
// (a bottle neck, a tapered leg, a case narrower at the top): taper(g, { axis: 'y', from: 1, to: .85, scale: 'xz' })
export function taper(geo, { axis = 'y', from = 1, to = .85, scale = 'xz' } = {}) { geo.computeBoundingBox(); const A = _AX[axis], lo = geo.boundingBox.min[A], hi = geo.boundingBox.max[A], ax = [...scale].map(c => _AX[c]);
  return warp(geo, v => { const s = lerp(from, to, (v[A] - lo) / (hi - lo || 1)); for (const c of ax) v[c] *= s; }); }
// a flat ring (a dial, a bezel, a coin face) in the XY plane facing +z with polar UVs: u runs clockwise from 12 o'clock
// (0..1 = one turn), v from the inner edge (0) to the outer edge (1). Text drawn normally on a canvas (wide, short) reads
// clockwise round the ring with the tops of the letters outwards. Use it as a cap on a lathe or a cylinder.
export function ringFace(rin, rout, seg = 192, rings = 4) {
  const pos = [], nor = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) for (let j = 0; j <= rings; j++) { const u = i / seg, v = j / rings, th = PI / 2 - u * TAU, r = lerp(rin, rout, v);
    pos.push(r * Math.cos(th), r * Math.sin(th), 0); nor.push(0, 0, 1); uv.push(u, v); }
  const id = (i, j) => i * (rings + 1) + j;
  for (let i = 0; i < seg; i++) for (let j = 0; j < rings; j++) { const a = id(i, j), b = id(i + 1, j), c = id(i + 1, j + 1), d = id(i, j + 1); idx.push(a, b, c, a, c, d); }
  const g = new THREE.BufferGeometry(); g.setIndex(idx); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeBoundingBox(); g.computeBoundingSphere(); return g;
}

// ============================================================ shaders (accumulate, bloom, output)
const VQ = 'varying vec2 vU; void main(){ vU = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const ADD_F = `precision highp float; varying vec2 vU;
uniform sampler2D uTex, uDep; uniform float uW, uCo, uFo, uPh, uNear, uFar, uMaxR; uniform vec2 uPx; uniform int uDof;
float lz(float d){ float z = d * 2. - 1.; return 2. * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
float coc(float z){ return min(uCo * abs(1. / max(z, .01) - 1. / uFo), uMaxR); }
void main(){ vec3 c = min(texture2D(uTex, vU).rgb, vec3(48.)); vec3 s = c;
  if (uDof == 1) { float z0 = lz(texture2D(uDep, vU).r), r = coc(z0), w = 1.; if (r > .35) { float a0 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2831853 + uPh;
      for (int i = 0; i < 12; i++) { float q = sqrt((float(i) + .5) / 12.) * max(r, 1.5), a = a0 + float(i) * 2.39996; vec2 uv = vU + q * vec2(cos(a), sin(a)) * uPx; float zt = lz(texture2D(uDep, uv).r), rt = coc(zt);
        float k = zt < z0 - .02 ? smoothstep(q - 1., q + .5, rt) : smoothstep(q - 1., q + .5, r); s += min(texture2D(uTex, uv).rgb, vec3(48.)) * k; w += k; } s /= w; } }
  gl_FragColor = vec4(s * uW, uW); }`;
const DN_F = 'precision highp float; varying vec2 vU; uniform sampler2D uTex; uniform vec2 uPx; uniform float uTh; vec3 g(vec2 o){ vec3 c = texture2D(uTex, vU + o * uPx).rgb; if (uTh > 0.) { float m = max(c.r, max(c.g, c.b)); c *= smoothstep(uTh, uTh * 1.9, m); c = min(c, vec3(6.)); } return c; } void main(){ vec3 s = g(vec2(0.)) * 4.; s += g(vec2(1., 1.)) + g(vec2(-1., 1.)) + g(vec2(1., -1.)) + g(vec2(-1., -1.)); gl_FragColor = vec4(s / 8., 1.); }';
const UP_F = 'precision highp float; varying vec2 vU; uniform sampler2D uTex, uAdd; uniform vec2 uPx; void main(){ vec3 s = vec3(0.); for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) s += texture2D(uTex, vU + vec2(float(i), float(j)) * uPx).rgb * (i == 0 ? 2. : 1.) * (j == 0 ? 2. : 1.); gl_FragColor = vec4(s / 16. * .9 + texture2D(uAdd, vU).rgb, 1.); }';
const OUT_F = `precision highp float; varying vec2 vU;
uniform sampler2D uTex, uBl, uOv; uniform float uBk, uF, uEx, uVig, uGr, uSat, uOvOn; uniform int uTone; uniform vec2 uRes;
float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 soft(vec3 c){ const float k = .70; vec3 x = max(c - k, 0.) / (1. - k); return mix(c, k + (1. - k) * (1. - exp(-x * .85)), step(k, c)); }
vec3 aces(vec3 x){ x *= .6; return clamp(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0., 1.); }
vec3 agxC(vec3 x){ vec3 x2 = x * x, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + .4298 * x2 + .1191 * x - .00232; }
vec3 agx(vec3 v){ const mat3 m = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104);
  const mat3 mi = mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116);
  const float lo = -12.47393, hi = 4.026069; v = m * max(v, 1e-10); v = clamp(log2(v), lo, hi); v = (v - lo) / (hi - lo); v = agxC(v); v = mi * v; return pow(max(v, 0.), vec3(2.2)); }
vec3 toS(vec3 c){ c = max(c, 0.); return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }
void main(){ vec3 c = texture2D(uTex, vU).rgb * uEx; c += texture2D(uBl, vU).rgb * uBk * uEx;
  vec2 q = (vU - .5) * vec2(uRes.x / uRes.y, 1.) * 1.2; c *= 1. - uVig * smoothstep(.35, 1.05, length(q));
  float L = dot(c, vec3(.2126, .7152, .0722)); c = max(mix(vec3(L), c, uSat), 0.);
  if (uTone == 1) c = soft(c); else if (uTone == 2) c = agx(c); else if (uTone == 3) c = aces(c);
  vec3 s = toS(c); if (uOvOn > .5) { vec4 ov = texture2D(uOv, vU); s = s * (1. - ov.a) + ov.rgb; }
  float g = h(gl_FragCoord.xy + fract(uF * .618) * 917.) + h(gl_FragCoord.xy * 1.3 + fract(uF * .381) * 613.) - 1.; s += g * uGr; gl_FragColor = vec4(s, 1.); }`;

// shared uniforms for stochastic effects (glass shadows): uGlSeed changes every subframe, uGlK = the subframe index, uGlN = subframes
export const GLINT_U = { uGlSeed: { value: 0 }, uGlK: { value: 0 }, uGlN: { value: 1 } };
// a shadow-pass material that blocks only `opacity` of the light. With 4+ subframes the whole object casts in that share of the
// subframes (stratified, the same ones every frame): the accumulated shadow is a smooth partial shadow with the light's own
// softness, no dot screen even under a hard sun. Below 4 subframes (previews) it falls back to a screen-space dither.
export function stochasticDepth(opacity = .3, { distance = false } = {}) {
  const m = distance ? new THREE.MeshDistanceMaterial() : new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.userData.op = { value: clamp(opacity) };
  m.onBeforeCompile = s => { s.uniforms.uGlSeed = GLINT_U.uGlSeed; s.uniforms.uGlK = GLINT_U.uGlK; s.uniforms.uGlN = GLINT_U.uGlN; s.uniforms.uGlOp = m.userData.op;
    s.fragmentShader = 'uniform float uGlSeed, uGlOp, uGlK, uGlN;\n' + s.fragmentShader.replace(/void main\(\) \{/, `void main() {
  if (uGlN >= 3.5) { if (fract((uGlK + .5) * .6180339887 + .13) >= uGlOp) discard; }
  else if (fract(52.9829189 * fract(dot(gl_FragCoord.xy + uGlSeed * vec2(5.588, 2.317), vec2(.06711056, .00583715)))) >= uGlOp) discard;`); };
  m.customProgramCacheKey = () => 'glintStochastic2' + (distance ? 'D' : 'R'); return m;
}

// ============================================================ the film
const RES_SCALE = { half: .5, '1x': 1, '1.5x': 1.5, '2x': 2 };
export async function createFilm(opts = {}) {
  const cfg = opts.config || await (await fetch(opts.configUrl || './film.json', { cache: 'no-store' })).json();
  const QS = new URLSearchParams(location.search), RES = QS.get('res') || '1x', S = RES_SCALE[RES] ?? (parseFloat(RES) || 1);
  const W1 = cfg.width || 1440, H1 = cfg.height || 1800, FPS = cfg.fps || 60, NF = cfg.frames || Math.round((cfg.seconds || 8) * FPS), LEN = NF / FPS;
  const W = Math.round(W1 * S), H = Math.round(H1 * S), LOOP = !!cfg.loop, SHUTTER = cfg.shutter ?? .5;
  window.addEventListener('error', e => { window.__ERR = String(e.message); });
  window.__GLINT_STAGE = 'createFilm: loading film.json and the renderer';

  const canvas = opts.canvas || (() => { const c = document.createElement('canvas'); c.style.cssText = `display:block;margin:auto;max-width:100vw;max-height:100vh;aspect-ratio:${W1}/${H1};height:100vh`; document.body.style.cssText = 'margin:0;background:#0b0c0e;overflow:hidden'; document.body.appendChild(c); return c; })();
  canvas.width = W; canvas.height = H;
  const R = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance', stencil: false });
  R.setPixelRatio(1); R.setSize(W, H, false); R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.toneMapping = THREE.NoToneMapping; R.autoClear = false;
  const gl = R.getContext(); const dbg = gl.getExtension('WEBGL_debug_renderer_info'); const RENDERER = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  const scene = new THREE.Scene(); const cam = new THREE.PerspectiveCamera(); cam.matrixAutoUpdate = false; cam.matrixWorldAutoUpdate = false;

  // ---- render targets
  const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
  const dTex = new THREE.DepthTexture(W, H, THREE.FloatType); dTex.minFilter = dTex.magFilter = THREE.NearestFilter;
  const rtDT = rt(W, H, { depthBuffer: true, depthTexture: dTex }), rtMS = rt(W, H, { depthBuffer: true, samples: 4 }), rtAcc = rt(W, H, { type: THREE.FloatType });
  const qS = new THREE.Scene(), qC = new THREE.Camera(), qM = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); qM.frustumCulled = false; qS.add(qM);
  const fsM = (frag, u, o = {}) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: VQ, fragmentShader: frag, depthTest: false, depthWrite: false, ...o });
  const pass = (m, target) => { qM.material = m; R.setRenderTarget(target); R.render(qS, qC); };
  const addU = { uTex: { value: null }, uDep: { value: dTex }, uW: { value: 1 }, uCo: { value: 0 }, uFo: { value: 3 }, uPh: { value: 0 }, uNear: { value: .02 }, uFar: { value: 200 }, uMaxR: { value: 24 * S }, uPx: { value: new THREE.Vector2(1 / W, 1 / H) }, uDof: { value: 0 } };
  const addM = fsM(ADD_F, addU, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, transparent: true });
  const NB = 5, rtB = [], rtU = []; for (let i = 0, w = W >> 1, h = H >> 1; i < NB; i++, w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)) { rtB.push(rt(w, h)); rtU.push(rt(w, h)); }
  const dnU = { uTex: { value: null }, uPx: { value: new THREE.Vector2() }, uTh: { value: 0 } }, dnM = fsM(DN_F, dnU);
  const upU = { uTex: { value: null }, uAdd: { value: null }, uPx: { value: new THREE.Vector2() } }, upM = fsM(UP_F, upU);
  const ovC = mkC(W, H), ovX = ovC.getContext('2d'), ovT = new THREE.CanvasTexture(ovC); ovT.colorSpace = THREE.NoColorSpace; ovT.premultiplyAlpha = true; ovT.generateMipmaps = false; ovT.minFilter = THREE.LinearFilter;
  const TONES = { none: 0, soft: 1, agx: 2, aces: 3 };
  const outU = { uTex: { value: rtAcc.texture }, uBl: { value: null }, uOv: { value: ovT }, uBk: { value: .04 }, uF: { value: 0 }, uEx: { value: 1 }, uVig: { value: .14 }, uGr: { value: .010 }, uSat: { value: 1 }, uOvOn: { value: 0 }, uTone: { value: 1 }, uRes: { value: new THREE.Vector2(W, H) } };
  const outM = fsM(OUT_F, outU);

  window.__GLINT_STAGE = 'createFilm done: building the scene (await F.start() not reached yet)';
  const F = {
    THREE, cfg, W1, H1, W, H, S, RES, FPS, NF, LEN, LOOP, SHUTTER, renderer: R, scene, gl, cam, RENDERER,
    near: .02, far: 200, events: [], conflicts: [], look: { exposure: 1, tone: 'soft', bloom: .04, bloomThreshold: .95, vignette: .14, grain: .010, saturation: 1 },
    _anim: [], _post: [], _cam: () => ({ target: [0, 0, 0], dist: 3, mm: 50 }), _overlay: null, _checks: [], _soft: [], _seen: new Set(), envIntensity: 1,
    // pose the world from t (called once per subframe, in order of registration)
    animate(fn) { this._anim.push(fn); return this; },
    // run after the user's poses (helpers such as contact shadows that follow an object)
    afterPose(fn) { this._post.push(fn); return this; },
    camera(fn) { this._cam = typeof fn === 'function' ? fn : () => fn; return this; },
    overlay(fn) { this._overlay = fn; outU.uOvOn.value = fn ? 1 : 0; return this; },
    setLook(o) { Object.assign(this.look, o); return this; },
    // a sound cue at t seconds (kind: the sound library's event kinds). Cue from the same timeline numbers as the picture.
    // t < 0 (before frame 0) or t > LEN is dropped with a console warning; in a loop it wraps round instead.
    cue(t, kind, o = {}) { t = +t; if (!Number.isFinite(t)) { console.warn(`glint: cue ${kind} has no valid time (dropped)`); return this; }
      for (const [k, v] of Object.entries(o)) if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) { console.warn(`glint: cue ${kind} at ${t.toFixed(3)} s has ${k} = ${v} (field dropped; check the array or maths that made it)`); o = { ...o }; delete o[k]; }
      if (LOOP) t = mod(t, LEN); else if (t < 0 || t > LEN) { console.warn(`glint: cue ${kind} at ${t.toFixed(3)} s is outside the film 0..${LEN.toFixed(2)} s (dropped)`); return this; }
      this.events.push({ t: +t.toFixed(4), kind, ...o }); return this; },
    // cast and receive shadows on every mesh under obj
    shadow(obj, cast = true, receive = true) { obj.traverse(o => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; } }); return obj; },
    // a light that moves over a disc each subframe -> soft shadows (radius in metres at the light).
    // The ENV setups already make their key soft: calling it again on the same light only changes the radius.
    softLight(light, radius) { const i = this._soft.findIndex(s => s[0] === light); if (i >= 0) { console.warn(`glint: softLight called twice on ${light.name || light.type}: radius set to ${radius} (the ENV setups already make their lights soft)`); this._soft[i][1] = radius; } else this._soft.push([light, radius]); return this; },
    // ---- clearance registry (CONFLICTS): checked at the main time of every rendered frame
    // shape 'sphere' (default): bounding spheres; 'box': world-space boxes round every visible mesh under each object (children
    // included). Objects that sit INSIDE each other on purpose (a cup in a cup, a lid on a jar) need keepNested instead.
    keepApart(a, b, { gap = 0, name, ra, rb, shape = 'sphere' } = {}) { this._checks.push({ name: name || `${a.name || 'a'}~${b.name || 'b'}`, fn: () => {
      if (shape === 'box') { const A = boxOf(a), B = boxOf(b); if (A.isEmpty() || B.isEmpty()) return null; const s = [B.min.x - A.max.x, A.min.x - B.max.x, B.min.y - A.max.y, A.min.y - B.max.y, B.min.z - A.max.z, A.min.z - B.max.z];
        const sep = s.filter(x => x > 0), d = sep.length ? Math.hypot(...sep) : Math.max(...s); return d < gap ? `box gap ${d.toFixed(4)} < ${gap}` : null; }
      const A = sphereOf(a, ra), B = sphereOf(b, rb), d = A.center.distanceTo(B.center) - A.radius - B.radius; return d < gap ? `gap ${d.toFixed(4)} < ${gap}` : null; } }); return this; },
    // inner sits inside (or is lowered into) outer, a vessel made by M.vessel or M.vesselGeometry (round sections; others are
    // treated as round). Every sampled point of inner that is within outer's footprint must stay `gap` inside the cavity wall
    // and above the cavity floor; points above the rim or outside the outer wall are free.
    keepNested(inner, outer, { gap = .0005, name, samples = 1500 } = {}) { const vm = vesselOf(outer); if (!vm) throw new Error('keepNested: outer has no vessel profile (build it with M.vessel or M.vesselGeometry)');
      const { mesh, prof } = vm; this._checks.push({ name: name || `${inner.name || 'inner'} in ${outer.name || 'outer'}`, fn: () => {
        inner.updateWorldMatrix(true, true); mesh.updateWorldMatrix(true, false); const inv = mesh.matrixWorld.clone().invert(), sc = new THREE.Vector3().setFromMatrixScale(mesh.matrixWorld).x; let worst = null;
        inner.traverse(c => { if (!c.isMesh || !c.visible || worst) return; const Pp = c.geometry.attributes.position, st = Math.max(1, Math.floor(Pp.count / samples));
          for (let i = 0; i < Pp.count; i += st) { _v.fromBufferAttribute(Pp, i).applyMatrix4(c.matrixWorld).applyMatrix4(inv); const r = Math.hypot(_v.x, _v.z), y = _v.y, ro = profR(prof.outer, y);
            if (y < prof.y0 - gap / sc || y > prof.y1 || r > ro + gap / sc) continue;   // below, above the rim or beside it
            const ri = y >= prof.yb ? profR(prof.inner, y) : 0; if (r > ri - gap / sc || y < prof.yb + gap / sc) { worst = `point ${(_v.x * sc).toFixed(3)},${(y * sc).toFixed(3)},${(_v.z * sc).toFixed(3)} touches the wall or floor (r ${(r * sc * 1000).toFixed(1)} mm, cavity ${(ri * sc * 1000).toFixed(1)} mm)`; return; } } });
        return worst; } }); return this; },
    keepAbove(obj, y = 0, { name, tol = .0005 } = {}) { this._checks.push({ name: name || `${obj.name || 'object'} above ${y}`, fn: () => { const m = lowestY(obj); return m < y - tol ? `lowest point ${m.toFixed(4)} < ${y}` : null; } }); return this; },
    // custom check: fn(t) returns a message string when something is wrong, else null
    addCheck(name, fn) { this._checks.push({ name, fn }); return this; },
    t2f: t => Math.round(t * FPS), f2t: f => f / FPS,
    // periodic cameras for loops (see orbitLoop / loopPath): the length of the film is filled in
    orbitLoop(o = {}) { return orbitLoop({ L: LEN, ...o }); }, loopPath(keys) { return loopPath(keys, LEN); },
    // world point -> output pixel [x, y, depth] for the camera at time t (labels that follow objects in the overlay)
    project(p, t) { const C = camSolve(this._cam(t, this), W1, H1), v = V3(p[0] ?? p.x, p[1] ?? p.y, p[2] ?? p.z).sub(C.e), z = v.dot(C.f); return [W1 / 2 + C.sx + C.F * v.dot(C.r) / z, H1 / 2 - C.sy - C.F * v.dot(C.u) / z, z]; },
  };

  // ---- clearance helpers
  const _v = V3();
  const sphereOf = (o, r) => { o.updateWorldMatrix(true, true); const s = new THREE.Sphere(); if (o.isMesh && o.geometry && !o.children.some(c => c.isMesh)) { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); s.copy(o.geometry.boundingSphere).applyMatrix4(o.matrixWorld); } else new THREE.Box3().setFromObject(o, true).getBoundingSphere(s); if (r) s.radius = r; return s; };
  const boxOf = o => { o.updateWorldMatrix(true, true); const b = new THREE.Box3(); o.traverse(c => { if (c.isMesh && c.visible) b.union(new THREE.Box3().setFromObject(c, true)); }); return b; };
  const vesselOf = o => { let r = null; o.traverse(c => { if (!r && c.isMesh && c.geometry?.userData?.vessel) r = { mesh: c, prof: c.geometry.userData.vessel }; }); return r; };
  const profR = (pl, y) => { let r = 0; for (let i = 1; i < pl.length; i++) { const A = pl[i - 1], B = pl[i], lo = Math.min(A[1], B[1]), hi = Math.max(A[1], B[1]); if (y < lo || y > hi) continue; const t = hi - lo < 1e-9 ? 1 : (y - A[1]) / (B[1] - A[1]); r = Math.max(r, A[0] + (B[0] - A[0]) * t); } return r; };
  const lowestY = o => { o.updateWorldMatrix(true, true); let m = Infinity; o.traverse(c => { if (!c.isMesh || !c.visible) return; const P = c.geometry.attributes.position, st = Math.max(1, Math.floor(P.count / 3000)); for (let i = 0; i < P.count; i += st) { _v.fromBufferAttribute(P, i).applyMatrix4(c.matrixWorld); if (_v.y < m) m = _v.y; } }); return m; };
  const runChecks = t => { const f = Math.round(t * FPS); for (const c of F._checks) { let msg = null; try { msg = c.fn(t); } catch (e) { msg = 'check error ' + e; } if (msg) { const key = c.name + '@' + f; if (!F._seen.has(key) && F.conflicts.length < 2000) { F._seen.add(key); F.conflicts.push({ t: +t.toFixed(4), f, name: c.name, msg }); } } } };

  // ---- one subframe pose
  const pose = ts => { for (const fn of F._anim) fn(ts, F); for (const fn of F._post) fn(ts, F); scene.updateMatrixWorld(true); };
  const _e = V3();
  function setCam(C, jx, jy, lx, ly) { _e.copy(C.e).addScaledVector(C.r, lx).addScaledVector(C.u, ly);
    cam.matrixWorld.set(C.r.x, C.u.x, -C.f.x, _e.x, C.r.y, C.u.y, -C.f.y, _e.y, C.r.z, C.u.z, -C.f.z, _e.z, 0, 0, 0, 1); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); cam.position.copy(_e);
    const n = F.near, f = F.far, a = 2 * C.F / W1, b = 2 * C.F / H1, ox = jx * 2 / W + (lx * C.F / C.fo + C.sx) * 2 / W1, oy = jy * 2 / H + (ly * C.F / C.fo + C.sy) * 2 / H1;
    cam.projectionMatrix.set(a, 0, -ox, 0, 0, b, -oy, 0, 0, 0, -(f + n) / (f - n), -2 * f * n / (f - n), 0, 0, -1, 0); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); cam.near = n; cam.far = f; }
  const wrapT = t => LOOP ? mod(t, LEN) : clamp(t, 0, LEN);
  const coprime = n => { for (const p of [5, 7, 11, 13, 3]) { let a = p, b = n; while (b) [a, b] = [b, a % b]; if (a === 1) return p; } return 1; };
  const _lp = [], _ld = V3(), _lr = V3(), _lu = V3();
  const jitterLights = (k, n) => { _lp.length = 0; if (n === 1) return; const rr_ = Math.sqrt(halton(k + 1, 11)), aa = TAU * halton(k + 1, 13);
    for (const [L, rad] of F._soft) { _lp.push(L.position.clone()); const tgt = L.target ? L.target.getWorldPosition(V3()) : V3(); _ld.subVectors(L.position, tgt).normalize(); basis(_ld, _lr, _lu); L.position.addScaledVector(_lr, rad * rr_ * Math.cos(aa)).addScaledVector(_lu, rad * rr_ * Math.sin(aa)); L.updateMatrixWorld(); } };
  const restoreLights = () => { for (let i = F._soft.length - 1; i >= 0; i--) { const L = F._soft[i][0]; if (_lp[i]) { L.position.copy(_lp[i]); L.updateMatrixWorld(); } } };

  function renderAt(t, n = 1) {
    const t0 = performance.now(); n = Math.max(1, Math.round(n)); t = LOOP ? mod(t, LEN) : clamp(t, 0, LEN);
    pose(t); runChecks(t);
    if (F._overlay) { ovX.setTransform(1, 0, 0, 1, 0, 0); ovX.clearRect(0, 0, W, H); ovX.setTransform(S, 0, 0, S, 0, 0); F._overlay(ovX, t, F); ovT.needsUpdate = true; }
    const L = F.look; R.setClearColor(0x000000, 1); R.setRenderTarget(rtAcc); R.clear(true, false, false);
    const useDT = n >= 4, target = useDT ? rtDT : rtMS, step = coprime(n);
    for (let k = 0; k < n; k++) {
      const ki = (k * step) % n, ts = n === 1 ? t : wrapT(t + ((ki + .5) / n - .5) * SHUTTER / FPS);
      GLINT_U.uGlSeed.value = (k + 1) * 1.618 + fract(t * 7.31) * 37; GLINT_U.uGlK.value = ki; GLINT_U.uGlN.value = n;
      if (n > 1 || k > 0) pose(ts);
      const C = camSolve(F._cam(ts, F), W1, H1); jitterLights(k, n);
      if (n === 1) setCam(C, 0, 0, 0, 0); else { const la = C.A * Math.sqrt(halton(k + 1, 5)), lb = TAU * halton(k + 1, 7); setCam(C, halton(k + 1, 2) - .5, halton(k + 1, 3) - .5, la * Math.cos(lb), la * Math.sin(lb)); }
      R.setRenderTarget(target); R.clear(true, true, false); R.render(scene, cam); restoreLights();
      addU.uTex.value = target.texture; addU.uW.value = 1 / n; addU.uDof.value = useDT && C.A > 0 ? 1 : 0; addU.uCo.value = C.A * C.F * S * 1.25 / Math.sqrt(n); addU.uFo.value = C.fo; addU.uPh.value = k * 1.7; addU.uNear.value = F.near; addU.uFar.value = F.far;
      pass(addM, rtAcc);
    }
    let src = rtAcc.texture, sw = W, sh = H; for (let i = 0; i < NB; i++) { dnU.uTex.value = src; dnU.uPx.value.set(1 / sw, 1 / sh); dnU.uTh.value = i ? 0 : L.bloomThreshold; pass(dnM, rtB[i]); src = rtB[i].texture; sw = rtB[i].width; sh = rtB[i].height; }
    let up = rtB[NB - 1]; for (let i = NB - 2; i >= 0; i--) { upU.uTex.value = up.texture; upU.uAdd.value = rtB[i].texture; upU.uPx.value.set(1 / up.width, 1 / up.height); pass(upM, rtU[i]); up = rtU[i]; }
    outU.uBl.value = up.texture; outU.uBk.value = L.bloom; outU.uEx.value = L.exposure; outU.uVig.value = L.vignette; outU.uGr.value = L.grain; outU.uSat.value = L.saturation; outU.uTone.value = TONES[L.tone] ?? 1; outU.uF.value = Math.round(t * FPS);
    pass(outM, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, _px1); return { ms: Math.round(performance.now() - t0) };   // a 1-pixel read waits for the GPU (so timings are real)
  }
  const _px1 = new Uint8Array(4);
  const renderFrame = (f, n = 1) => renderAt(f / FPS, n);
  function grab() { const px = new Uint8Array(W * H * 4); R.setRenderTarget(null); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); const rgb = new Uint8Array(W * H * 3);
    for (let y = 0; y < H; y++) { let s = (H - 1 - y) * W * 4, d = y * W * 3; for (let x = 0; x < W; x++) { rgb[d++] = px[s]; rgb[d++] = px[s + 1]; rgb[d++] = px[s + 2]; s += 4; } }
    let s = ''; const CH = 0x8000; for (let i = 0; i < rgb.length; i += CH) s += String.fromCharCode.apply(null, rgb.subarray(i, i + CH)); return btoa(s); }
  // fast path for the CLI: POST the raw RGB rows (bottom-up) to the local server
  async function grabTo(url) { const px = new Uint8Array(W * H * 4); R.setRenderTarget(null); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); const rgb = new Uint8Array(W * H * 3); for (let i = 0, j = 0; i < px.length; i += 4) { rgb[j++] = px[i]; rgb[j++] = px[i + 1]; rgb[j++] = px[i + 2]; }
    const r = await fetch(url, { method: 'POST', body: rgb, headers: { 'Content-Type': 'application/octet-stream' } }); return r.status; }
  // set the env map strength on every material (env.js calls it; call again after adding materials late)
  F.applyEnv = (k = F.envIntensity) => { F.envIntensity = k; scene.traverse(o => { if (!o.isMesh) return; for (const m of [].concat(o.material)) if (m && 'envMapIntensity' in m) m.envMapIntensity = k * (m.userData.envK ?? 1); }); };
  // glass and other see-through materials: partial shadows (material.userData.shadowOpacity) via a stochastic depth material
  const wireShadows = () => scene.traverse(o => { if (!o.isMesh) return; const m = [].concat(o.material)[0]; const op = m?.userData?.shadowOpacity; if (op !== undefined && op < 1 && !o.customDepthMaterial) { o.customDepthMaterial = stochasticDepth(op); o.customDistanceMaterial = stochasticDepth(op, { distance: true }); } });
  F.renderAt = renderAt; F.renderFrame = renderFrame; F.grab = grab; F.grabTo = grabTo;
  F.start = async () => {
    window.__GLINT_STAGE = 'F.start: waiting for fonts';
    F.applyEnv(); wireShadows(); F.events.sort((a, b) => a.t - b.t);
    await document.fonts.ready; window.__GLINT_STAGE = 'F.start: compiling shaders and the first frames'; pose(0); setCam(camSolve(F._cam(0, F), W1, H1), 0, 0, 0, 0); R.compile(scene, cam);
    renderAt(0, 1); renderAt(0, 4); F.conflicts.length = 0; F._seen.clear();
    window.FILM = F; window.renderAt = renderAt; window.renderFrame = renderFrame; window.grab = grab; window.grabTo = grabTo; window.EVENTS = F.events; window.CONFLICTS = F.conflicts;
    window.INFO = { renderer: RENDERER, W, H, W1, H1, FPS, NF, LEN, res: RES, loop: LOOP, shutter: SHUTTER, name: cfg.name || '' };
    renderAt(0, 1); window.READY = true; return F;
  };
  return F;
}
