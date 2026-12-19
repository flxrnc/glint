// Glint light setups. Each one adds real lights (soft, jittered shadows) and a procedural HDR environment for reflections,
// built in code as a float panorama (soft area lights with falloff, long strip lights, a dark surround, a gentle horizon), then
// prefiltered (PMREM) so metal and glass show smooth dark-to-bright reflections at every roughness. No image files.
//   ENV.studio(F, { mood: 'dark' })                 product shot: big key softbox, two strip lights behind, dark seamless sweep with a pool of light
//   ENV.studio(F, { mood: 'light' })                bright, airy gallery studio (cream sweep, large soft sources)
//   ENV.windowLight(F, { sun: { az: -70, el: 16 } }) low sun through a window: a soft long shadow, warm key, cool sky fill, mullions in reflections
//   ENV.night(F, { mood: 'warm' })                  dark room, one practical lamp, cold rim (mood 'cold': moonlight key)
//   ENV.sky(F, { sun: { el: 12 } })                 open sky dome + sun (golden hour when el is low)
//   ENV.hdr(F, spec)                                your own panorama (see makeHDR below)
//   ENV.haze(F, { density: .02 })                   subtle depth haze, keep it low: never milky
//   ENV.contactShadow(F, obj, { size: .3 })         soft dark pool under an object, follows it
//   ENV.caustic(F, obj, light, { on: 'wall' })      focused light a glass or liquid throws on a floor or wall (lens / ripple / prism / facets / yours)
//   ENV.lamp(F, { at, aim })                        a practical lamp in shot: a shade, a glowing bulb, its spot light aimed by one target
// Angles: az = degrees round to the right of the camera-facing +z axis, el = degrees above the horizon.
import * as THREE from 'three';
import { mkC, GLINT_U, roundedBox as roundedBoxG } from './glint.js';
import * as M from './materials.js';

const DEG = Math.PI / 180;
export const dirOf = (az, el) => new THREE.Vector3(Math.sin(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), Math.cos(az * DEG) * Math.cos(el * DEG));
const col = (c, k = 1) => new THREE.Color(c).multiplyScalar(k);
const V = a => new THREE.Vector3(...a);
const mapSizeFor = F => Math.min(4096, Math.max(1024, Math.round(2048 * F.S / 512) * 512));
// a low, wide card on the camera side in every environment: flat metal seen at a low angle reflects the horizon, and without a
// card there it turns brown or black (brass, gold, copper keep their warm hue)
const HORIZON_CARD = (k = .6, color = '#f1ebe2') => ({ az: 8, el: 7, w: 150, h: 16, k, color, soft: 7, falloff: .35 });
// a shadow camera that hugs the set: near / far round the target, bias and normal bias from the set size (no detached shadows)
function fitShadow(F, L, dist, scale) { L.castShadow = true; const n = mapSizeFor(F); L.shadow.mapSize.set(n, n); L.shadow.camera.near = Math.max(.02, dist - 3 * scale); L.shadow.camera.far = dist + 4 * scale;
  L.shadow.bias = -.00003; L.shadow.normalBias = .0012 * scale; L.shadow.camera.updateProjectionMatrix(); return L; }

// ============================================================ the procedural HDR panorama
// spec = { top, horizon, ground: [colour, strength] (the surround: sky / walls above, a soft band at the horizon, the floor below),
//          horizonWidth (deg), lights: [{ az, el, w, h (deg), k (strength), color, soft (edge blur, deg), shape: 'rect' | 'disc' | 'window',
//          falloff 0..1 (dimmer towards the edges, like a real softbox), panes [nx, ny], bar (mullion width, deg), roll (deg) }] }
const sEdge = x => .5 + .5 * Math.tanh(Math.max(-9, Math.min(9, x * 1.6)));
const box = (x, hw, s) => sEdge((x + hw) / s) - sEdge((x - hw) / s);
export function makeHDR(spec, W = 1024) {
  const H = W / 2, d = new Float32Array(W * H * 4), lin = c => new THREE.Color(c);
  const top = lin(spec.top?.[0] ?? '#000000').multiplyScalar(spec.top?.[1] ?? 0), hor = lin(spec.horizon?.[0] ?? '#000000').multiplyScalar(spec.horizon?.[1] ?? 0), gnd = lin(spec.ground?.[0] ?? '#000000').multiplyScalar(spec.ground?.[1] ?? 0);
  const hw = (spec.horizonWidth ?? 14) * DEG;
  const L = (spec.lights || []).map(l => { const c = dirOf(l.az, l.el), up = Math.abs(c.y) > .98 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0), r = new THREE.Vector3().crossVectors(up, c).normalize(), u = new THREE.Vector3().crossVectors(c, r);
    if (l.roll) { const a = l.roll * DEG, r0 = r.clone(); r.multiplyScalar(Math.cos(a)).addScaledVector(u, Math.sin(a)); u.multiplyScalar(Math.cos(a)).addScaledVector(r0, -Math.sin(a)); }
    return { ...l, c, r, u, col: lin(l.color || '#ffffff').multiplyScalar(l.k ?? 1), soft: l.soft ?? 2, falloff: l.falloff ?? .35 }; });
  const dir = new THREE.Vector3();
  for (let j = 0; j < H; j++) { const th = ((j + .5) / H - .5) * Math.PI, cy = Math.cos(th), sy = Math.sin(th);
    // surround: ground below, horizon band, top above (smooth)
    const tUp = Math.max(0, Math.min(1, sy / Math.sin(70 * DEG))), band = Math.exp(-Math.pow(th / hw, 2));
    const bg = sy >= 0 ? new THREE.Color().copy(hor).lerp(top, Math.pow(tUp, .6)) : new THREE.Color().copy(hor).lerp(gnd, Math.min(1, -th / (hw * 1.2)));
    bg.add(hor.clone().multiplyScalar(band * .35));
    for (let i = 0; i < W; i++) { const ph = ((i + .5) / W - .5) * 2 * Math.PI; dir.set(Math.cos(ph) * cy, sy, Math.sin(ph) * cy);
      let r = bg.r, g = bg.g, b = bg.b;
      for (const l of L) { const dc = dir.dot(l.c); if (dc <= .05) continue; const x = Math.atan2(dir.dot(l.r), dc) / DEG, y = Math.atan2(dir.dot(l.u), dc) / DEG; let m;
        if (l.shape === 'disc') { const q = Math.hypot(x, y); m = sEdge((l.w / 2 - q) / l.soft); }
        else { m = box(x, l.w / 2, l.soft) * box(y, l.h / 2, l.soft);
          if (l.shape === 'window') { const [nx, ny] = l.panes || [2, 3], bar = l.bar ?? 1.2; for (let k = 1; k < nx; k++) m *= 1 - box(x + l.w / 2 - k * l.w / nx, bar / 2, l.soft * .5); for (let k = 1; k < ny; k++) m *= 1 - box(y + l.h / 2 - k * l.h / ny, bar / 2, l.soft * .5); } }
        if (m < 1e-4) continue; const fo = 1 - l.falloff * Math.min(1, (x * x) / (l.w * l.w / 4) * .6 + (y * y) / ((l.h || l.w) * (l.h || l.w) / 4) * .6); m *= fo;
        r += l.col.r * m; g += l.col.g * m; b += l.col.b * m; }
      const o = (j * W + i) * 4; d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 1; } }
  const h16 = new Uint16Array(d.length); for (let i = 0; i < d.length; i++) h16[i] = THREE.DataUtils.toHalfFloat(Math.min(d[i], 60000));
  const t = new THREE.DataTexture(h16, W, H, THREE.RGBAFormat, THREE.HalfFloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.colorSpace = THREE.LinearSRGBColorSpace; t.needsUpdate = true; return t;
}
// set the scene environment from a spec (returns the prefiltered texture; spec.intensity scales every material's envMapIntensity)
// spec.metalCards = [cards]: extra soft boxes that only metals (metalness >= .5) and materials with userData.cards = true see:
// a light metal needs something bright to reflect, but the same card in the main environment would also light every matte
// surface. A material with userData.cards = false, or with an envMap of its own, is left exactly as it is.
const pmrem = (F, spec) => { const eq = makeHDR(spec, spec.size || 1024), pm = new THREE.PMREMGenerator(F.renderer); const rt = pm.fromEquirectangular(eq); pm.dispose(); eq.dispose(); return rt.texture; };
export function hdr(F, spec, intensity = 1) {
  const tex = pmrem(F, spec); F.scene.environment = tex; F.envIntensity = intensity;
  F.cardEnv = spec.metalCards?.length ? pmrem(F, { ...spec, lights: [...(spec.lights || []), ...spec.metalCards] }) : null;
  if (!F._cardWrap) { const base = F.applyEnv; F._cardWrap = true;
    F.applyEnv = (k = F.envIntensity) => { base(k); F.scene.traverse(o => { if (!o.isMesh) return; for (const m of [].concat(o.material)) { if (!m || !('envMapIntensity' in m)) continue;
      // never touch a material that opted out or carries an envMap of its own (set by the film): only maps this wrapper gave
      if (m.userData.cards === false || (m.envMap && m.envMap !== m.userData._cardEnv)) continue;
      const want = F.cardEnv && (m.userData.cards === true || m.metalness >= .5) ? F.cardEnv : null; if (want !== (m.userData._cardEnv ?? null)) { m.envMap = want; m.userData._cardEnv = want; m.needsUpdate = true; } } }); }; }
  F.applyEnv(intensity); return tex;
}
// the reflection cards each stage gives its metals (k = strength; scaled by the stage's metalCards knob, 0 = none):
// a wide card behind the subject (flat tops reflect it), one on each side (side faces), a soft scrim above (rounded tops)
const METAL_CARDS = (k, color = '#f4efe8') => k > 0 ? [
  { az: 180, el: 20, w: 150, h: 30, k: .9 * k, color, soft: 9, falloff: .55 },
  { az: -98, el: 16, w: 34, h: 46, k: .8 * k, color, soft: 6, falloff: .5 },
  { az: 102, el: 16, w: 34, h: 46, k: .65 * k, color, soft: 6, falloff: .5 },
  { az: 0, el: 66, w: 80, h: 34, k: .45 * k, color: '#ffffff', soft: 9, falloff: .5 },
  { az: 4, el: 4, w: 120, h: 12, k: .7 * k, color, soft: 5, falloff: .4 } ] : [];
// the old way: a small 3D scene of emissive shapes, prefiltered (kept for custom rooms)
function bakeEnv(F, build, intensity = 1) {
  const s = new THREE.Scene(); build(s); const pm = new THREE.PMREMGenerator(F.renderer); const rt = pm.fromScene(s, 0, .1, 200); pm.dispose();
  s.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); F.scene.environment = rt.texture; F.envIntensity = intensity; F.applyEnv(intensity); return rt.texture;
}

// ---- lights
function dirLight(F, { az, el, intensity, color, soft = 0, dist = 8, target = [0, 0, 0], extent = 1.2, shadow = true }) {
  const L = new THREE.DirectionalLight(col(color), intensity); L.position.copy(V(target)).addScaledVector(dirOf(az, el), dist); L.target.position.copy(V(target)); F.scene.add(L, L.target);
  if (shadow) { L.castShadow = true; const c = L.shadow.camera; c.left = c.bottom = -extent; c.right = c.top = extent; c.near = .1; c.far = dist * 2.5; c.updateProjectionMatrix(); L.shadow.mapSize.set(mapSizeFor(F), mapSizeFor(F)); L.shadow.bias = -.00008; L.shadow.normalBias = .0025 * extent; }
  if (soft > 0) F.softLight(L, soft); return L;
}
// a soft spot (pool of light on a backdrop, a practical lamp); radius = size of the source for soft shadows
function spot(F, { at, target, intensity, color = '#ffffff', angle = 30, penumbra = .9, radius = 0, shadow = false, decay = 0 }) {
  const L = new THREE.SpotLight(col(color), intensity, 0, angle * DEG, penumbra, decay); L.position.copy(V(at)); L.target.position.copy(V(target)); F.scene.add(L, L.target);
  if (shadow) { L.castShadow = true; L.shadow.mapSize.set(mapSizeFor(F), mapSizeFor(F)); L.shadow.bias = -.0001; L.shadow.normalBias = .003; L.shadow.camera.near = .2; }
  if (radius > 0) F.softLight(L, radius); return L;
}

// ---- backdrops
// seamless paper sweep: floor from z = front to the bend, a curve of radius `curve` up into a wall at z = back
export function sweep(F, { color = '#d9d4cc', material = null, width = 12, front = 6, back = -1.6, curve = 1.2, height = 6, y = 0, roughness = .9 } = {}) {
  const pts = [], N = 48; pts.push([front, 0]); pts.push([back + curve + .001, 0]);
  for (let i = 1; i <= N; i++) { const a = i / N * Math.PI / 2; pts.push([back + curve - Math.sin(a) * curve, curve - Math.cos(a) * curve]); } pts.push([back, height]);
  const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const P = [], Nn = [], U = [], I = [];
  pts.forEach(([z, yy], i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], tz = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tz, ty); const ny = -tz / l, nz = ty / l;
    for (const x of [-width / 2, width / 2]) { P.push(x, yy + y, z); Nn.push(0, ny, nz); U.push(x / 2 + .5, L[i] / 2); } });
  for (let i = 0; i < pts.length - 1; i++) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
  const m = new THREE.Mesh(g, material || new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 })); m.receiveShadow = true; m.name = 'sweep'; F.scene.add(m); return m;
}
// a wall at z = back and a floor at y, both matte
export function wallFloor(F, { wall = '#d8cfc2', floor = '#b9ab98', wallMaterial = null, floorMaterial = null, back = -1.6, y = 0, size = 14 } = {}) {
  const w = new THREE.Mesh(new THREE.PlaneGeometry(size, size), wallMaterial || new THREE.MeshStandardMaterial({ color: wall, roughness: .95 })); w.position.set(0, y + size / 2, back); w.receiveShadow = true; w.name = 'wall';
  const f = new THREE.Mesh(new THREE.PlaneGeometry(size, size), floorMaterial || new THREE.MeshStandardMaterial({ color: floor, roughness: .8 })); f.rotation.x = -Math.PI / 2; f.position.set(0, y, back + size / 2); f.receiveShadow = true; f.name = 'floor';
  F.scene.add(w, f); return { wall: w, floor: f };
}

// ============================================================ studio
// mood 'dark': a product shot. Big warm-white key softbox above left, two tall strip lights behind (crisp line highlights on the edges
//   of glass and metal), a faint fill card, a deep charcoal sweep with a soft pool of light behind the subject.
// mood 'light': an airy cream studio (large soft sources, bright surround), the look of a sunlit gallery without the sun.
export function studio(F, { mood = 'dark', backdrop, target = [0, .1, 0], scale = null, extent = null, env = 1, key = {}, rim = {}, fill = {}, pool = {}, strips = true, back = null, curve = null, lights = [], cards = [] } = {}) {
  const dark = mood !== 'light';
  // scale = the set size in metres (what the camera frames); it places the key, sizes its shadow camera and bias, and the sweep
  const sc = scale ?? .5; extent = extent ?? 2.4 * sc; back = back ?? (scale ? -3.2 * sc : -1.6); curve = curve ?? (scale ? 2.4 * sc : 1.2);
  key = { dist: scale ? 12 * sc : 6, radius: scale ? 1.1 * sc : .55, ...key };
  const bd = backdrop === undefined ? (dark ? '#26272b' : '#e9e3d9') : backdrop;
  // key: a big soft spot (its pool of light falls off towards the edges of the set); dist = metres from the target, radius = source size
  const K = { az: -40, el: 46, intensity: dark ? 1.9 : 1.8, color: '#fff2e3', radius: .55, dist: 6, angle: 26, ...key }, Rm = { az: 155, el: 28, intensity: dark ? 1.6 : .8, color: '#eef3ff', ...rim }, Fl = { intensity: dark ? .14 : .35, color: '#e9efff', ...fill };
  // what metal and glass reflect: a dim grey room (so silver is not black glass), a big key softbox with soft falloff, an overhead scrim,
  // two long strip lights behind for crisp edge lines, a fill card, the floor lit by the key
  const spec = dark ? {
    top: ['#2c2d33', .24], horizon: ['#3a3a40', .2], ground: ['#2a2a2e', .12], horizonWidth: 12,
    lights: [
      { az: K.az, el: K.el, w: 48, h: 34, k: 2.6, color: K.color, soft: 3, falloff: .5 },
      { az: 10, el: 82, w: 64, h: 36, k: .8, color: '#ffffff', soft: 7, falloff: .5 },
      ...(strips ? [{ az: -112, el: 14, w: 5, h: 62, k: 7, color: '#f2f6ff', soft: .8, falloff: .1 },
        { az: 118, el: 18, w: 5, h: 62, k: 7, color: '#fff5ea', soft: .8, falloff: .1 }] : []),
      { az: 58, el: 10, w: 36, h: 40, k: .9, color: Fl.color, soft: 4, falloff: .3 },
      { az: 0, el: -32, w: 70, h: 30, k: .35, color: '#d8d2c8', soft: 12, falloff: .5 },
      HORIZON_CARD(.45, '#e9e2d8'),
      ...lights, ...cards,
    ] } : {
    top: ['#f4f1ec', 1.1], horizon: ['#efe9df', 1.0], ground: [bd || '#e9e3d9', .65], horizonWidth: 18,
    lights: [
      { az: K.az, el: K.el, w: 60, h: 46, k: 3.2, color: K.color, soft: 5, falloff: .45 },
      { az: 0, el: 84, w: 80, h: 50, k: 1.0, color: '#ffffff', soft: 8, falloff: .4 },
      ...(strips ? [{ az: -120, el: 18, w: 8, h: 60, k: 5, color: '#ffffff', soft: 1.2, falloff: .15 }, { az: 124, el: 20, w: 8, h: 60, k: 5, color: '#ffffff', soft: 1.2, falloff: .15 }] : []),
      { az: 50, el: 10, w: 50, h: 40, k: 1.1, color: '#ffffff', soft: 6, falloff: .3 },
      ...lights, ...cards,
    ] };
  hdr(F, spec, env);
  const kAt = new THREE.Vector3(...target).addScaledVector(dirOf(K.az, K.el), K.dist);
  const keyL = spot(F, { at: kAt.toArray(), target, intensity: K.intensity, color: K.color, angle: K.angle, penumbra: 1, radius: K.radius, shadow: true });
  fitShadow(F, keyL, K.dist, extent / 2.4);
  const rimL = dirLight(F, { ...Rm, target, extent, shadow: false }), fillL = dirLight(F, { az: K.az + 110, el: 14, intensity: Fl.intensity, color: Fl.color, target, shadow: false });
  let sw = null, poolL = null;
  if (bd) { sw = sweep(F, { color: bd, material: M.backdrop({ color: bd, mottle: dark ? .7 : .35, warm: dark ? .3 : 0 }), back, curve, width: Math.max(12, 12 * sc), front: Math.max(6, 6 * sc), height: Math.max(6, 5 * sc) }); sw.material.userData.envK = dark ? .3 : .8;   // the backdrop is lit by the lamps, not by the reflection room
    const Po = { intensity: dark ? 4 : 1.2, color: '#fff4e8', angle: 22, ...pool };
    poolL = spot(F, { at: [target[0], scale ? 7 * sc : 3.6, back + (scale ? 4.4 * sc : 2.2)], target: [target[0], Po.y ?? (scale ? 1.4 * sc : .7), back], intensity: Po.intensity, color: Po.color, angle: Po.angle, penumbra: 1 }); }   // from above the set: it washes the backdrop, not the subject
  return { key: keyL, rim: rimL, fill: fillL, pool: poolL, backdrop: sw };
}

// ============================================================ window light
// a low sun through a window: warm key with a soft long shadow (penumbra grows with distance), mullion shadows across the surface,
// a cool sky fill from the window side, a dark warm room; the window and its bars show in every reflection.
// gobo: the window as the sun sees it (panes, mullions), soft edged; offset moves it in the beam so the subject sits inside a pane
function windowGobo({ panes = [3, 2], frame = .045, blur = 7, offset = [.09, .17], gobo = 'window', slats = 9, seed = 3 } = {}) {
  if (gobo?.isTexture) return gobo;
  const c = gobo?.getContext ? gobo : mkC(512, 512); if (gobo?.getContext) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
  const X = c.getContext('2d'); X.fillStyle = '#000'; X.fillRect(0, 0, 512, 512); X.filter = `blur(${blur}px)`; const x0 = 512 * (.18 + offset[0]), y0 = 512 * (.14 + offset[1]), w = 512 * .64, h = 512 * .72, fw = 512 * frame;
  X.fillStyle = '#fff';
  if (gobo === 'none') { X.fillRect(0, 0, 512, 512); }
  else if (gobo === 'blinds') { const sh = h / slats; for (let j = 0; j < slats; j++) X.fillRect(x0, y0 + j * sh + sh * .32, w, sh * .62); }   // venetian blinds: bright bars
  else if (gobo === 'leaves') { X.fillRect(x0 - 60, y0 - 60, w + 120, h + 120); X.fillStyle = '#000'; let a = seed * 9301 + 49297;   // dappled light through leaves
    const rnd = () => (a = (a * 9301 + 49297) % 233280) / 233280; for (let i = 0; i < 70; i++) { const x = x0 - 40 + rnd() * (w + 80), y = y0 - 40 + rnd() * (h + 80), r = 14 + rnd() * 34; X.beginPath(); X.ellipse(x, y, r * 1.5, r * .8, rnd() * 3.14, 0, 6.29); X.fill(); } }
  else if (gobo === 'arch') { const pw = (w - fw * (panes[0] + 1)) / panes[0]; for (let i = 0; i < panes[0]; i++) { const x = x0 + fw + i * (pw + fw); X.beginPath(); X.moveTo(x, y0 + h); X.lineTo(x, y0 + pw / 2 + fw); X.arc(x + pw / 2, y0 + pw / 2 + fw, pw / 2, Math.PI, 0); X.lineTo(x + pw, y0 + h); X.closePath(); X.fill(); } }
  else for (let j = 0; j < panes[1]; j++) for (let i = 0; i < panes[0]; i++) { const pw = (w - fw * (panes[0] + 1)) / panes[0], ph = (h - fw * (panes[1] + 1)) / panes[1]; X.fillRect(x0 + fw + i * (pw + fw), y0 + fw + j * (ph + fw), pw, ph); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// offset for windowGobo that puts the beam centre (the target) in the middle of pane [i, j] (counted from the left / top)
function paneOffset(panes, frame, [i, j]) { const w = .64, h = .72, pw = (w - frame * (panes[0] + 1)) / panes[0], ph = (h - frame * (panes[1] + 1)) / panes[1];
  return [.5 - .18 - (frame * (i + 1) + pw * (i + .5)), .5 - .14 - (frame * (j + 1) + ph * (j + .5))]; }
export function windowLight(F, { target = [0, .2, 0], extent = 1.4, env = 1, backdrop = 'wall', wall = '#5d5148', floor = '#3b2f27', room = '#2a221d', back = -1.6, floorY = 0,
  sun = {}, sky = {}, window: win = {} } = {}) {
  const Su = { az: -70, el: 18, intensity: 6, color: '#ffd7a8', soft: .16, dist: 9, patch: 2.6, ...sun }, Sk = { intensity: 1, color: '#bcd0ff', ...sky };
  // reflections: the window (bright, cool-white, with bars) on the sun side, a warm patch where the sun lands, a dark warm room
  const wAz = Su.az, wEl = Math.min(Math.max(Su.el + 8, 14), 30);
  hdr(F, { top: [room, .10], horizon: [room, .16], ground: [room, .07], horizonWidth: 16,
    lights: [
      { az: wAz, el: wEl, w: 44, h: 54, k: 3.6 * Sk.intensity, color: '#eef3ff', soft: 1.4, falloff: .25, shape: 'window', panes: win.panes || [2, 3], bar: 2.2 },
      { az: wAz + 180, el: -30, w: 50, h: 24, k: .35, color: Su.color, soft: 10, falloff: .4 },            // the sunlit patch on the floor bounces warm light up
      { az: wAz + 95, el: 6, w: 40, h: 30, k: .14, color: '#ffe8d4', soft: 10, falloff: .3 },             // a faint warm wall opposite the window
      ...(win.extra || []),
    ] }, env);
  const L = new THREE.SpotLight(col(Su.color), Su.intensity, 0, Math.atan(Su.patch * .72 / Su.dist), .35, 0); L.position.copy(V(target)).addScaledVector(dirOf(Su.az, Su.el), Su.dist); L.target.position.copy(V(target));
  L.map = windowGobo(win); L.castShadow = true; L.shadow.mapSize.set(mapSizeFor(F), mapSizeFor(F)); L.shadow.bias = -.00006; L.shadow.normalBias = .002; L.shadow.camera.near = Su.dist * .5; L.shadow.camera.far = Su.dist * 1.6; F.scene.add(L, L.target); if (Su.soft) F.softLight(L, Su.soft);
  const fill = dirLight(F, { az: Su.az + 10, el: Su.el + 25, intensity: .22 * Sk.intensity, color: Sk.color, target, shadow: false });
  let bd = null; if (backdrop === 'wall') bd = wallFloor(F, { wall, floor, back, y: floorY }); else if (backdrop === 'sweep') bd = sweep(F, { color: wall, back, y: floorY });
  return { sun: L, fill, backdrop: bd };
}

// ============================================================ night
export function night(F, { mood = 'warm', target = [0, .1, 0], extent = 1.2, env = .8, backdrop = '#191b22', lamp = {}, moon = {} } = {}) {
  const warm = mood !== 'cold'; const La = { az: -30, el: 55, intensity: warm ? 9 : 2.2, color: '#ffb46e', soft: .18, dist: 4, angle: 32, ...lamp }, Mo = { az: 140, el: 30, intensity: warm ? 1.2 : 3.2, color: '#9db6ff', soft: .25, ...moon };
  hdr(F, { top: ['#0b0d14', .25], horizon: ['#121521', .3], ground: ['#0a0b10', .15],
    lights: [{ az: Mo.az, el: Mo.el, w: 22, h: 34, k: warm ? 1.4 : 3, color: Mo.color, soft: 1.5, falloff: .3, shape: 'window', panes: [2, 2], bar: 1.6 },
      { az: La.az, el: La.el, w: 12, k: warm ? 14 : 3, color: La.color, soft: 1.2, shape: 'disc', falloff: .2 }] }, env);
  const L = new THREE.SpotLight(col(La.color), La.intensity, 0, La.angle * DEG, .65, 0); L.position.copy(V(target)).addScaledVector(dirOf(La.az, La.el), La.dist); L.target.position.copy(V(target)); L.castShadow = true;
  L.shadow.mapSize.set(mapSizeFor(F), mapSizeFor(F)); L.shadow.bias = -.0001; L.shadow.normalBias = .003; L.shadow.camera.near = .2; L.shadow.camera.far = La.dist * 3; F.scene.add(L, L.target); if (La.soft) F.softLight(L, La.soft);
  const M = dirLight(F, { ...Mo, target, extent, shadow: !warm });
  const bd = backdrop ? sweep(F, { color: backdrop }) : null; return { lamp: L, moon: M, backdrop: bd };
}

// ============================================================ sky
const SKY_V = 'varying vec3 vD; void main(){ vD = normalize((modelMatrix * vec4(position, 1.)).xyz - cameraPosition); gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.); gl_Position.z = gl_Position.w * .99999; }';
const SKY_F = `varying vec3 vD; uniform vec3 uTop, uHor, uGnd, uSun, uSunC; uniform float uSunK;
void main(){ vec3 d = normalize(vD); float y = d.y; vec3 c = y > 0. ? mix(uHor, uTop, pow(clamp(y, 0., 1.), .55)) : mix(uHor, uGnd, clamp(-y * 6., 0., 1.));
  float s = max(dot(d, uSun), 0.); c += uSunC * (pow(s, 8.) * .25 + pow(s, 64.) * .6) * uSunK + uSunC * smoothstep(.9994, .9997, s) * 40. * uSunK; gl_FragColor = vec4(c, 1.); }`;
function skyDome(o) { const m = new THREE.Mesh(new THREE.SphereGeometry(90, 48, 24), new THREE.ShaderMaterial({ vertexShader: SKY_V, fragmentShader: SKY_F, side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { uTop: { value: col(o.top, o.k) }, uHor: { value: col(o.horizon, o.k) }, uGnd: { value: col(o.ground, o.k * .6) }, uSun: { value: dirOf(o.sun.az, o.sun.el) }, uSunC: { value: col(o.sun.color) }, uSunK: { value: 1 } } })); m.frustumCulled = false; m.renderOrder = -10; return m; }
export function sky(F, { target = [0, 0, 0], extent = 2, env = 1, top = '#5d8fd6', horizon = '#dfe8f2', ground = '#6b6658', exposure = 1.2, ground_plane = true, groundColor = '#8d8577', sun = {} } = {}) {
  const Su = { az: -40, el: 30, intensity: 4, color: '#fff1dc', soft: .05, dist: 20, ...sun }; const o = { top, horizon, ground, k: exposure, sun: Su };
  bakeEnv(F, s => s.add(skyDome(o)), env); const dome = skyDome(o); F.scene.add(dome);
  const L = dirLight(F, { ...Su, soft: Su.soft * Su.dist, target, extent });
  let gp = null; if (ground_plane) { gp = new THREE.Mesh(new THREE.CircleGeometry(60, 64), new THREE.MeshStandardMaterial({ color: groundColor, roughness: .95 })); gp.rotation.x = -Math.PI / 2; gp.receiveShadow = true; F.scene.add(gp); }
  F.afterPose(() => { const e = F.cam.position; dome.position.copy(e); });
  return { sun: L, dome, ground: gp };
}

// ============================================================ haze (subtle; above ~.04 it turns milky: avoid)
export function haze(F, { color = '#d9d4cc', density = .02 } = {}) { F.scene.fog = new THREE.FogExp2(new THREE.Color(color), Math.min(density, .08)); return F.scene.fog; }

// ============================================================ contact shadow: a soft dark pool on the surface under obj (follows it, fades as it lifts)
// point(t) -> [x, y, z] overrides where the pool sits (e.g. the touching point of a tilted object), amount(t) -> 0..1 fades it,
// angle(t) -> radians turns a stretched pool (e.g. along a body lying on its side)
const radial = stops => { const c = mkC(256, 256), X = c.getContext('2d'), g = X.createRadialGradient(128, 128, 0, 128, 128, 128); stops.forEach(([o, a]) => g.addColorStop(o, a)); X.fillStyle = g; X.fillRect(0, 0, 256, 256); return new THREE.CanvasTexture(c); };
export function contactShadow(F, obj, { size = .3, opacity = .55, y = 0, lift = .25, stretch = [1, 1], point = null, amount = null, angle = null } = {}) {
  const t = radial([[0, 'rgba(0,0,0,1)'], [.22, 'rgba(0,0,0,.75)'], [.5, 'rgba(0,0,0,.3)'], [.78, 'rgba(0,0,0,.07)'], [1, 'rgba(0,0,0,0)']]);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, opacity, color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -2, fog: false }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 1; m.name = 'contactShadow'; F.scene.add(m); const p = new THREE.Vector3();
  if (!obj && !point) throw new Error('contactShadow needs an object or a point(t)');
  F.afterPose(t => { if (point) p.set(...point(t)); else { obj.updateWorldMatrix(true, false); obj.getWorldPosition(p); } const h = Math.max(0, p.y - y), k = 1 + h / lift; m.position.set(p.x, y + .0004, p.z); m.scale.set(size * stretch[0] * k, size * stretch[1] * k, 1); m.material.opacity = opacity / (k * k) * (amount ? amount(t) : 1); m.rotation.z = angle ? angle(t) : 0; m.visible = obj ? obj.visible : true; });
  return m;
}
// ============================================================ a practical lamp: the lamp you see in shot, and the light it gives
// ENV.lamp(F, { at, aim, ... }) builds a lamp head (shade + bulb) at `at`, turned so its opening faces `aim`, and a spot light
// at the bulb aimed at `aim`: move or re-aim the lamp with one call, the light follows. Off means off: the inner shade and the
// bulb go dark (they ignore the warm environment), the light goes out.
//   at, aim      [x, y, z] the bulb and the point the lamp looks at (m); lamp.aimAt([x, y, z]) / lamp.moveTo([x, y, z]) later
//   shade        'dome' | 'cone' | 'drum' | 'none' (a bare bulb); size = the shade's opening diameter (m)
//   finish       'brass' | 'lacquer' | 'paper' (a glowing paper shade) or a material for the outside of the shade; color for lacquer
//   intensity, color, angle (deg, half angle of the beam; default from the shade), penumbra, soft (bulb size: shadow softness, m),
//   decay (0 = no falloff, the stages' convention), shadow true, on = 0..1 or t => 0..1 (switch, dimmer, flicker)
// returns { group, light, bulb, shade, inner, setOn(k), aimAt(p), moveTo(p) }
export function lamp(F, { at = [0, .4, 0], aim = [0, 0, 0], shade = 'dome', size = .14, finish = 'brass', color = '#ffc78a', shadeColor = '#2c4a3e', intensity = 8, angle = null, penumbra = .75,
  soft = null, decay = 0, shadow = true, on = 1, glow = 1 } = {}) {
  const R = size / 2, grp = new THREE.Group(); grp.name = 'lamp';
  const outerM = typeof finish === 'object' ? finish : finish === 'lacquer' ? M.lacquer({ color: shadeColor, roughness: .4 }) : finish === 'paper' ? M.paper({ color: '#f3e6cf', translucency: .6 }) : M.brass({ roughness: .26, brushed: .6 });
  // the inside is lit by its own bulb: a dark base (stage lights barely touch it) and a warm glow that follows `on`
  const innerM = new THREE.MeshStandardMaterial({ color: '#4a433b', roughness: .85, metalness: 0, side: THREE.BackSide, emissive: col(color), emissiveIntensity: 0 }); innerM.userData.envK = .12;
  const bulbM = new THREE.MeshStandardMaterial({ color: '#fff8ee', roughness: .3, emissive: col(color), emissiveIntensity: 0 }); bulbM.userData.envK = .2;
  // the shade: a lathe opening along -y; the bulb sits a little inside it
  let prof = null, depth = 0;
  if (shade === 'dome') { prof = []; for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI / 2; prof.push([R * Math.sin(a) + 1e-4, R * .78 * Math.cos(a)]); } depth = R * .78; }
  else if (shade === 'cone') { prof = [[R, 0], [R * .32, R * 1.05], [R * .18, R * 1.12]]; depth = R * 1.05; }
  else if (shade === 'drum') { prof = [[R, 0], [R, R * 1.1], [R * .96, R * 1.12]]; depth = R * 1.1; }
  let shadeMesh = null, innerMesh = null;
  if (prof) { const pts = prof.map(([r, y]) => new THREE.Vector2(r, y - depth * .35)).sort((a, b) => a.y - b.y), lip = pts[0];   // bottom (the opening) first: outward faces
    const outer = new THREE.Mesh(new THREE.LatheGeometry(pts, 96), outerM); outer.name = 'lampShade';
    const inner = new THREE.Mesh(new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p.x * .985, p.y)), 96), innerM); inner.name = 'lampShadeInner';
    const rim = new THREE.Mesh(new THREE.TorusGeometry(lip.x, Math.max(.0015, R * .025), 10, 96), outerM); rim.rotation.x = Math.PI / 2; rim.position.y = lip.y;
    outer.castShadow = true; outer.receiveShadow = true; grp.add(outer, inner, rim); shadeMesh = outer; innerMesh = inner;
    if (finish === 'paper') { inner.material = outerM; } }
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(Math.max(.006, R * .22), 32, 16), bulbM); bulb.name = 'lampBulb'; grp.add(bulb);
  const L = new THREE.SpotLight(col(color), intensity, 0, (angle ?? (shade === 'cone' ? 30 : shade === 'none' ? 70 : 42)) * DEG, penumbra, decay); L.name = 'lampLight';
  F.scene.add(grp, L, L.target);
  if (shadow) { L.castShadow = true; L.shadow.mapSize.set(mapSizeFor(F), mapSizeFor(F)); L.shadow.bias = -.0001; L.shadow.normalBias = .002; L.shadow.camera.near = Math.max(.01, R * .5); }
  if (soft ?? R * .2) F.softLight(L, soft ?? R * .2);
  const place = (p, a) => { grp.position.set(...p); const dir = V(a).sub(grp.position); const d = dir.length(); dir.normalize();
    grp.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir); L.position.copy(grp.position); L.target.position.copy(V(a)); L.shadow.camera.far = Math.max(1, d * 4); L.shadow.camera.updateProjectionMatrix(); L.updateMatrixWorld(); L.target.updateMatrixWorld(); grp.updateMatrixWorld(true); };
  let atP = at.slice(), aimP = aim.slice(); place(atP, aimP);
  // the light leaves through the opening only: the shade does not shadow its own bulb
  if (shadeMesh) { shadeMesh.castShadow = false; innerMesh.castShadow = false; } bulb.castShadow = false;
  const self = { group: grp, light: L, bulb, shade: shadeMesh, inner: innerMesh, k: 1 };
  if (finish === 'paper') { outerM.emissive = col(color); outerM.emissiveIntensity = 0; }
  self.setOn = k => { k = Math.max(0, k); self.k = k; L.intensity = intensity * k; bulbM.emissiveIntensity = 14 * k * glow; innerM.emissiveIntensity = .7 * k * glow; if (finish === 'paper') outerM.emissiveIntensity = .45 * k * glow; return self; };
  self.aimAt = p => { aimP = p.slice(); place(atP, aimP); return self; };
  self.moveTo = p => { atP = p.slice(); place(atP, aimP); return self; };
  const onF = typeof on === 'function' ? on : () => on; self.setOn(onF(0));
  F.animate(t => self.setOn(onF(t)));
  return self;
}

// caustic: the light a glass, a liquid or a crystal focuses through itself, thrown onto a floor, a table or a wall (inside its own
// shadow, on the far side from the light). It follows the object and the light every subframe. It is added light: it shows only
// where the light really falls (inside a spot's cone and its window gobo) and only on the receiving surface (clipped to that
// mesh), and every pattern fades out softly at its rim, so it never reads as a sticker.
//   ENV.caustic(F, obj, light, { on, size, strength, color, pattern, dispersion, sharp, speed, phase, push, seed })
//   on       'floor' (y = 0, or `y`), 'wall' (the scene's mesh named 'wall'), any flat mesh, or { point: [x, y, z], normal: [x, y, z] }
//   pattern  'lens'   a focused bright core with a rim ring (a round bottle, a ball, a lens)
//            'ripple' a net of bright lines (water in a glass, wavy or moulded glass); it drifts when speed > 0
//            'prism'  streaks of spectrum fanning out (a cut crystal)
//            'facets' overlapping bright panes with bright focused edges and colour fringes (a faceted bottle, a cut stopper)
//            your own: a canvas or a texture (RGB = the light, centred, fills the quad), or a function (x, y) -> brightness or
//            [r, g, b] over x, y in -1..1, baked once into a texture
//   size     diameter on the surface in metres (default: from the object's size), stretched along the light's slant
//   strength, size and phase may be numbers or functions of t (fade it in, let it grow, drive the drift yourself)
//   dispersion 0..1  colour fringes (red outside, blue inside); sharp 0..1 how crisp the lines are; color tints it (a liquid's colour)
//   push 0..1        where it sits between the object's foot (0) and the centre of its shadow (1); offset [x, y, z] nudges it (m)
//   clip     true (default): only on the receiving mesh's bounds; cone: true (default) only inside the light's cone and gobo
const CAU_V = 'varying vec2 vQ; varying vec3 vW; void main(){ vQ = uv * 2. - 1.; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
const CAU_F = `varying vec2 vQ; varying vec3 vW; uniform vec3 uCol, uB0, uB1, uLp, uLd; uniform float uK, uDisp, uSharp, uPh, uSeed, uClip, uCone, uCosO, uCosI; uniform int uPat, uHasGobo; uniform sampler2D uTex, uGobo; uniform mat4 uLM;
float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 h2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float net(vec2 p, float ph){ p += .32 * vec2(sin(p.y * 1.9 + ph * .7), cos(p.x * 1.7 - ph * .6)) + .12 * vec2(sin(p.y * 4.1 - ph), cos(p.x * 3.7 + ph)); vec2 i = floor(p), f = fract(p); float d1 = 9., d2 = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(float(x), float(y)), h = h2(i + o + uSeed); vec2 r = o + .5 + .42 * sin(ph + 6.2832 * h) - f; float d = dot(r, r); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
  return sqrt(d2) - sqrt(d1); }
float pat(vec2 q, float w, int ch){ float r = length(q), env = smoothstep(1., .5, r);
  if (uPat == 0) { float core = exp(-r * r / .02), halo = exp(-r * r / .16) * .25, ring = exp(-pow((r - .58) / w, 2.)) * .45, fil = exp(-pow(net(q * 2.6, uPh) / (w * .9), 2.)) * .22 * smoothstep(.2, .55, r);
    return (core * 1.4 + halo + ring + fil) * env; }
  if (uPat == 1) { float a = exp(-pow(net(q * 3.4, uPh) / w, 2.)), b = exp(-pow(net(q * 5.3 + 3.1, uPh * 1.3 + 1.) / (w * 1.2), 2.)) * .45; return (a + b) * env * (.55 + .45 * exp(-r * r / .2)); }
  if (uPat == 3) { float s = 0.; for (int k = 0; k < 9; k++) { float fk = float(k); vec2 c = (vec2(h1(vec2(fk, uSeed)), h1(vec2(fk, uSeed + 5.))) - .5) * 1.05;
      float an = h1(vec2(fk, uSeed + 9.)) * 3.1416 + uPh * .12, cs = cos(an), sn = sin(an); vec2 d = mat2(cs, -sn, sn, cs) * (q - c);
      vec2 e = abs(d) - vec2(.1 + .18 * h1(vec2(fk, uSeed + 2.)), .05 + .11 * h1(vec2(fk, uSeed + 4.))); float sd = length(max(e, 0.)) + min(max(e.x, e.y), 0.);
      s += ((1. - smoothstep(-w * .5, w * .7, sd)) * .55 + exp(-pow(sd / (w * .45), 2.)) * .7) * (.4 + .6 * h1(vec2(fk, uSeed + 7.))); }
    return s * smoothstep(1., .55, r); }
  if (uPat == 4) { vec3 c = texture2D(uTex, q * .5 + .5).rgb; return (ch == 0 ? c.r : ch == 1 ? c.g : c.b) * smoothstep(1., .72, max(abs(q.x), abs(q.y))); }
  float s = 0.; for (int k = 0; k < 6; k++) { float fk = float(k), an = (h1(vec2(fk, uSeed)) - .5) * 1.9 + uPh * .15, len = .5 + .5 * h1(vec2(fk, uSeed + 3.)); vec2 dir = vec2(sin(an), cos(an));
    float along = dot(q, dir), across = dot(q, vec2(dir.y, -dir.x)); s += exp(-pow(across / (w * .55 * (1. + along)), 2.)) * smoothstep(-.05, .12, along) * smoothstep(len, len * .5, along) * (.5 + .5 * h1(vec2(fk, uSeed + 7.))); }
  return s * smoothstep(1.05, .7, r) + exp(-r * r / .015) * .6; }
void main(){
  if (uClip > .5 && (any(lessThan(vW, uB0)) || any(greaterThan(vW, uB1)))) discard;   // only on the receiving surface
  float lit = 1.;
  if (uCone > .5) { lit = smoothstep(uCosO, uCosI, dot(normalize(vW - uLp), uLd));      // only inside the light's cone
    if (uHasGobo == 1) { vec4 c = uLM * vec4(vW, 1.); vec2 g = c.xy / max(c.w, 1e-5); lit *= c.w > 0. ? texture2D(uGobo, clamp(g, 0., 1.)).r : 0.; } }
  if (lit <= 0.) discard;
  float w = mix(.11, .022, uSharp); vec3 c;
  vec2 sh = uPat == 2 ? vec2(0., uDisp * .05) : vec2(0.); c.r = pat(vQ * (1. - uDisp * .06) - sh, w, 0); c.g = pat(vQ, w, 1); c.b = pat(vQ * (1. + uDisp * .06) + sh, w, 2);
  gl_FragColor = vec4(uCol * c * uK * lit, 1.); }`;
function patternTex(p) {
  if (p.isTexture) return p;
  let c = p;
  if (typeof p === 'function') { const N = 256; c = mkC(N, N); const X = c.getContext('2d'), im = X.createImageData(N, N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const v = p(i / (N - 1) * 2 - 1, 1 - j / (N - 1) * 2), a = Array.isArray(v) ? v : [v, v, v], o = (j * N + i) * 4;
      for (let k = 0; k < 3; k++) im.data[o + k] = Math.max(0, Math.min(255, a[k] * 255)); im.data[o + 3] = 255; }
    X.putImageData(im, 0, 0); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
export function caustic(F, obj, light, { on = 'floor', y = 0, size = null, strength = .8, color = '#fff6e6', pattern = 'lens', dispersion = .25, sharp = .6, speed = 0, phase = 0, push = .6, offset = null, seed = 1, clip = true, cone = true } = {}) {
  const custom = typeof pattern !== 'string', PAT = { lens: 0, ripple: 1, prism: 2, facets: 3 };
  if (!custom && !(pattern in PAT)) throw new Error(`caustic: unknown pattern "${pattern}" (lens, ripple, prism, facets, a canvas, a texture or a function)`);
  const U = { uCol: { value: col(color) }, uK: { value: 1 }, uDisp: { value: dispersion }, uSharp: { value: sharp }, uPh: { value: 0 }, uSeed: { value: seed * 1.37 }, uPat: { value: custom ? 4 : PAT[pattern] },
    uTex: { value: custom ? patternTex(pattern) : null }, uB0: { value: new THREE.Vector3(-1e9, -1e9, -1e9) }, uB1: { value: new THREE.Vector3(1e9, 1e9, 1e9) }, uClip: { value: 0 },
    uLp: { value: new THREE.Vector3() }, uLd: { value: new THREE.Vector3(0, -1, 0) }, uCone: { value: 0 }, uCosO: { value: 0 }, uCosI: { value: 1 }, uHasGobo: { value: 0 }, uGobo: { value: null }, uLM: { value: new THREE.Matrix4() } };
  // not 'transparent' on purpose: it stays in the opaque pass (drawn after the surface), so glass and liquids see it through themselves
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: U, vertexShader: CAU_V, fragmentShader: CAU_F, transparent: false, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  m.renderOrder = 5; m.name = 'caustic'; m.matrixAutoUpdate = false; m.frustumCulled = false; F.scene.add(m);
  const fn = v => typeof v === 'function' ? v : () => v;
  const sizeF = size === null ? null : fn(size), kF = fn(strength), phF = fn(phase);
  let P0 = null, N = null; const plane = () => {
    if (P0) return; let target = on;
    if (on === 'floor') { P0 = new THREE.Vector3(0, y, 0); N = new THREE.Vector3(0, 1, 0); return; }
    if (on === 'wall') { target = F.scene.getObjectByName('wall'); if (!target) throw new Error("caustic on 'wall': no mesh named 'wall' in the scene (pass on: mesh or { point, normal })"); }
    if (target.isMesh) { target.updateWorldMatrix(true, false); const g = target.geometry; g.computeBoundingBox(); P0 = g.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(target.matrixWorld);
      N = new THREE.Vector3().fromBufferAttribute(g.attributes.normal, 0).transformDirection(target.matrixWorld);
      if (clip) { const b = new THREE.Box3().setFromObject(target, true).expandByScalar(.0015); U.uB0.value.copy(b.min); U.uB1.value.copy(b.max); U.uClip.value = 1; } return; }
    P0 = V(target.point); N = V(target.normal).normalize(); };
  const lc = new THREE.Vector3(), lp = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3(), foot = new THREE.Vector3(), hit = new THREE.Vector3(), ax = new THREE.Vector3(), bx = new THREE.Vector3(), box = new THREE.Box3(), sph = new THREE.Sphere(), lt = new THREE.Vector3();
  let local = null, rad = .05;
  F.afterPose(t => { plane();
    if (!local) { obj.updateWorldMatrix(true, true); box.setFromObject(obj); box.getBoundingSphere(sph); rad = sph.radius; local = obj.worldToLocal(sph.center.clone()); }
    obj.updateWorldMatrix(true, false); c.copy(local); obj.localToWorld(c); light.updateMatrixWorld(); light.getWorldPosition(lp);
    if (light.isSpotLight && cone) { light.target.updateMatrixWorld(); light.target.getWorldPosition(lt); U.uLp.value.copy(lp); U.uLd.value.subVectors(lt, lp).normalize(); U.uCone.value = 1;
      U.uCosO.value = Math.cos(light.angle); U.uCosI.value = Math.cos(light.angle * (1 - light.penumbra)) + 1e-4;
      if (light.map) { light.shadow.updateMatrices(light); U.uLM.value.copy(light.shadow.matrix); U.uGobo.value = light.map; U.uHasGobo.value = 1; } else U.uHasGobo.value = 0; }
    if (light.isDirectionalLight) { light.target.updateMatrixWorld(); light.target.getWorldPosition(lt); lp.copy(c).addScaledVector(lt.clone().sub(light.position).normalize(), -10); }
    d.subVectors(c, lp).normalize(); const dn = d.dot(N); if (dn > -.02) { m.visible = false; return; }
    const tt = P0.clone().sub(c).dot(N) / dn; hit.copy(c).addScaledVector(d, tt);
    foot.copy(c).addScaledVector(N, P0.clone().sub(c).dot(N)); hit.lerp(foot, 1 - push).addScaledVector(N, .0005); if (offset) hit.add(V(offset));
    ax.copy(d).addScaledVector(N, -dn); if (ax.lengthSq() < 1e-8) ax.set(1, 0, 0).addScaledVector(N, -N.x); ax.normalize(); bx.crossVectors(N, ax).normalize();
    const D = sizeF ? sizeF(t) : rad * 1.6, st = Math.min(3, 1 / Math.max(-dn, .3));
    m.matrix.makeBasis(ax.clone().multiplyScalar(D * st), bx.clone().multiplyScalar(D), N.clone()).setPosition(hit); m.matrixWorld.copy(m.matrix);
    U.uK.value = kF(t); U.uPh.value = phF(t) + speed * t; m.visible = obj.visible !== false && U.uK.value > 0; });
  m.uniforms = U; return m;
}

// ============================================================ sun beams: light shafts in the air of the room (dust), cut by the window
// beams(F, light, { box: [[x0, y0, z0], [x1, y1, z1]], density, color, dust }) marches the view ray through the box and adds the light
// the spot (with its window gobo) puts into the air there. Keep it faint: it should read as air, not fog.
const BEAM_V = 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
const BEAM_F = `varying vec3 vW; uniform mat4 uLM; uniform sampler2D uGobo; uniform vec3 uB0, uB1, uCol, uLp; uniform float uDen, uDust, uPen, uSeed, uSc; uniform vec2 uFade; uniform int uHasGobo;
float h3(vec3 p){ p = fract(p * .1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
void main(){ vec3 ro = cameraPosition, rd = normalize(vW - ro); vec3 t0 = (uB0 - ro) / rd, t1 = (uB1 - ro) / rd, tn = min(t0, t1), tf = max(t0, t1);
  float a = max(max(tn.x, tn.y), max(tn.z, 0.)), b = min(min(tf.x, tf.y), min(tf.z, length(vW - ro))); if (b <= a) discard;
  float j = fract(h3(vec3(gl_FragCoord.xy, uSeed * 13.1)) + uSeed * .618), acc = 0.; const int N = 28;
  for (int i = 0; i < N; i++) { vec3 p = ro + rd * (a + (b - a) * (float(i) + j) / float(N)); vec4 c = uLM * vec4(p, 1.); if (c.w <= 0.) continue; vec2 uv = c.xy / c.w;
    if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) continue; float m = uHasGobo == 1 ? texture2D(uGobo, uv).r : 1.; m *= smoothstep(.5, .5 - uPen, length(uv - .5));
    float d = mix(1., .35 + 1.3 * vn(p / (.06 * uSc)) * vn(p / (.017 * uSc) + 7.), uDust) * smoothstep(uFade.x, uFade.y, p.y); acc += m * d; }   // thinner near the floor: contact shadows stay clean
  vec3 tl = normalize(uLp - (ro + rd * (a + b) * .5)); float ph = .55 + 1.6 * pow(max(dot(rd, tl), 0.), 3.);   // brighter looking towards the sun
  gl_FragColor = vec4(uCol * acc * (b - a) / float(N) * uDen * ph, 1.); }`;
export function beams(F, light, { box, density = .5, color = null, dust = .6, penumbra = .2, scale = 1, fade = null } = {}) {
  const [b0, b1] = box, g = new THREE.BoxGeometry(1, 1, 1);
  const U = { uLM: { value: light.shadow.matrix }, uGobo: { value: light.map || null }, uHasGobo: { value: light.map ? 1 : 0 }, uB0: { value: V(b0) }, uB1: { value: V(b1) }, uCol: { value: color ? col(color) : light.color.clone().multiplyScalar(light.intensity * .05) },
    uLp: { value: light.position }, uDen: { value: density }, uDust: { value: dust }, uFade: { value: new THREE.Vector2(...(fade || [box[0][1] + .05 * scale, box[0][1] + .9 * scale])) }, uPen: { value: penumbra }, uSeed: GLINT_SEED(), uSc: { value: scale } };
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: U, vertexShader: BEAM_V, fragmentShader: BEAM_F, side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
  m.position.set((b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2, (b0[2] + b1[2]) / 2); m.scale.set(b1[0] - b0[0], b1[1] - b0[1], b1[2] - b0[2]); m.renderOrder = 20; m.frustumCulled = false; m.name = 'beams';
  // the light's map matrix is rebuilt during the shadow pass; when the light jitters for soft shadows keep it current here too
  F.afterPose(() => { light.updateMatrixWorld(); light.target.updateMatrixWorld(); light.shadow.updateMatrices(light); });
  F.scene.add(m); return m;
}
const GLINT_SEED = () => GLINT_U.uGlSeed;

// ============================================================ stages: complete, art-directed sets that look right with no tuning
// ENV.stage(F, name, { scale, target, cards, ...per stage }) builds the backdrop, the lights, the environment, the floor and the look.
//   scale   the set size in metres (about what the camera frames: a 10 cm object on a table -> .4); places the lights, sizes the
//           shadow cameras and their bias (contact stays tight), the room and the beams
//   target  [x, y, z] what the light is aimed at (default [0, .12 * scale, 0]); the floor / table top is y = 0
//   cards   extra soft boxes or strips in the reflections: [{ az, el, w, h, k, color, soft, shape }] (degrees, see makeHDR)
//   look    false keeps your own F.setLook; otherwise the stage sets a matching exposure / tone (call setLook after it to change)
// Stages: 'gallery-day' | 'colour-studio' | 'tabletop-window' | 'studio-dark' | 'night-warm'. Returns the lights and the meshes.
export function stage(F, name, opts = {}) {
  const fn = STAGES[name] || STAGES[{ 'color-studio': 'colour-studio' }[name]];
  if (!fn) throw new Error(`unknown stage "${name}" (${Object.keys(STAGES).join(', ')})`);
  const s = opts.scale ?? 1, o = { ...opts, scale: s, target: opts.target || [0, .12 * s, 0], cards: opts.cards || [] };
  const r = fn(F, o); r.name = name; r.scale = s; r.target = o.target;
  // every stage light can move: call these inside F.animate (the soft-shadow jitter saves and restores light positions per subframe)
  r.aim = (L, { az, el, dist } = {}) => { const tg = L.target ? L.target.position : V(o.target), v = L.position.clone().sub(tg), d = v.length();
    const a = az ?? Math.atan2(v.x, v.z) / DEG, e = el ?? Math.asin(v.y / d) / DEG; L.position.copy(tg).addScaledVector(dirOf(a, e), dist ?? d); L.updateMatrixWorld(); return r; };
  // shadow softness of one light (metres of source size; 0 = hard). Replaces the stage's value, no second softLight call
  r.soften = (L, radius) => { const e = F._soft.find(x => x[0] === L); if (e) e[1] = radius; else if (radius > 0) F._soft.push([L, radius]); return r; };
  // swap the pattern the sun (or moon) throws: { gobo: 'window' | 'blinds' | 'leaves' | 'arch' | 'none', panes, pane, blur } or a canvas
  r.setGobo = (g, L = r.sun || r.moon) => { const tex = g?.getContext || g?.isTexture ? windowGobo({ gobo: g }) : windowGobo({ ...g, offset: g.offset || (!g.gobo || g.gobo === 'window' || g.gobo === 'arch' ? paneOffset(g.panes || [2, 3], g.frame ?? .05, g.pane || [0, 1]) : [0, 0]) });
    L.map = tex; if (r.beams && r.beams.material.uniforms) { r.beams.material.uniforms.uGobo.value = tex; r.beams.material.uniforms.uHasGobo.value = 1; } return r; };
  if (opts.look !== false && r.look) F.setLook(r.look);
  return r;
}
export const STAGE_NAMES = ['gallery-day', 'colour-studio', 'tabletop-window', 'studio-dark', 'night-warm'];

// building blocks (world-oriented geometry, so solid material detail lines up with the room)
function boxMesh(F, w, h, d, mat, [x, y, z], { cast = false, receive = true, name = '' } = {}) {
  const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); const m = new THREE.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = receive; m.name = name; F.scene.add(m); return m; }
function plane(F, w, h, mat, { rotX = 0, at = [0, 0, 0], name = '' } = {}) {
  const g = new THREE.PlaneGeometry(w, h); if (rotX) g.rotateX(rotX); g.translate(...at); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.name = name; F.scene.add(m); return m; }
// a sun (or moon, or lamp) through a window: a spot with the window as its gobo, soft by its size, its shadow fitted to the set
function windowSun(F, { target, az, el, dist, patch, intensity, color, soft, scale, panes = [2, 3], frame = .05, blur = 6, offset = null, pane = [0, 1], penumbra = .3, gobo = 'window', slats, seed }) {
  offset = offset || (gobo === 'window' || gobo === 'arch' ? paneOffset(panes, frame, pane) : [0, 0]);
  const L = new THREE.SpotLight(col(color), intensity, 0, Math.atan(patch / 2 / dist), penumbra, 0);
  L.position.copy(V(target)).addScaledVector(dirOf(az, el), dist); L.target.position.copy(V(target)); L.map = windowGobo({ panes, frame, blur, offset, gobo, slats, seed });
  fitShadow(F, L, dist, scale); F.scene.add(L, L.target); if (soft) F.softLight(L, soft); return L;
}
const mixC = (a, b, t) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
const clamp01 = x => Math.max(0, Math.min(1, x));

const STAGES = {
  // ---------------------------------------------------------------- a bright sunlit gallery: white plaster, pale oak, warm sun shafts
  'gallery-day'(F, { scale: s, target, cards, env = 1, sun = {}, wall = '#efe8de', floor = 'paleOak', planks = [.15, 1.8], shafts = .5, back = null, metalCards = 1 }) {
    // sun: { az, el, intensity, color, soft (m), patch (m, the lit area), aim ([x, y, z] what the sun patch centres on),
    //        gobo: 'window' | 'blinds' | 'leaves' | 'arch' | 'none' | canvas, panes, pane, frame, blur }
    const Su = { az: -74, el: 26, intensity: 6.5, color: '#ffe3bf', soft: .3 * s, patch: 7 * s, panes: [2, 3], frame: .03, blur: 4, pane: [0, 1], gobo: 'window', ...sun }, wz = back ?? -1.05 * s;
    hdr(F, { top: ['#f6f3ee', .13], horizon: ['#efe9e0', .12], ground: ['#d7bf9b', .09], horizonWidth: 20,
      lights: [
        { az: Su.az, el: Su.el + 4, w: 30, h: 52, k: 2.6, color: '#f4f7ff', soft: 1.4, falloff: .2, shape: 'window', panes: [2, 3], bar: 2 },   // the tall window
        { az: 180, el: 12, w: 150, h: 46, k: .2, color: '#fbf6ee', soft: 12, falloff: .4 },         // the sunlit white wall behind the subject
        { az: Su.az + 180, el: -24, w: 46, h: 22, k: .7, color: Su.color, soft: 8, falloff: .4 },   // the sun patch on the floor bounces up warm
        { az: 0, el: 62, w: 90, h: 40, k: .1, color: '#ffffff', soft: 12, falloff: .5 },            // the pale ceiling
        HORIZON_CARD(.35, '#f3ece2'), ...cards ], metalCards: METAL_CARDS(.45 * metalCards, '#fbf6ee') }, env);
    const sunL = windowSun(F, { target: Su.aim || target, az: Su.az, el: Su.el, dist: 12 * s, patch: Su.patch, intensity: Su.intensity, color: Su.color, soft: Su.soft, scale: s, panes: Su.panes, frame: Su.frame, blur: Su.blur, pane: Su.pane, offset: Su.offset, gobo: Su.gobo, slats: Su.slats, seed: Su.seed, penumbra: .25 });
    const hemi = new THREE.HemisphereLight(col('#f2f4ff'), col('#d9c09a'), .12); F.scene.add(hemi);
    const bounce = dirLight(F, { az: Su.az + 150, el: 8, intensity: .2, color: '#ffe8cf', target, shadow: false });
    const wallM = M.plaster({ color: wall, trowel: .7 }), floorM = M.wood({ species: floor, finish: 'oil', axis: 'x', planks, seed: 13, chatoyance: .3 });
    const wallMesh = plane(F, 40 * s + 8, 16 * s + 4, wallM, { at: [0, (16 * s + 4) / 2, wz], name: 'wall' });
    const floorMesh = boxMesh(F, 40 * s + 8, .04, 30 * s + 8, floorM, [0, -.02, wz + (30 * s + 8) / 2], { name: 'floor' });
    const skH = Math.min(.1, .16 * s), sk = boxMesh(F, 40 * s + 8, skH, .018, M.lacquer({ color: '#f4efe7', roughness: .45, peel: .3 }), [0, skH / 2, wz + .009], { name: 'skirting' });
    let air = null; if (shafts) air = beams(F, sunL, { box: [[-8 * s, .001, wz + .002], [8 * s, 6 * s, 6 * s]], density: .03 * shafts / s, color: '#ffe6c6', dust: .55, scale: s });
    return { sun: sunL, hemi, bounce, wall: wallMesh, floor: floorMesh, skirting: sk, beams: air, look: { exposure: 1.0, tone: 'soft', bloom: .06, vignette: .1, saturation: 1.02 } };
  },
  // ---------------------------------------------------------------- a product photographer's colour set: one saturated seamless cyclorama
  // (floor curving up into the wall, no edges), a glow on the paper behind the subject that falls off to a deeper tone at the sides
  // and top, a shaped key soft box (a glossy highlight with edges), a kicker strip from behind (a clean edge line), a front bounce.
  // steps: optional stepped tiers behind the subject (off by default); glow 0..1 = the halo on the paper behind
  // bounce 0..1: how much of the paper's colour the light carries onto the objects (1 = a real cyc: a mustard bowl on mint paper
  // drifts toward lemon; .3 keeps a product colour true; 0 = neutral grey bounce of the same brightness). The paper keeps its colour.
  'colour-studio'(F, { scale: s, target, cards, env = 1, color = '#f2a03d', key = {}, rim = {}, glow = 1, steps = 0, stepH = null, stepD = null, metalCards = 1, bounce = 1 }) {
    const paper = color, cB = new THREE.Color(color), Lm = cB.r * .2126 + cB.g * .7152 + cB.b * .0722, grey = '#' + new THREE.Color(Lm, Lm, Lm).getHexString();
    color = mixC(paper, grey, 1 - clamp01(bounce));   // the colour of the light the paper bounces
    const c = new THREE.Color(color), hsl = {}; c.getHSL(hsl);
    const light = mixC(color, '#ffffff', .55);
    const K = { az: -40, el: 40, intensity: 3.4, color: '#fffaf2', radius: .8 * s, angle: 20, ...key }, R = { az: 146, el: 30, intensity: 2.4, color: '#ffffff', ...rim };
    hdr(F, { top: [light, .26], horizon: [color, .24], ground: [mixC(color, '#ffffff', .1), .28], horizonWidth: 22,
      lights: [
        { az: K.az, el: K.el, w: 38, h: 30, k: 5, color: '#ffffff', soft: 1.4, falloff: .45 },        // the key soft box: a shaped glossy highlight
        { az: R.az, el: R.el - 8, w: 6, h: 58, k: 6, color: '#ffffff', soft: .9, falloff: .12 },      // the kicker strip behind: a clean edge line
        { az: -132, el: 14, w: 6, h: 50, k: 2.4, color: '#ffffff', soft: 1, falloff: .2 },            // a second, weaker strip on the key side
        { az: 0, el: 82, w: 70, h: 30, k: .7, color: '#ffffff', soft: 8, falloff: .5 },               // a faint top scrim
        { az: 44, el: 6, w: 50, h: 26, k: .5, color: light, soft: 8, falloff: .4 },                    // the bounce card, front right
        HORIZON_CARD(.55, light), ...cards ], metalCards: METAL_CARDS(.55 * metalCards, '#ffffff') }, env);
    const kd = 10 * s, kAt = V(target).addScaledVector(dirOf(K.az, K.el), kd);
    const keyL = spot(F, { at: kAt.toArray(), target, intensity: K.intensity, color: K.color, angle: K.angle, penumbra: 1, radius: K.radius, shadow: true }); fitShadow(F, keyL, kd, s);
    const rimL = dirLight(F, { ...R, target, shadow: false });
    const fill = dirLight(F, { az: 40, el: 8, intensity: .32, color: mixC(color, '#ffffff', .55), target, shadow: false });
    const hemi = new THREE.HemisphereLight(col('#ffffff'), col(color), .12); F.scene.add(hemi);
    const wz = -2.6 * s, bd = sweep(F, { material: M.backdrop({ color: paper, mottle: .12, grain: .35 }), back: wz, curve: 1.9 * s, width: 30 * s + 6, front: 12 * s + 2, height: 12 * s + 2 }); bd.material.userData.envK = .35;
    // the halo on the paper: a soft spot from above the camera, centred a little above the subject on the curve
    const halo = glow > 0 ? spot(F, { at: [target[0] - .3 * s, 5 * s, target[2] + 4 * s], target: [target[0] + .1 * s, 1.0 * s, wz], intensity: 3.2 * glow, color: '#fffaf4', angle: 15, penumbra: 1 }) : null;
    // optional tiers behind the subject (the stepped colour set): each one higher and further back, the same colour
    const tiers = [], sh = stepH ?? .2 * s, sd = stepD ?? .5 * s, zf = target[2] - .5 * s;
    for (let i = 0; i < steps; i++) { const zF = zf - i * sd, d = zF - wz; if (d <= .01) break; const h = sh * (i + 1);
      const g = new THREE.Mesh(roundedBoxG(30 * s + 6, h, d, Math.min(.03 * s, h / 3, d / 3)), M.backdrop({ color: paper, mottle: .12, grain: .3, seed: 60 + i }));
      g.geometry.translate(0, h / 2, wz + d / 2); g.receiveShadow = g.castShadow = true; g.name = 'tier' + i; F.scene.add(g); tiers.push(g); }
    return { key: keyL, rim: rimL, fill, hemi, halo, backdrop: bd, steps: tiers, look: { exposure: 1.0, tone: 'soft', bloom: .04, vignette: .24, saturation: 1.05 } };
  },
  // ---------------------------------------------------------------- a table top by a window: low warm key, cool fill, long soft shadow
  'tabletop-window'(F, { scale: s, target, cards, env = 1, surface = 'walnut', sun = {}, wall = '#a99987', planks = null, metalCards = 1 }) {
    const Su = { az: -66, el: 19, intensity: 8.5, color: '#ffd8a8', soft: .28 * s, patch: 3.6 * s, gobo: 'window', panes: [3, 2], frame: .045, blur: 7, offset: [0, .17], ...sun };
    hdr(F, { top: ['#3a3029', .16], horizon: ['#4a3d33', .2], ground: ['#2c231d', .14], horizonWidth: 16,
      lights: [
        { az: Su.az, el: Su.el + 6, w: 38, h: 50, k: 4.2, color: '#eef3ff', soft: 1.4, falloff: .25, shape: 'window', panes: [2, 3], bar: 2.2 },
        { az: Su.az + 180, el: -22, w: 40, h: 18, k: .5, color: Su.color, soft: 9, falloff: .4 },
        { az: 70, el: 20, w: 46, h: 36, k: .32, color: '#c9d6ff', soft: 9, falloff: .3 },            // the cool side of the room
        HORIZON_CARD(.7, '#f1e6d8'), ...cards ], metalCards: METAL_CARDS(1.1 * metalCards, '#f6ead9') }, env);
    const sunL = windowSun(F, { target: Su.aim || target, az: Su.az, el: Su.el, dist: 12 * s, patch: Su.patch, intensity: Su.intensity, color: Su.color, soft: Su.soft, scale: s, panes: Su.panes, frame: Su.frame, blur: Su.blur, offset: Su.offset, gobo: Su.gobo, slats: Su.slats, seed: Su.seed, penumbra: .3 });
    const cool = dirLight(F, { az: 58, el: 26, intensity: .5, color: '#a9bfff', target, shadow: false });
    const hemi = new THREE.HemisphereLight(col('#c9d4f0'), col('#5a4232'), .18); F.scene.add(hemi);
    const surf = surface === 'slate' ? M.slate({}) : M.wood({ species: surface === 'oak' ? 'oak' : 'walnut', finish: 'oil', axis: 'x', planks: planks || [.19 * Math.max(1, s / .5) , 3], seed: 9, chatoyance: .55 });
    const TW = 8 * s + 1, TD = 3.2 * s, th = Math.min(.045, .1 * s), tz = -1.9 * s + TD / 2;
    const table = new THREE.Mesh(roundedBoxG(TW, th, TD, Math.min(.006, th / 3)), surf); table.geometry.translate(0, -th / 2, tz); table.receiveShadow = true; table.castShadow = true; table.name = 'table'; F.scene.add(table);
    const wz = -1.95 * s, wallMesh = plane(F, 30 * s + 6, 14 * s + 4, M.plaster({ color: wall, trowel: .5, tone: .8 }), { at: [0, (14 * s + 4) / 2 - 2 * s, wz], name: 'wall' });
    const below = plane(F, 30 * s + 6, 20 * s + 6, M.backdrop({ color: '#2a211b', mottle: .2 }), { rotX: -Math.PI / 2, at: [0, -1.6 * s - .3, 0], name: 'floor' });
    const wpool = spot(F, { at: [target[0] - .8 * s, 3 * s, wz + 4 * s], target: [target[0] + .4 * s, .9 * s, wz], intensity: 2.2, color: '#ffd9b0', angle: 12, penumbra: 1 });
    return { sun: sunL, cool, hemi, table, wall: wallMesh, floor: below, pool: wpool, look: { exposure: 1.05, tone: 'soft', bloom: .05, vignette: .2, saturation: .98 } };
  },
  // ---------------------------------------------------------------- a deep product sweep: graded light, long strip lights, rim, real blacks
  'studio-dark'(F, { scale: s, target, cards, env = 1, color = '#1d1f25', key = {}, rim = {}, metalCards = 1 }) {
    const K = { az: -42, el: 42, intensity: 2.6, color: '#fff3e6', radius: 1.1 * s, ...key }, R = { az: 150, el: 26, intensity: 2.4, color: '#e6eeff', ...rim };
    hdr(F, { top: ['#0d0e11', .12], horizon: ['#111216', .1], ground: ['#0b0b0d', .06], horizonWidth: 10,
      lights: [
        { az: K.az, el: K.el, w: 40, h: 30, k: 3.0, color: K.color, soft: 3, falloff: .55 },        // key soft box
        { az: -112, el: 14, w: 4.5, h: 70, k: 9, color: '#f2f6ff', soft: .7, falloff: .08 },        // two long strips behind: line highlights
        { az: 116, el: 16, w: 4.5, h: 70, k: 9, color: '#fff3e6', soft: .7, falloff: .08 },
        { az: 0, el: 74, w: 100, h: 4, k: 4, color: '#ffffff', soft: .9, falloff: .1, roll: 0 },     // a long top strip
        HORIZON_CARD(.32, '#d9d2c8'), ...cards ], metalCards: METAL_CARDS(.8 * metalCards, '#ece8e2') }, env);
    const kd = 10 * s, kAt = V(target).addScaledVector(dirOf(K.az, K.el), kd);
    const keyL = spot(F, { at: kAt.toArray(), target, intensity: K.intensity, color: K.color, angle: 10, penumbra: 1, radius: K.radius, shadow: true }); fitShadow(F, keyL, kd, s);
    const rimL = dirLight(F, { ...R, target, shadow: false });
    const rim2 = dirLight(F, { az: -150, el: 20, intensity: .9, color: '#ffe6cc', target, shadow: false });
    const bd = sweep(F, { material: M.backdrop({ color, mottle: .75, grain: .5, warm: .25 }), back: -3 * s, curve: 2 * s, width: 30 * s + 6, front: 12 * s + 2, height: 12 * s + 2 }); bd.material.userData.envK = .25;
    const pool = spot(F, { at: [target[0] + .4 * s, 9 * s, target[2] + 1 * s], target: [target[0] + .15 * s, .35 * s, -2.2 * s], intensity: 9, color: '#ffe7d0', angle: 11, penumbra: 1 });   // a soft warm pool behind the subject; the sweep falls to black round it
    return { key: keyL, rim: rimL, rim2, pool, backdrop: bd, look: { exposure: 1.0, tone: 'soft', bloom: .05, vignette: .3, saturation: 1 } };
  },
  // ---------------------------------------------------------------- night: a dark room, a warm practical lamp pool, a cold window
  // lamp: { az, el, intensity, color, soft } for the overhead lamp, or { at: [x, y, z], aim, shade, size, finish, on } for a
  // practical lamp in shot (ENV.lamp: the returned `practical` holds it, `lamp` its light)
  'night-warm'(F, { scale: s, target, cards, env = .9, surface = 'walnut', lamp: lampO = {}, moon = {}, shafts = .35, metalCards = 1 }) {
    const La = { az: -32, el: 56, intensity: 30, color: '#ffb877', soft: .12 * s, ...lampO }, Mo = { az: 70, el: 20, intensity: 5, color: '#7f9cff', soft: .2 * s, gobo: 'window', ...moon };
    if (La.at) { const v = V(La.at).sub(V(target)); La.az = Math.atan2(v.x, v.z) / DEG; La.el = Math.asin(v.y / v.length()) / DEG; }   // its glow in reflections
    hdr(F, { top: ['#0a0c13', .2], horizon: ['#0f1220', .24], ground: ['#0a0a0e', .1], horizonWidth: 14,
      lights: [
        { az: La.az, el: La.el, w: 14, k: 9, color: La.color, soft: 1.5, shape: 'disc', falloff: .2 },
        { az: Mo.az, el: Mo.el + 4, w: 26, h: 40, k: 2.4, color: '#9fb6ff', soft: 1.4, falloff: .25, shape: 'window', panes: [2, 3], bar: 1.8 },
        { az: 180, el: 20, w: 120, h: 40, k: .1, color: '#5a6a9a', soft: 12, falloff: .4 },
        HORIZON_CARD(.45, '#ffcf9a'), ...cards ], metalCards: METAL_CARDS(.4 * metalCards, '#ffd6a8') }, env);
    let lampL, practical = null;
    if (La.at) {   // a practical lamp in shot: ENV.lamp at `at`, aimed at `aim` (default the target); the stage's own lamp is not added
      practical = lamp(F, { intensity: 12, color: La.color, ...lampO, aim: lampO.aim || [target[0], 0, target[2]] }); lampL = practical.light; }
    else { const ld = 4.5 * s; lampL = spot(F, { at: V(target).addScaledVector(dirOf(La.az, La.el), ld).toArray(), target: [target[0], 0, target[2]], intensity: La.intensity, color: La.color, angle: 8.5, penumbra: 1, radius: La.soft, shadow: true, decay: 0 }); fitShadow(F, lampL, ld, s); }
    const moonL = windowSun(F, { target: [target[0] - .5 * s, 1.2 * s, -1.4 * s], az: Mo.az, el: Mo.el, dist: 12 * s, patch: 4.4 * s, intensity: Mo.intensity, color: Mo.color, soft: Mo.soft, scale: 2 * s, panes: [2, 3], frame: .05, blur: 4, offset: [0, .06], gobo: Mo.gobo, penumbra: .2 });
    const hemi = new THREE.HemisphereLight(col('#3c4a78'), col('#1a120c'), .06); F.scene.add(hemi);
    const surf = surface === 'slate' ? M.slate({ color: '#2e3136' }) : M.wood({ species: surface === 'oak' ? 'oak' : 'walnut', finish: 'varnish', axis: 'x', planks: [.19 * Math.max(1, s / .5), 3], seed: 21, chatoyance: .6 });
    const TW = 8 * s + 1, TD = 3.4 * s, th = Math.min(.045, .1 * s), tz = -1.55 * s + TD / 2 - .02;
    const table = new THREE.Mesh(roundedBoxG(TW, th, TD, Math.min(.006, th / 3)), surf); table.geometry.translate(0, -th / 2, tz); table.receiveShadow = table.castShadow = true; table.name = 'table'; F.scene.add(table);
    const wz = -1.6 * s, wallMesh = plane(F, 30 * s + 6, 14 * s + 4, M.plaster({ color: '#4a5062', trowel: .7, tone: .9 }), { at: [0, (14 * s + 4) / 2 - 2 * s, wz], name: 'wall' });
    const below = plane(F, 30 * s + 6, 20 * s + 6, M.backdrop({ color: '#111215', mottle: .2 }), { rotX: -Math.PI / 2, at: [0, -1.6 * s - .3, 0], name: 'floor' });
    let air = null; if (shafts) air = beams(F, moonL, { box: [[-8 * s, .001, wz + .002], [8 * s, 6 * s, 5 * s]], density: .03 * shafts / s, color: '#9fb6ff', dust: .6, scale: s });
    return { lamp: lampL, practical, moon: moonL, hemi, table, wall: wallMesh, floor: below, beams: air, look: { exposure: 1.0, tone: 'soft', bloom: .07, vignette: .26, saturation: 1 } };
  },
};
