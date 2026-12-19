// Glint materials: physical presets on MeshPhysicalMaterial + procedural detail made in code (no image files).
// Every preset is a function with a few named knobs and good defaults, e.g.
//   mesh.material = M.glass({ tint: '#dff2ec' });   M.brass({ brushed: .8 });   M.wood({ species: 'walnut', finish: 'oil' })
// Colours are sRGB hex. Sizes are metres.
//
// Two kinds of detail:
//  * SOLID detail (wood grain, gold leaf sheets and crinkle, ice bubbles and cracks, frost, clay, orange peel, smudges) is computed
//    in the shader from the object-space position, so it needs no UVs, never stretches and sticks to a moving object.
//    It is sized in metres: `grain`, `sheet`, `bubble` etc. read as real sizes, and the mesh scale is taken into account.
//  * DIRECTIONAL detail (brushed metal, satin threads) follows UV: lines run along U (lathe: round the axis, sphere: along the latitude).
// Fine detail fades out where it gets smaller than a pixel (no shimmer), and the film's subframes smooth what is left.
// See-through presets set userData.shadowOpacity, so the film casts a soft partial shadow for them (the engine wires it at start).
import * as THREE from 'three';
import { GLINT_U, canvasTex } from './glint.js';

// ============================================================ tileable noise (CPU, seeded, cached): used by the texture maps below
const ih = (x, y, s) => { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
const sm = t => t * t * (3 - 2 * t);
function vnoise(size, px, py, seed) { const o = new Float32Array(size * size); for (let y = 0; y < size; y++) { const v = y / size * py, j = Math.floor(v), fy = sm(v - j), j0 = j % py, j1 = (j + 1) % py;
    for (let x = 0; x < size; x++) { const u = x / size * px, i = Math.floor(u), fx = sm(u - i), i0 = i % px, i1 = (i + 1) % px; const a = ih(i0, j0, seed), b = ih(i1, j0, seed), c = ih(i0, j1, seed), d = ih(i1, j1, seed); o[y * size + x] = (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy; } } return o; }
function fbm(size, px, py, oct, seed, gain = .5) { const o = new Float32Array(size * size); let amp = 1, tot = 0; for (let k = 0; k < oct; k++) { const n = vnoise(size, px << k, py << k, seed + k * 101); for (let i = 0; i < o.length; i++) o[i] += n[i] * amp; tot += amp; amp *= gain; } for (let i = 0; i < o.length; i++) o[i] /= tot; return o; }
function strokes(o, size, n, seed, { len = [8, 40], w = 1, amp = 1, ang = null, curl = .3 } = {}) { for (let s = 0; s < n; s++) { let x = ih(s, 1, seed) * size, y = ih(s, 2, seed) * size, a = ang === null ? ih(s, 3, seed) * Math.PI * 2 : ang + (ih(s, 3, seed) - .5) * .3;
    const L = len[0] + (len[1] - len[0]) * ih(s, 4, seed), k = amp * (.4 + .6 * ih(s, 5, seed)); for (let t = 0; t < L; t++) { a += (ih(s * 31 + t, 6, seed) - .5) * curl; x += Math.cos(a); y += Math.sin(a);
      for (let dy = -w; dy <= w; dy++) for (let dx = -w; dx <= w; dx++) { const q = 1 - Math.hypot(dx, dy) / (w + .5); if (q <= 0) continue; const xi = ((Math.round(x) + dx) % size + size) % size, yi = ((Math.round(y) + dy) % size + size) % size; o[yi * size + xi] += k * q; } } } return o; }
const norm01 = a => { let lo = Infinity, hi = -Infinity; for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; } const d = hi - lo || 1; for (let i = 0; i < a.length; i++) a[i] = (a[i] - lo) / d; return a; };
function toNormal(h, size, strength) { const u8 = new Uint8Array(size * size * 4); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const xl = (x - 1 + size) % size, xr = (x + 1) % size, yd = (y - 1 + size) % size, yu = (y + 1) % size;
    const dx = (h[y * size + xr] - h[y * size + xl]) * strength, dy = (h[yu * size + x] - h[yd * size + x]) * strength, l = Math.hypot(dx, dy, 1), o = (y * size + x) * 4; u8[o] = (-dx / l * .5 + .5) * 255; u8[o + 1] = (-dy / l * .5 + .5) * 255; u8[o + 2] = (1 / l * .5 + .5) * 255; u8[o + 3] = 255; } return u8; }
const toGrey = (a, size, lo = 0, hi = 1) => { const u8 = new Uint8Array(size * size * 4); for (let i = 0; i < a.length; i++) { const v = Math.max(0, Math.min(255, (lo + (hi - lo) * a[i]) * 255)); u8[i * 4] = u8[i * 4 + 1] = u8[i * 4 + 2] = v; u8[i * 4 + 3] = 255; } return u8; };
const toRGB = (size, fn) => { const u8 = new Uint8Array(size * size * 4); for (let i = 0; i < size * size; i++) { const c = fn(i); u8[i * 4] = c[0] * 255; u8[i * 4 + 1] = c[1] * 255; u8[i * 4 + 2] = c[2] * 255; u8[i * 4 + 3] = 255; } return u8; };
function dtex(u8, size, srgb = false) { const t = new THREE.DataTexture(u8, size, size, THREE.RGBAFormat, THREE.UnsignedByteType); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t; }
const CACHE = new Map(); const cached = (key, fn) => { if (!CACHE.has(key)) CACHE.set(key, fn()); return CACHE.get(key); };
const rep = (t, s) => { if (!t) return t; const c = t.clone(); c.repeat.set(s, s); c.needsUpdate = true; return c; };
const hex = c => new THREE.Color(c);
const mixHex = (a, b, t) => hex(a).lerp(hex(b), t);
const srgb = c => { const o = hex(c).convertLinearToSRGB(); return [o.r, o.g, o.b]; };

// ============================================================ procedural texture maps { normal, rough, height?, color?, tone? } (512 px tiles, cached by seed)
// For your own UV-mapped parts (cards, cloth, labels). The presets use the solid shader detail instead where they can.
export const maps = {
  // fine lines along U (brushed / lathe-turned metal): use with anisotropy (direction = U)
  brushed: (seed = 1, size = 512) => cached('brushed' + seed, () => { const a = vnoise(size, 3, size / 2, seed), b = vnoise(size, 6, size / 4, seed + 1), c = fbm(size, 4, 4, 3, seed + 2); const h = a.map((v, i) => v * .55 + b[i] * .35 + c[i] * .10);
    return { normal: dtex(toNormal(h, size, 2.2), size), rough: dtex(toGrey(h.map((v, i) => .78 + .22 * v + .12 * (c[i] - .5)), size), size), height: dtex(toGrey(h, size), size) }; }),
  // gold / silver leaf: overlapping square sheets, crinkles, seams, a different sheen per sheet
  leaf: (seed = 1, size = 512, sheets = 4) => cached('leaf' + seed + '_' + sheets, () => { const cr = fbm(size, 8, 8, 5, seed, .55), cr2 = fbm(size, 24, 24, 3, seed + 9, .5), h = new Float32Array(size * size), r = new Float32Array(size * size), tone = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const i = y * size + x, rowS = Math.floor(y / size * sheets), off = (rowS % 2) * .37, u = (x / size * sheets + off) % sheets, si = Math.floor(u), fu = u - si, fv = y / size * sheets - rowS, sid = si * 13 + rowS;
      const edge = Math.min(fu, 1 - fu, fv, 1 - fv), seam = Math.exp(-Math.pow(edge / .012, 2)), rid = 1 - Math.abs(2 * cr[i] - 1), rid2 = 1 - Math.abs(2 * cr2[i] - 1);
      h[i] = rid * rid * .7 + rid2 * .25 + seam * .5; r[i] = .55 + .45 * ih(sid, 1, seed) * .6 + rid2 * .25 + seam * .2; tone[i] = (ih(sid, 2, seed) - .5) * .5 + (cr[i] - .5) * .3; }
    return { normal: dtex(toNormal(h, size, 5.5), size), rough: dtex(toGrey(r, size), size), height: dtex(toGrey(norm01(Float32Array.from(h)), size), size), tone }; }),
  // paper: soft cloudy formation + short fibres
  paper: (seed = 1, size = 512) => cached('paper' + seed, () => { const f = fbm(size, 8, 8, 5, seed, .55), st = strokes(new Float32Array(size * size), size, 2600, seed + 3, { len: [6, 30], w: 0, amp: .5, curl: .35 }); norm01(st); const h = f.map((v, i) => v * .55 + st[i] * .45);
    return { normal: dtex(toNormal(h, size, 2.0), size), rough: dtex(toGrey(h, size, .85, 1), size), height: dtex(toGrey(norm01(Float32Array.from(h)), size), size), tone: f }; }),
  // felt: dense random fibres
  felt: (seed = 1, size = 512) => cached('felt' + seed, () => { const f = fbm(size, 16, 16, 4, seed, .6), st = strokes(new Float32Array(size * size), size, 9000, seed + 5, { len: [5, 18], w: 0, amp: .6, curl: .9 }); norm01(st); const h = f.map((v, i) => v * .45 + st[i] * .55);
    return { normal: dtex(toNormal(h, size, 3.2), size), rough: dtex(toGrey(h, size, .9, 1), size), height: dtex(toGrey(norm01(Float32Array.from(h)), size), size), tone: f }; }),
  // satin: long warp floats along U, a soft irregular sheen
  weave: (seed = 1, size = 512, threads = 128) => cached('weave' + seed + '_' + threads, () => { const irr = vnoise(size, 2, threads, seed), slub = fbm(size, 4, 16, 3, seed + 4); const h = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const i = y * size + x, ph = (y / size * threads) % 1; h[i] = Math.pow(Math.sin(Math.PI * ph), .6) * (.8 + .2 * irr[i]) + slub[i] * .25; }
    return { normal: dtex(toNormal(h, size, 1.2), size), rough: dtex(toGrey(slub, size, .85, 1), size) }; }),
  // wood as a flat UV texture (for UV-mapped boards; the wood() preset uses solid 3D grain instead)
  wood: (seed = 1, species = 'oak', size = 512) => cached('wood' + seed + species, () => { const SP = WOOD[species] || WOOD.oak, w1 = fbm(size, 2, 6, 4, seed, .5), w2 = fbm(size, 4, 24, 3, seed + 3), pores = vnoise(size, 6, size / 3, seed + 6), fine = vnoise(size, 12, size / 2, seed + 8);
    const ring = new Float32Array(size * size), h = new Float32Array(size * size);
    for (let i = 0; i < ring.length; i++) { const y = Math.floor(i / size) / size, v = y * 14 + w1[i] * 1.6 + w2[i] * .25, f = v - Math.floor(v); const late = Math.pow(Math.sin(Math.PI * f), 6); const p = Math.max(0, pores[i] - .55) * 2.2 * SP.pore;
      ring[i] = late * .65 + p * .5 + (fine[i] - .5) * .15; h[i] = -p * .8 + late * .2 + fine[i] * .1; }
    const a = srgb(SP.light), b = srgb(SP.dark); const color = dtex(toRGB(size, i => { const t = Math.max(0, Math.min(1, ring[i] + (w2[i] - .5) * .35)); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }), size, true);
    return { color, normal: dtex(toNormal(h, size, 2.5), size), rough: dtex(toGrey(ring, size, .82, 1), size) }; }),
  // frosted glass: fine even grain
  frost: (seed = 1, size = 512) => cached('frost' + seed, () => { const f = fbm(size, 48, 48, 3, seed, .55); return { normal: dtex(toNormal(f, size, 2.4), size), rough: dtex(toGrey(f, size, .8, 1), size) }; }),
  // orange peel: the faint waviness of glaze, lacquer and porcelain
  peel: (seed = 1, size = 512) => cached('peel' + seed, () => { const f = fbm(size, 12, 12, 3, seed, .5), g = fbm(size, 2, 2, 3, seed + 1, .5); const h = f.map((v, i) => v * .7 + g[i] * .3); return { normal: dtex(toNormal(h, size, 1.0), size), rough: dtex(toGrey(g, size, .85, 1), size), tone: g }; }),
};
// species: light (early wood), dark (late wood), ring width (m), pore strength, ray flecks (oak), figure (slow colour streaks),
// contrast (how strongly the rings show), mineral (grey-violet streaks, walnut)
const WOOD = {
  oak: { light: '#d3ad78', dark: '#9a6d40', ring: .0042, pore: 1.0, ray: .8, figure: .5, contrast: .55, mineral: 0 },
  paleOak: { light: '#e6cfaa', dark: '#c09d70', ring: .0042, pore: .8, ray: .7, figure: .45, contrast: .45, mineral: 0 },
  walnut: { light: '#906646', dark: '#3d281b', ring: .0050, pore: .8, ray: .1, figure: 1.0, contrast: .38, mineral: .6 },
  maple: { light: '#ead4ad', dark: '#c9a273', ring: .0034, pore: .25, ray: .25, figure: .4, contrast: .3, mineral: 0 },
  ash: { light: '#dfc79e', dark: '#a77f50', ring: .0055, pore: 1.1, ray: .15, figure: .4, contrast: .6, mineral: 0 },
  cherry: { light: '#bd7752', dark: '#7c3e22', ring: .0038, pore: .35, ray: .2, figure: .7, contrast: .35, mineral: .2 },
  ebony: { light: '#3a2c23', dark: '#120c09', ring: .0025, pore: .3, ray: 0, figure: .6, contrast: .5, mineral: 0 },
};
function toneTex(field, size, a, b, amt = 1) { const A = srgb(a), B = srgb(b); return dtex(toRGB(size, i => { const t = Math.max(0, Math.min(1, .5 + (field[i] - .5) * amt)); return [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]; }), size, true); }

// ============================================================ solid shader detail: GLSL injected into MeshPhysicalMaterial
// A preset's `main` GLSL runs early in the fragment shader with:
//   P   object-space position in metres (mesh scale applied)      NO  object-space normal
//   E   object-space vector from the point to the eye (metres)    FW  size of one pixel here in metres
// and may set: diffuseColor.rgb, gRM (roughness *), gRA (roughness +), gH (height, metres: bump), gCC (clear-coat height),
// gMet (metalness override, >= 0), gTr (transmission *), gTk (colour * of the light seen through), gEm (emitted light),
// gCCk (clear-coat amount *, per pixel: glazed and raw clay on one mesh), gThk (refraction thickness *, per pixel),
// gSpec (all reflections *, lamps and environment), gDS / gCap (lamp highlights * and their soft roll-off, see metal()).
// Helper functions of your own go in the `functions` option (placed at file scope, before main): `main` sits inside a block.
// Helpers: gHash, gHash3, gNoise (gradient noise, about -.5..5), gFbm(p, octaves, gain) (fades octaves below a pixel),
// gRidge, gVor (x = F1, y = F2, z = cell id), gTri(tex, p, n, scale) (triplanar texture), gIrr(n) (light from the environment).
const GL_LIB = /* glsl */`
varying vec3 vGP, vGN, vGE;
uniform float uGlSeed;
float gHash(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec3 gHash3(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float gGr(vec3 i, vec3 f, vec3 o){ return dot(gHash3(i + o) * 2. - 1., f - o); }
float gNoise(vec3 p){ vec3 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(mix(gGr(i, f, vec3(0., 0., 0.)), gGr(i, f, vec3(1., 0., 0.)), u.x), mix(gGr(i, f, vec3(0., 1., 0.)), gGr(i, f, vec3(1., 1., 0.)), u.x), u.y),
             mix(mix(gGr(i, f, vec3(0., 0., 1.)), gGr(i, f, vec3(1., 0., 1.)), u.x), mix(gGr(i, f, vec3(0., 1., 1.)), gGr(i, f, vec3(1., 1., 1.)), u.x), u.y), u.z); }
float gFbm(vec3 p, int oct, float gain){ float fw = length(fwidth(p)), s = 0., a = 1., t = 0., f = 1.;
  for (int i = 0; i < 8; i++) { if (i >= oct) break; float k = 1. - smoothstep(.2, .55, fw * f); s += a * k * gNoise(p * f + float(i) * 17.31); t += a; a *= gain; f *= 2.03; } return s / t; }
float gRidge(vec3 p, int oct, float gain){ float fw = length(fwidth(p)), s = 0., a = 1., t = 0., f = 1.;
  for (int i = 0; i < 8; i++) { if (i >= oct) break; float k = 1. - smoothstep(.2, .55, fw * f), r = 1. - abs(gNoise(p * f + float(i) * 7.7) * 2.); s += a * k * r * r; t += a; a *= gain; f *= 2.07; } return s / t; }
vec3 gVor(vec3 p){ vec3 i = floor(p), f = fract(p); float d1 = 9., d2 = 9., id = 0.;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec3 o = vec3(float(x), float(y), float(z)), r = o + gHash3(i + o) - f; float d = dot(r, r); if (d < d1) { d2 = d1; d1 = d; id = gHash(i + o + .37); } else if (d < d2) d2 = d; }
  return vec3(sqrt(d1), sqrt(d2), id); }
vec4 gTri(sampler2D t, vec3 p, vec3 n, float s){ vec3 w = pow(abs(n), vec3(8.)); w /= w.x + w.y + w.z; return texture2D(t, p.zy * s) * w.x + texture2D(t, p.xz * s + .37) * w.y + texture2D(t, p.xy * s + .71) * w.z; }
// the environment seen along a world-space direction (sharp at r = 0, blurred towards 1): reflections you trace yourself
vec3 gEnv(vec3 dW, float r){
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
  return textureCubeUV(envMap, normalize(dW), r).rgb * envMapIntensity;
#else
  return vec3(.3);
#endif
}
vec3 gIrr(vec3 n){
#ifdef USE_ENVMAP
  return getIBLIrradiance(n);
#else
  return vec3(.5);
#endif
}
vec3 gBump(vec3 n, float h){ vec3 p = -vViewPosition, dpx = dFdx(p), dpy = dFdy(p); float hx = dFdx(h), hy = dFdy(h); vec3 r1 = cross(dpy, n), r2 = cross(n, dpx); float det = dot(dpx, r1);
  vec3 g = sign(det) * (hx * r1 + hy * r2); return normalize(abs(det) * n - g); }
`;
// thin sheets (paper, leaves, ribbon, a lamp shade): the shadow lookup is moved to the side of the sheet that faces each light, so
// a double-sided sheet never shadows itself (three.js pushes the lookup along the mesh normal, which is wrong for the far side)
const THIN_DECL = `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
varying vec4 vGlDirB[ NUM_DIR_LIGHT_SHADOWS ];
#endif
#if NUM_SPOT_LIGHT_COORDS > 0
varying vec4 vGlSpotB[ NUM_SPOT_LIGHT_COORDS ];
#endif
varying float vGCr;`;
const THIN_VERT = `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
		vGlDirB[ i ] = directionalShadowMatrix[ i ] * ( worldPosition - vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 ) );
	}
	#pragma unroll_loop_end
#endif
#if NUM_SPOT_LIGHT_COORDS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_COORDS; i ++ ) {
		shadowWorldPosition = worldPosition;
		#if ( defined( USE_SHADOWMAP ) && UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
			shadowWorldPosition.xyz -= shadowWorldNormal * spotLightShadows[ i ].shadowNormalBias;
		#endif
		vGlSpotB[ i ] = spotLightMatrix[ i ] * shadowWorldPosition;
	}
	#pragma unroll_loop_end
#endif`;
const thinLights = () => '\n#ifndef FLAT_SHADED\n  vec3 gGeoN = normalize( vNormal );\n#endif\n' + THREE.ShaderChunk.lights_fragment_begin
  .replace('vSpotLightCoord[ i ] ) : 1.0;', '\n#ifndef FLAT_SHADED\n( dot( directLight.direction, gGeoN ) >= 0. ? vSpotLightCoord[ i ] : vGlSpotB[ i ] )\n#else\nvSpotLightCoord[ i ]\n#endif\n) : 1.0;')
  .replace('vDirectionalShadowCoord[ i ] ) : 1.0;', '\n#ifndef FLAT_SHADED\n( dot( directLight.direction, gGeoN ) >= 0. ? vDirectionalShadowCoord[ i ] : vGlDirB[ i ] )\n#else\nvDirectionalShadowCoord[ i ]\n#endif\n) : 1.0;');
// light through a sheet from its far side (gBT, set in main): added to the direct light of every lamp, sun and spot
const BACKLIT = `
vec3 gBT = vec3(0.);
void RE_Direct_Glint( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  reflectedLight.directDiffuse += gBT * saturate( - dot( geometryNormal, directLight.direction ) ) * directLight.color * RECIPROCAL_PI;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Glint`;
// procedural(material, { key, main, uniforms, functions, thin }) wires solid detail into a MeshPhysicalMaterial (presets use it; you can too)
//   thin: true for double-sided sheets: correct shadows on both sides, gBT (light through the sheet) and vGCr (the crease
//   attribute written by creased() in glint.js: + on a mountain fold, - on a valley, 0 away from folds)
export function procedural(m, { key, main = '', uniforms = {}, functions = '', thin = false }) {
  m.userData.glintU = uniforms;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms, { uGlSeed: GLINT_U.uGlSeed });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGP, vGN, vGE;' + (thin ? THIN_DECL + '\nattribute float aCrease;' : ''))
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  { vec3 gS = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)); vGP = transformed * gS; vGN = normalize(objectNormal / gS);
    vec3 camO = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz; vGE = (camO - transformed) * gS; }` + (thin ? '\n  vGCr = aCrease;' : ''));
    if (thin) s.vertexShader = s.vertexShader.replace('#include <shadowmap_vertex>', '#include <shadowmap_vertex>' + THIN_VERT);
    const decl = Object.keys(uniforms).map(k => { const v = uniforms[k].value; const t = v?.isTexture ? 'sampler2D' : v?.isColor || v?.isVector3 ? 'vec3' : v?.isVector2 ? 'vec2' : v?.isVector4 ? 'vec4' : 'float'; return `uniform ${t} ${k};`; }).join('\n');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>' + (thin ? THIN_DECL : ''))
      .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + BACKLIT)
      .replace('#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + GL_LIB + decl + '\n' + functions)
      .replace('#include <color_fragment>', `#include <color_fragment>
  vec3 P = vGP, NO = normalize(vGN), E = vGE; float FW = length(fwidth(vGP)) + 1e-6;
  float gRM = 1., gRA = 0., gH = 0., gCC = 0., gMet = -1., gTr = 1., gDS = 1., gCap = 0., gAn = 1., gCCk = 1., gThk = 1., gSpec = 1., gSCap = 0., gCCR = 1.; vec3 gEm = vec3(0.), gTk = vec3(1.);
#if defined( USE_UV ) || defined( USE_ANISOTROPY )
  { // UV pinch (sphere poles, lathe tips): U lines crowd into a point there, so fade directional detail (threads, brushing) out
    vec3 dp1 = dFdx(vGP), dp2 = dFdy(vGP); vec2 du1 = dFdx(vUv), du2 = dFdy(vUv); vec3 nn = normalize(vGN);
    vec3 gu = cross(dp2, nn) * du1.x + cross(nn, dp1) * du2.x, gv = cross(dp2, nn) * du1.y + cross(nn, dp1) * du2.y;   // gradients of u and v
    float lu = length(gu), lv = length(gv); gAn = lu + lv > 0. ? smoothstep(.03, .2, lv / max(lu, 1e-9) * .5) : 1.; }
#endif
  { ${main} }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = clamp(roughnessFactor * gRM + gRA, .0, 1.);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  if (gMet >= 0.) metalnessFactor = gMet;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  normal = normalize(mix(nonPerturbedNormal, normal, gAn));\n  normal = gBump(normal, gH);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_ANISOTROPY\n  material.anisotropy *= gAn; material.alphaT = mix(pow2(material.roughness), 1., pow2(material.anisotropy));\n#endif\n#ifdef USE_CLEARCOAT\n  material.clearcoat = saturate(material.clearcoat * gCCk);\n#endif')
      .replace('#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>\n#ifdef USE_CLEARCOAT\n  clearcoatNormal = gBump(clearcoatNormal, gCC);\n#endif')
      // gDS scales the highlights of the real lamps (the environment's soft boxes keep their shape); gCap rolls them off softly
      // above that value, so a small hard lamp never blows a polished or brushed metal into a white blob
      // gSCap rolls the environment reflection off the same way (flat glass facets that mirror a big card); gCCR scales the
      // clear coat's reflection of the environment (a glaze or lacquer coat shows the soft boxes as shaped highlights)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.directSpecular *= gDS * gSpec; if (gCap > 0.) reflectedLight.directSpecular = gCap * (vec3(1.) - exp(-reflectedLight.directSpecular / gCap));\n  reflectedLight.indirectSpecular *= gSpec; if (gSCap > 0.) reflectedLight.indirectSpecular = gSCap * (vec3(1.) - exp(-reflectedLight.indirectSpecular / gSCap));\n#ifdef USE_CLEARCOAT\n  clearcoatSpecularIndirect *= gCCR;\n#endif\n  totalEmissiveRadiance += gEm;')
      .replace('#include <transmission_fragment>', THREE.ShaderChunk.transmission_fragment.replace('material.transmission = transmission;', 'material.transmission = transmission * gTr;').replace('material.thickness = thickness;', 'material.thickness = thickness * gThk;').replace('totalDiffuse = mix( totalDiffuse, transmitted.rgb, material.transmission );', 'totalDiffuse = mix( totalDiffuse, transmitted.rgb * gTk, material.transmission );'));
  };
  if (thin) { const ob = m.onBeforeCompile; m.onBeforeCompile = s => { ob(s); s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>', thinLights()); }; }
  m.customProgramCacheKey = () => 'glint_' + key + (thin ? '_thin' : '');
  return m;
}
const U = v => ({ value: v });
const phys = (o, ud = {}) => { const m = new THREE.MeshPhysicalMaterial(o); Object.assign(m.userData, ud); return m; };

// ============================================================ glass family
// 0 on a flat face, 1 on a tight bevel or edge (curvature of the surface from the normal's change across a pixel, 1/m)
const FACET_GL = /* glsl */`
float gEdge(vec3 n, vec3 p){ float dn = length(fwidth(n)), dp = length(fwidth(p)) + 1e-7; return smoothstep(70., 240., dn / dp); }
`;
// clear glass: tint = the colour you see where it is thick (soda-lime glass is faintly green-blue), absorb = metres for the tint
// to reach full depth (0 = colourless), thickness = how thick it looks inside (m, ~ object size / 2)
// lamp / cap: how strongly real lamps show and the soft roll-off of their highlight (a hard spot never turns a flat face white);
// flat 0..1 = how much of the environment a FLAT face mirrors (flat cut glass: .6), the curved edges and bevels keep all of it
// roll = the soft ceiling of the environment's reflection on a flat face (a big soft box mirrored by a facet rolls off instead of
// turning into a white panel; 0 = off); edges and bevels are not rolled off, so the cut keeps its fine bright lines
export function glass({ tint = '#cfeee6', thickness = .2, roughness = 0, ior = 1.5, absorb = .7, shadow = .22, iridescence = 0, rim = .6, lamp = .85, cap = 1.4, flat = 1, roll = 1.6 } = {}) {
  return procedural(phys({ color: '#ffffff', metalness: 0, roughness, transmission: 1, thickness, ior, attenuationColor: hex(tint), attenuationDistance: absorb > 0 ? absorb : Infinity, specularIntensity: 1, iridescence, iridescenceIOR: 1.35, envMapIntensity: 1 }, { shadowOpacity: shadow, glint: 'glass' }), {
    key: 'glass', uniforms: { uRim: U(rim), uTint: U(hex(tint)), uLamp: U(lamp), uCap: U(cap), uFlat: U(flat), uRoll: U(roll) },
    functions: FACET_GL,
    // the rim of a thick piece bends in light from the dark room around it (and its glass is longest there: deeper tint)
    main: `float nv = clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0., 1.), e = pow(1. - nv, 2.2); gTk = mix(vec3(1.), uTint * .35, e * uRim);
      float edge = gEdge(NO, P); gSpec = mix(uFlat, 1.15, edge); gDS = uLamp * mix(.7, 1.2, edge); gCap = uCap; gSCap = mix(uRoll, 0., edge);` });
}
// frosted (sand-blasted / acid-etched) glass: the light behind blurs through it, the body glows a soft milky white, edges stay bright
// glow = light from behind that scatters through the frosted body (the soft inner glow)
export function frostedGlass({ tint = '#e4f1f2', thickness = .2, roughness = .42, frost = .7, milk = .14, glow = .1, absorb = .9, grain = .0006, seed = 3, shadow = .35 } = {}) {
  return procedural(phys({ color: '#ffffff', metalness: 0, roughness, transmission: 1 - milk, thickness, ior: 1.5, attenuationColor: hex(tint), attenuationDistance: absorb > 0 ? absorb : Infinity, specularIntensity: .9 }, { shadowOpacity: shadow, glint: 'frostedGlass' }), {
    key: 'frost', uniforms: { uFrost: U(frost), uGrain: U(grain), uSeed: U(seed), uGlow: U(glow) },
    main: `vec3 q = P / uGrain + uSeed * 13.1; float g = gFbm(q, 3, .55); gH = g * uGrain * .5 * uFrost; gRA = (gFbm(P * 9. + uSeed, 3, .5)) * .10 * uFrost;
      vec3 n = normalize(vNormal); gEm = uGlow * gIrr(-n) * vec3(.93, .97, 1.) * (.5 + .5 * (1. - abs(n.z)));` });
}
// ice: cold blue depth, slow melt bumps on the surface, a cloudy core, streams of tiny bubbles and a few silver fracture planes inside
// size = the block size in metres (sets the core and how deep the eye looks in), bubbles / cracks / cloud 0..1
export function ice({ tint = '#a9dcff', thickness = .25, roughness = .05, bumps = .6, bubbles = .6, cracks = .6, cloud = .5, absorb = .45, size = .15, seed = 5, shadow = .3 } = {}) {
  return procedural(phys({ color: '#f6fbff', metalness: 0, roughness, transmission: 1, thickness, ior: 1.31, attenuationColor: hex(tint), attenuationDistance: absorb, specularIntensity: 1, clearcoat: .4, clearcoatRoughness: .12 }, { shadowOpacity: shadow, glint: 'ice' }), {
    key: 'ice', uniforms: { uBu: U(bubbles), uCr: U(cracks), uCl: U(cloud), uBm: U(bumps), uSz: U(size), uSeed: U(seed) },
    main: `
    vec3 o = vec3(uSeed * 3.17);
    // surface: slow melt bumps + fine frost in the hollows
    float melt = gFbm(P / (uSz * .35) + o, 3, .5), fr = gFbm(P / .0009 + o, 2, .5);
    gH = (melt * .0016 + fr * .00012) * uBm; gRA = smoothstep(.0, -.3, melt) * .18 * uBm + fr * .05;
    gCC = melt * .0008 * uBm;
    // inside: march away from the eye, jittered per subframe (the subframes add up to a smooth result)
    vec3 rd = -normalize(E); float depth = uSz * .9, st = depth / 22., j = fract(gHash(vec3(gl_FragCoord.xy, uGlSeed * 7.3)) + uGlSeed * .618), a = 0.;
    for (int i = 0; i < 22; i++) { vec3 q = P + rd * (float(i) + j) * st; float d = 0.;
      float core = exp(-dot(q, q) / (uSz * uSz * .045)); d += core * uCl * .045 * (.55 + gNoise(q / (uSz * .12) + o));
      vec3 bc = q / .013 + o; vec3 ci = floor(bc), cf = fract(bc); vec3 h3 = gHash3(ci); float r = .07 + .12 * h3.z; float bd = length(cf - (.25 + .5 * h3)) - r;
      d += smoothstep(.04, -.04, bd) * step(.96 - .45 * core, h3.x) * uBu * .4;
      vec3 sq = normalize(q + 1e-5); float trail = smoothstep(.55, .9, gNoise(sq * 9. + o) * .5 + .5) * core; d += trail * uCl * .05;
      vec3 vr = gVor(q / (uSz * .42) + o * 1.7); float sheet = exp(-pow((vr.y - vr.x) / .03, 2.)) * step(.62, vr.z) * smoothstep(.75, .3, vr.x); d += sheet * uCr * .35;
      a += (1. - a) * clamp(d, 0., 1.); }
    gTr = 1. - a * .82; gEm = a * gIrr(normalize(vNormal)) * vec3(.80, .90, 1.) * .10;` });
}

// ============================================================ metals
// brushed / lathe-turned metal: brushed 0..1 = anisotropy along U; smudge 0..1 = faint handling marks (solid, no UVs).
// colour = F0, the colour of the reflection at normal incidence (brass and gold are pale, saturated golds, never ochre: a dark
// ochre F0 turns brown wherever the metal reflects something dim). lamp = how strongly the real lamps show (their highlight is
// also rolled off softly above `cap`, so a small hard key never blows the metal into a white blob; the stage's soft boxes in the
// environment give the big, shaped highlights).
function metal(name, { color, roughness, brushed, scale, seed, tarnish = 0, smudge = .5, lamp = .75, cap = 1.6 }) {
  const o = { color: tarnish ? mixHex(color, '#5d4a2c', tarnish * .5) : hex(color), metalness: 1, roughness };
  if (brushed > 0) { const t = maps.brushed(seed); Object.assign(o, { roughnessMap: rep(t.rough, scale), anisotropy: .5 * brushed, anisotropyRotation: 0 }); o.roughness = roughness / .9; }   // lines = anisotropy + roughness streaks (a normal map sparkles where UVs pinch)
  return procedural(phys(o, { glint: name }), {
    key: 'metal', uniforms: { uSm: U(smudge), uTa: U(tarnish), uSeed: U(seed), uLamp: U(lamp), uCap: U(cap) },
    main: `vec3 o = vec3(uSeed * 1.37); float s = gFbm(P / .035 + o, 4, .55), w = gFbm(P / .006 + o, 3, .5);
      gRA = (s * .10 + w * .03) * uSm; gH = w * .000012 * uSm; gDS = uLamp; gCap = uCap;
      float tn = smoothstep(.05, .35, gFbm(P / .02 + o * 2., 4, .55)) * uTa; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.55, .42, .30), tn); gRA += tn * .25;` });
}
export const brass = ({ color = '#ecc979', roughness = .22, brushed = .7, tarnish = 0, smudge = .5, scale = 2, seed = 11, lamp = .75, cap = 1.6 } = {}) => metal('brass', { color, roughness, brushed, tarnish, smudge, scale, seed, lamp, cap });
export const silver = ({ color = '#eeedea', roughness = .09, brushed = 0, tarnish = 0, smudge = .5, scale = 2, seed = 13, lamp = .75, cap = 1.8 } = {}) => metal('silver', { color, roughness, brushed, tarnish, smudge, scale, seed, lamp, cap });
export const copper = ({ color = '#f4ae8c', roughness = .2, brushed = .4, tarnish = 0, smudge = .5, scale = 2, seed = 17, lamp = .75, cap = 1.6 } = {}) => metal('copper', { color, roughness, brushed, tarnish, smudge, scale, seed, lamp, cap });

// gold leaf: square sheets (sheet = size in metres, 8 cm is the real size) laid in offset rows, overlapping seams, crinkled foil,
// every sheet a slightly different tone and sheen, the red bole showing through tiny breaks. Solid: needs no UVs.
export function goldLeaf({ color = '#f8d46e', roughness = .16, crinkle = .7, sheet = .055, breaks = .5, seed = 7, lamp = .75, cap = 1.6 } = {}) {
  return procedural(phys({ color: hex(color), metalness: 1, roughness }, { glint: 'goldLeaf' }), {
    key: 'leaf', uniforms: { uCk: U(crinkle), uSh: U(sheet), uBr: U(breaks), uSeed: U(seed), uBole: U(hex('#7a2f1c')), uLamp: U(lamp), uCap: U(cap) },
    main: `
    vec3 o = vec3(uSeed * 2.71); gDS = uLamp; gCap = uCap;
    // the sheets: pick the face plane the normal points along (a gilder lays each face), offset rows, ragged edges
    vec3 an = abs(NO); vec2 uv = an.x > an.y && an.x > an.z ? P.zy : an.y > an.z ? P.xz : P.xy; float pl = an.x > an.y && an.x > an.z ? 1. : an.y > an.z ? 2. : 3.;
    uv /= uSh; uv += vec2(gNoise(vec3(uv * 3.1, pl) + o), gNoise(vec3(uv * 3.1, pl + 9.) + o)) * .035;
    float row = floor(uv.y); uv.x += gHash(vec3(row, pl, 3.) + o) * .8; vec2 c = floor(uv), f = fract(uv);
    float id = gHash(vec3(c, pl) + o), e = min(min(f.x, 1. - f.x), min(f.y, 1. - f.y)), ew = FW / uSh;
    float seam = 1. - smoothstep(.0, .022 + ew, e), lip = exp(-pow((e - .012) / (.008 + ew), 2.));
    // crinkle: ridged foil wrinkles at two scales
    float cr = gRidge(P / .006 + o + id * 7., 4, .55), cr2 = gRidge(P / .0018 + o * 1.3, 2, .5);
    gH = (cr * .00007 + cr2 * .00002) * uCk + lip * .00004;
    vec3 tint = mix(vec3(1.03, .96, .86), vec3(.97, 1.0, 1.05), id); diffuseColor.rgb *= tint * (1. - .1 * seam);
    gRA = (id - .5) * .10 + cr2 * .10 * uCk + seam * .12;
    // tiny breaks where the bole shows (more along the seams)
    float br = smoothstep(.70, .76, gNoise(P / .0035 + o * 3.) + seam * .25 + gNoise(P / .03 + o) * .3) * uBr;
    diffuseColor.rgb = mix(diffuseColor.rgb, uBole, br); gMet = 1. - br; gRA += br * .5;` });
}

// ============================================================ ceramics + coatings
// porcelain: a soft, slightly warm white body under a thin hard glaze (clear coat with faint orange peel), a hint of light in the body
export function porcelain({ color = '#e9e2d6', roughness = .5, glaze = 1, peel = .5, glow = .15, gloss = 1, seed = 19 } = {}) {
  return procedural(phys({ color: hex(color), metalness: 0, roughness, clearcoat: glaze, clearcoatRoughness: .03, sheen: .18, sheenColor: hex('#fff1e0'), sheenRoughness: .6, specularIntensity: .5 }, { glint: 'porcelain' }), {
    key: 'porcelain', uniforms: { uPe: U(peel), uGl: U(glow), uSeed: U(seed), uGls: U(gloss) },
    main: `vec3 o = vec3(uSeed); gCCR = uGls; gCC = gFbm(P / .004 + o, 3, .5) * .00004 * uPe; diffuseColor.rgb *= 1. + .03 * gFbm(P / .05 + o, 3, .5);
      gEm = diffuseColor.rgb * gIrr(normalize(vNormal)) * .035 * uGl * vec3(1., .93, .84);` });
}
// ceramic glaze: a glassy coat with depth over a clay body. It pools thick and deep in the hollows (throwing rings, the foot, any
// inside turn), breaks thin and pale on rims and sharp edges where the body shows through, carries iron speckle, runs in faint
// drips, and its hard clear coat mirrors the soft boxes. pooling, breaking, rings (throwing rings, ringGap metres apart), speckle,
// drip, crackle 0..1; clay = the body colour seen at the breaks; clearcoat 0..1 (0 = a satin glaze)
// dip = height in metres (object space, from y = 0) of a raw, unglazed foot band with a soft wavy dip line (0 = glazed all over)
// clay = the body colour. null: thin spots take a tone from the glaze colour (toned toward a warm brown), so they never read as pale
// patches, and a raw `dip` foot is stoneware '#cdb594'; a colour sets both (terracotta '#b5653a', porcelain '#ece6da')
// gloss = how strongly the clear coat mirrors the environment (3: the stage's soft boxes and your `cards` read as shaped window
// highlights at ordinary strengths, k 4-10); 1 = the plain physical coat
export function glaze({ color = '#2f6f8f', roughness = .14, pooling = .6, breaking = .6, rings = .4, ringGap = .0065, speckle = .35, drip = .3, crackle = 0, clay = null, clearcoat = 1, dip = 0, gloss = 3, seed = 23 } = {}) {
  const c = hex(color), deep = new THREE.Color(Math.pow(c.r, 1.7), Math.pow(c.g, 1.7), Math.pow(c.b, 1.7)).multiplyScalar(.8);
  const body = clay ? hex(clay) : mixHex(color, '#6e4a2e', .42);
  return procedural(phys({ color: c, metalness: 0, roughness, clearcoat, clearcoatRoughness: .025, specularIntensity: .55, sheen: .12, sheenColor: mixHex(color, '#ffffff', .6), sheenRoughness: .4 }, { glint: 'glaze', cards: true }), {
    key: 'glaze', uniforms: { uPo: U(pooling), uBr: U(breaking), uRi: U(rings), uRg: U(ringGap), uSp: U(speckle), uDr: U(drip), uCk: U(crackle), uSeed: U(seed), uDeep: U(deep), uClay: U(clay ? hex(clay) : hex('#cdb594')), uThinC: U(body), uDip: U(dip), uGls: U(gloss) },
    main: `vec3 o = vec3(uSeed); vec3 N0 = normalize(NO);
      // signed curvature from the smooth normal (+ convex rims, - hollows), metres^-1
      vec3 dpx = dFdx(P), dpy = dFdy(P); float kx = dot(dFdx(N0), dpx) / max(dot(dpx, dpx), 1e-14), ky = dot(dFdy(N0), dpy) / max(dot(dpy, dpy), 1e-14), kc = (kx + ky) * .5;
      float convex = smoothstep(60., 380., kc), concave = smoothstep(40., 260., -kc);
      // throwing rings on the walls (the glaze fills their grooves), faint drips running down
      float wallW = 1. - smoothstep(.55, .9, abs(N0.y)), ph = P.y / uRg * 6.2832 + gNoise(P / .02 + o) * 2.2, ring = sin(ph) * wallW * uRi;
      float groove = pow(max(-sin(ph), 0.), 2.) * wallW * uRi, crest = pow(max(sin(ph), 0.), 8.) * wallW * uRi;
      float dr = smoothstep(.15, .45, gFbm(vec3(P.x / .0035, P.y / .05, P.z / .0035) + o * 2., 3, .5)) * wallW * uDr;
      float floorUp = smoothstep(.8, .97, N0.y) * (1. - convex);   // a flat floor facing up: the glaze pools there, never breaks thin
      float th = .52 + .16 * gFbm(P / .018 + o, 4, .55) * (1. - .6 * floorUp) + uPo * (.42 * concave + .16 * groove + .2 * floorUp) + .22 * dr - uBr * (.62 * convex + .12 * crest);
      th = clamp(th, 0., 1.);
      vec3 base = diffuseColor.rgb, thin = mix(uThinC, base, .38) * 1.08;
      vec3 col = th < .5 ? mix(thin, base, smoothstep(0., .5, th)) : mix(base, uDeep, smoothstep(.5, 1., th));
      // iron speckle: small dark dots with a warm halo where the glaze is thin
      float sn = gNoise(P / .0011 + o * 3.), sp = smoothstep(.36, .42, sn) * uSp, halo = smoothstep(.26, .36, sn) * uSp * (1. - th);
      col = mix(col, col * vec3(.82, .7, .55), halo * .5); col *= 1. - sp * .62;
      vec3 v = gVor(P / .012 + o); float cr = (1. - smoothstep(.0, .035 + FW / .012, v.y - v.x)) * uCk; col *= 1. - cr * .5;
      diffuseColor.rgb = col;
      gH = ring * .00004 + gFbm(P / .004 + o, 3, .5) * .000012; gCC = gFbm(P / .005 + o, 3, .5) * .000025 + ring * .00001;
      gCCk = mix(.35, 1., smoothstep(.12, .45, th)); gRA = (1. - th) * .18; gCCR = uGls;
      if (uDip > 0.) { float line = uDip + gNoise(P / .012 + o) * .0025 + gNoise(P / .003 + o) * .0006, raw = 1. - smoothstep(line - .0004, line + .0004, P.y), lip = exp(-pow((P.y - line - .0007) / .0006, 2.));
        float gr = gFbm(P / .0006 + o, 3, .5); diffuseColor.rgb = mix(diffuseColor.rgb * (1. - lip * .25), uClay * (.92 + .16 * gr) * (1. - smoothstep(.3, .45, sn) * .5 * uSp), raw);
        gCCk *= 1. - raw; gRA += raw * .62; gH += raw * gr * .00003 + lip * .00005; }` });
}
// coloured lacquer: rich pigment under a deep clear coat with faint orange peel; flake 0..1 = metallic sparkle (candy paint);
// clearcoat 0..1 (1 = a deep wet coat, .3 = eggshell, 0 = none) and coatRoughness for the coat's own gloss
export function lacquer({ color = '#b3261e', roughness = .35, peel = .5, flake = 0, clearcoat = 1, coatRoughness = .015, gloss = 1, seed = 47 } = {}) {
  return procedural(phys({ color: hex(color), metalness: 0, roughness, clearcoat, clearcoatRoughness: coatRoughness, specularIntensity: .7 }, { glint: 'lacquer' }), {
    key: 'lacquer', uniforms: { uPe: U(peel), uFl: U(flake), uSeed: U(seed), uGls: U(gloss) },
    main: `vec3 o = vec3(uSeed); gCCR = uGls; gCC = gFbm(P / .005 + o, 3, .5) * .00003 * uPe;
      vec3 v = gVor(P / .0007 + o); float fl = step(.55, v.z) * smoothstep(.45, .2, v.x) * uFl * (1. - smoothstep(.0004, .0012, FW));
      gMet = fl * .9; gRA = -fl * .2; gH = (v.z - .5) * fl * .00002;` });
}
// moulded plastic (keycaps, devices, toys, handles). finish: 'pbt' (dry matte with a fine sand grain), 'soft' (soft-touch: a
// velvety sheen, no hard highlight), 'satin' (low-gloss ABS), 'gloss' (polished ABS). grain 0..1 = the texture of the mould;
// clearcoat 0..1 adds a clear layer on top (a varnished toy, a printed glossy legend)
export function plastic({ color = '#e8e4dc', finish = 'pbt', roughness = null, grain = .6, clearcoat = 0, coatRoughness = .06, seed = 67 } = {}) {
  const [r0, si, sh] = { pbt: [.6, .42, .08], soft: [.74, .28, .45], satin: [.36, .55, .05], gloss: [.1, .75, 0] }[finish] || [.5, .5, 0];
  return procedural(phys({ color: hex(color), metalness: 0, roughness: roughness ?? r0, specularIntensity: si, sheen: sh, sheenColor: mixHex(color, '#ffffff', .45), sheenRoughness: .5, clearcoat, clearcoatRoughness: coatRoughness }, { glint: 'plastic' }), {
    key: 'plastic', uniforms: { uGr: U(grain), uSeed: U(seed) },
    main: `vec3 o = vec3(uSeed); float g = gFbm(P / .00028 + o, 3, .55), m = gFbm(P / .03 + o, 3, .5);
      gH = g * .0000045 * uGr; gRA = g * .07 * uGr; diffuseColor.rgb *= 1. + .025 * m;` });
}
// black glass: deep glossy black, mirror-like reflections (screens, tiles, plinths)
export function blackGlass({ roughness = .02, tint = '#060608' } = {}) {
  return phys({ color: hex(tint), metalness: 0, roughness, clearcoat: 1, clearcoatRoughness: .01, ior: 1.52, specularIntensity: 1 }, { glint: 'blackGlass' });
}

// ============================================================ cloth + paper + clay
// satin: opaque, a deep colour with a bright sheen drawn out along the threads (U); the highlight sits on the folds, never jelly-like
export function satin({ color = '#7a1a38', sheen = 1, roughness = .3, scale = 3, seed = 29, side = THREE.FrontSide } = {}) {
  const t = maps.weave(seed);
  // procedural only for the UV pinch fade (threads and the anisotropic sheen fade out where U crowds into a point: no ring at a pole)
  return procedural(phys({ color: mixHex(color, '#000000', .12), metalness: 0, roughness, sheen, sheenColor: mixHex(color, '#ffe9f0', .55), sheenRoughness: .28, anisotropy: .7, anisotropyRotation: 0, specularIntensity: .8, specularColor: mixHex(color, '#ffffff', .55), normalMap: rep(t.normal, scale), normalScale: new THREE.Vector2(.15, .15), side }, { glint: 'satin' }), {
    key: 'satin', uniforms: { uSeed: U(seed) }, main: `diffuseColor.rgb *= 1. + .04 * gFbm(P / .04 + vec3(uSeed), 3, .5);` });
}
// felt: matte wool, dense tangled fibres with a soft bright sheen on the rim, faint mottling and pilling
export function felt({ color = '#35588f', fuzz = 1, fibre = .9, seed = 31 } = {}) {
  const t = maps.felt(seed);
  return procedural(phys({ color: hex(color), metalness: 0, roughness: 1, sheen: fuzz, sheenColor: mixHex(color, '#ffffff', .62), sheenRoughness: .45, specularIntensity: .15 }, { glint: 'felt' }), {
    key: 'felt', uniforms: { uFt: U(t.height), uFi: U(fibre), uSeed: U(seed) },
    main: `vec3 o = vec3(uSeed); float fib = gTri(uFt, P, NO, 1. / .028).r, mot = gFbm(P / .009 + o, 5, .6), clump = gRidge(P / .003 + o, 3, .55);
      gH = ((fib - .5) * .0003 + clump * .00012 + mot * .0004) * uFi; diffuseColor.rgb *= (.8 + .4 * fib) * (1. + .6 * mot) * (.82 + .3 * clump);` });
}
// paper: a thin sheet of fibres. Matte with a faint grazing sheen, a soft fibre texture, a slight cockle (no sheet is dead flat),
// and real translucency: a lamp or the sun BEHIND the sheet comes through it warm, showing the cloudy formation of the fibres and
// the print of the other side (show-through). Printed text sits in the paper: the ink soaks unevenly into the fibres, keeps their
// texture and blocks the light coming through. Shadows are right on both sides of the sheet (thin).
//   translucency 0..1  how much light a lamp behind the sheet sends through (.35 = office paper, .6 = thin washi, .1 = card)
//   light              the colour of that light (paper warms what it lets through)
//   print / verso      canvas or texture printed on the front / back face (UV); versoFlip mirrors the back's U (a page read
//                      from the other side). show 0..1 = how much the other side's print shows through when back-lit
//   cockle 0..1        the soft waviness of a real sheet; crease 0..1 = how much a fold line (creased() geometry) shows
export function paper({ color = '#f2eee5', fibers = 1, seed = 41, side = THREE.DoubleSide, translucency = .35, light = '#ffdcae', print = null, verso = null, versoFlip = true,
  show = .35, cockle = .5, crease = .6, roughness = .88 } = {}) {
  const t = maps.paper(seed), asTex = c => !c ? null : c.isTexture ? c : canvasTex(c);
  let pr = asTex(print); const vs = asTex(verso);
  if (!pr && vs) { pr = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); pr.colorSpace = THREE.SRGBColorSpace; pr.needsUpdate = true; }
  const m = phys({ color: hex(color), metalness: 0, roughness, sheen: .25, sheenColor: hex('#ffffff'), sheenRoughness: .6, specularIntensity: .35, side, map: pr }, { glint: 'paper' });
  return procedural(m, {
    key: 'paper2', thin: true,
    uniforms: { uPt: U(t.height), uFi: U(fibers), uSeed: U(seed), uTrn: U(translucency), uTl: U(hex(light)), uVs: U(vs || pr || t.height), uHasVs: U(vs ? 1 : 0), uVsF: U(versoFlip ? 1 : 0), uShow: U(show), uCk: U(cockle), uCr: U(crease) },
    main: `vec3 o = vec3(uSeed); float fib = gTri(uPt, P, NO, 1. / .06).r, cl = gFbm(P / .012 + o, 4, .55), ck = gFbm(P / .028 + o * 1.7, 3, .5);
      vec3 inkV = vec3(1.), inkO = vec3(1.);
#ifdef USE_MAP
      { vec3 inkF = texture2D(map, vMapUv).rgb, inkB = uHasVs > .5 ? texture2D(uVs, vec2(uVsF > .5 ? 1. - vMapUv.x : vMapUv.x, vMapUv.y)).rgb : vec3(1.);
        inkV = gl_FrontFacing ? inkF : inkB; inkO = gl_FrontFacing ? inkB : inkF;
        // ink soaks into the fibres: a little uneven, thinner on the fibre tops
        float soak = .86 + .28 * fib; inkV = mix(vec3(1.), inkV, clamp(soak, 0., 1.)); diffuseColor.rgb = diffuse * inkV; }
#endif
      float ink = 1. - dot(inkV, vec3(.3333));
      float cr = abs(vGCr), fold = smoothstep(.55, 1., cr);
      gH = ((fib - .5) * .00012 + cl * .00008) * uFi + ck * .00035 * uCk;
      diffuseColor.rgb *= 1. - .05 * cl - .03 * (fib - .5) - .06 * fold * uCr;
      gRA = -.12 * ink - .1 * fold * uCr;
      // the light through the sheet: denser fibre clumps hold it back (the cloudy formation shows), ink blocks it, the other
      // side's print shows as a faint mirrored shadow
      float dens = clamp(1. + 1.1 * cl + .5 * (fib - .5) + .25 * fold, .35, 2.);
      gBT = uTl * uTrn * diffuse * inkV * mix(vec3(1.), inkO, uShow) / dens;
      vec3 nV = normalize(vNormal) * (gl_FrontFacing ? 1. : -1.);
      gEm += gBT * gIrr(-nV) * RECIPROCAL_PI;` });
}
// matte clay / plasticine: soft hand-made dents, tiny pits, a faint fingerprint sheen
export function clay({ color = '#cf7650', roughness = .7, prints = .6, seed = 43 } = {}) {
  return procedural(phys({ color: hex(color), metalness: 0, roughness, sheen: .25, sheenColor: mixHex(color, '#ffffff', .5), sheenRoughness: .7, specularIntensity: .45 }, { glint: 'clay' }), {
    key: 'clay', uniforms: { uPr: U(prints), uSeed: U(seed) },
    main: `vec3 o = vec3(uSeed); float b = gFbm(P / .03 + o, 4, .5), d = gFbm(P / .008 + o, 3, .5), pit = smoothstep(.32, .42, gNoise(P / .0012 + o));
      float fp = sin(length((P - vec3(.02, .03, .05)) / .00045) + gNoise(P / .004) * 3.) * smoothstep(.2, .45, gFbm(P / .02 + o * 3., 2, .5));
      gH = (b * .0012 + d * .00025 - pit * .00006 + fp * .000006) * uPr; gRA = d * .08 + pit * .1; diffuseColor.rgb *= 1. + .05 * b;` });
}

// ============================================================ wood (solid 3D grain)
// species oak | paleOak | walnut | maple | ash | cherry | ebony; finish raw | oil | varnish | lacquer.
// The grain is a real log: growth rings round a pith line (axis 'x' | 'y' | 'z' = the grain direction in the object), warped
// slowly, with uneven ring widths, latewood lines that fade in and out (broken rings), pores along the grain, medullary rays where
// the face is quarter-sawn, long colour streaks, grey mineral streaks (walnut) and a soft chatoyance that moves with the camera.
//   figure 'cathedral' (flat-sawn: nested arches, the default) | 'straight' (quarter / rift-sawn: calm parallel lines) | 'burl' (swirls + eyes)
//   contrast 0..1 (how strongly the rings show; species default), grain = ring width (m), pith / slope: where the log's centre runs
//   (in the two other axes, m, and its drift per metre along the grain), planks: [width, length] (m) glues the surface from boards,
//   each its own log and tone, with fine seams (a table top, a floor); the boards run along the grain and lie side by side across
//   the horizontal axis that is left (axis 'x': across z).
export function wood({ species = 'oak', finish = 'oil', axis = 'x', figure = 'cathedral', contrast = null, pith = null, slope = null, grain = 0, planks = null,
  seed = 37, scale = 1, chatoyance = .5, color = null } = {}) {
  if (typeof figure === 'number') figure = 'cathedral';   // old API: figure was a colour-wave strength
  const S = WOOD[species] || WOOD.oak, Fn = { raw: [.78, 0, .3], oil: [.55, .35, .22], varnish: [.5, .9, .06], lacquer: [.45, 1, .03] }[finish] || [.55, .35, .22];
  const ax = { x: 0, y: 1, z: 2 }[axis] ?? 0, fm = { straight: 0, cathedral: 1, burl: 2 }[figure] ?? 1;
  let pi = pith || (fm === 0 ? [-.05, 1.6] : [-.24, .02]), sl = slope || (fm === 0 ? [.004, .01] : [.045, .015]);
  if (!pith && ax === 2) pi = [pi[1], pi[0]]; if (!slope && ax === 2) sl = [sl[1], sl[0]];   // axis z: the depth below a top face is the second cross axis
  const L = color ? hex(color) : hex(S.light), D = color ? hex(color).multiplyScalar(.45) : hex(S.dark);
  return procedural(phys({ color: '#ffffff', metalness: 0, roughness: Fn[0], clearcoat: Fn[1], clearcoatRoughness: Fn[2], specularIntensity: .5 }, { glint: 'wood' }), {
    key: 'wood2', uniforms: { uL: U(L), uD: U(D), uRg: U((grain || S.ring) * scale), uPo: U(S.pore), uRy: U(S.ray), uFg: U(S.figure), uCt: U(contrast ?? S.contrast), uMn: U(S.mineral),
      uAx: U(ax), uFm: U(fm), uPi: U(new THREE.Vector2(...pi)), uSl: U(new THREE.Vector2(...sl)), uPk: U(new THREE.Vector2(...(planks || [0, 0]))), uCh: U(chatoyance), uVn: U(Fn[1]), uSeed: U(seed) },
    main: `
    vec3 o = vec3(uSeed * 1.91);
    vec3 q = uAx < .5 ? P.xyz : uAx < 1.5 ? P.yzx : P.zxy, nq = uAx < .5 ? NO.xyz : uAx < 1.5 ? NO.yzx : NO.zxy;   // q.x runs along the grain
    vec3 gd = uAx < .5 ? vec3(1., 0., 0.) : uAx < 1.5 ? vec3(0., 1., 0.) : vec3(0., 0., 1.);
    // ---- boards: side by side across the horizontal axis that is left, ends staggered; each board is its own log and tone
    float pid = 0., seam = 0.; vec2 pith = uPi, slope = uSl;
    if (uPk.x > 0.) { bool acZ = uAx < 1.5; float cw = acZ ? q.z : q.y, u = cw / uPk.x, row = floor(u);
      float al = q.x / max(uPk.y, .01) + gHash(vec3(row, 3.1, o.x)) * 5.; float cl = floor(al); pid = row * 17.3 + cl * 5.7 + 1.;
      float h1 = gHash(vec3(pid, 1., o.x)), h2 = gHash(vec3(pid, 2., o.x)), h3 = gHash(vec3(pid, 3., o.x));
      float cen = (row + .5) * uPk.x, dep = acZ ? uPi.x : uPi.y;
      vec2 dc = h1 < .3 ? vec2(dep * .3, cen + sign(h2 - .5) * 1.4)                       // a third of the boards are quarter-sawn (calm lines)
                        : vec2(dep * (.7 + .6 * h3), cen + (h2 - .5) * uPk.x * .8);       // the rest flat-sawn: a cathedral somewhere across the board
      pith = acZ ? dc : dc.yx;
      slope = uSl * (h2 < .5 ? -1. : 1.) * (.6 + .8 * h3); o += vec3(h1, h2, h3) * 41.;
      float ex = min(fract(u), 1. - fract(u)) * uPk.x, ey = min(fract(al), 1. - fract(al)) * uPk.y, pw = FW * .7;
      seam = max(1. - smoothstep(.0002, .0006 + pw, ex), (1. - smoothstep(.0002, .0006 + pw, ey)) * .9); }
    // ---- rings round the pith line, the log wanders slowly (a few rings), ring widths vary year to year
    vec2 rp = q.yz - pith - slope * q.x;
    vec3 wq = vec3(q.x / .45, rp / .07) + o;
    rp += vec2(gFbm(wq, 3, .5), gFbm(wq + 5.3, 3, .5)) * uRg * 4.5;
    float r0 = length(rp), ang = atan(rp.y, rp.x), rr = r0 / uRg;
    rr += 1.6 * gNoise(vec3(rr * .11, 0., o.y)) + .15 * gNoise(vec3(rr * .5, ang * .6, o.z));
    float eye = 0.;
    if (uFm > 1.5) { vec3 bw = P / .028 + o; vec3 w3 = vec3(gFbm(bw, 4, .55), gFbm(bw + 3.1, 4, .55), gFbm(bw + 7.7, 4, .55));   // burl: swirls round many small eyes
      vec3 v = gVor(P / .016 + w3 * 1.3 + o); rr = (v.x * .016 + gFbm(P / .006 + o, 3, .5) * .003) / uRg; eye = 1. - smoothstep(.05, .16, v.x); }
    float f = fract(rr), ri = floor(rr), fr = fwidth(rr);
    // a ring: light early wood, a gradual turn to darker late wood, a crisp start of the next year; the line fades in and out along the grain
    float late = (.35 * smoothstep(.3, .8, f) + .65 * smoothstep(.78, .975, f)) * (1. - smoothstep(.975, 1., f)) * (.55 + .45 * gHash(vec3(ri, o.x, 2.)));   // darkens towards a crisp year line
    late *= .45 + .55 * smoothstep(-.35, .3, gNoise(vec3(q.x / .09, rr * .35, o.z)));
    late = mix(late, .3, smoothstep(.25, .7, fr));                      // rings finer than a pixel average out (no moire)
    // ---- colour: board-scale tone, long streaks along the grain, the rings on top (contrast), grey mineral streaks
    float base = gFbm(P / .3 + o, 3, .5), streak = gFbm(vec3(q.x / .3, q.yz / .009) + o * 2., 4, .6), fine = gFbm(vec3(q.x / .05, q.yz / .0016) + o * 3., 3, .55);
    float tone = .42 + base * .5 + streak * .7 * uFg + fine * .18 + (late - .3) * uCt * 1.5 + eye * .5;
    vec3 col = mix(uL, uD, clamp(tone, 0., 1.));
    float mn = smoothstep(.25, .45, gNoise(vec3(q.x / .5, q.yz / .006) + o * 4.)) * uMn; col = mix(col, col * vec3(.74, .7, .74), mn * .6);
    col *= 1. + (gHash(vec3(pid, 7., o.y)) - .5) * .16 * step(.5, pid);   // boards differ a little in tone
    // ---- pores: fine dark dashes along the grain, denser at the start of each ring; seen only when bigger than a pixel
    float pn = gNoise(vec3(q.x / .0032, q.yz / .00026) + o), pk = 1. - smoothstep(.00014, .00045, FW);
    float pores = smoothstep(.2, .36, pn) * uPo * (.45 + .75 * (1. - smoothstep(0., .25, f)));
    col *= 1. - pores * .42 * pk - uPo * .05 * (1. - pk);
    // ---- rays: thin pale flecks across the rings, showing where the face contains the radius (quarter-sawn)
    vec2 nc = nq.yz, rd = rp / max(r0, 1e-6); float rad = 1. - abs(dot(normalize(nc + 1e-5), rd)) * step(.05, length(nc));
    float ray = smoothstep(.3, .48, gNoise(vec3(q.x / .011, ang * r0 / .0008, r0 / .03) + o * 3.)) * uRy * mix(.25, 1., rad) * (1. - smoothstep(.0003, .0011, FW));
    col = mix(col, uL * 1.12, ray * .5);
    // ---- chatoyance: the fibres undulate, so bands brighten and darken as the camera moves
    float tilt = gFbm(vec3(q.x / .025, rp / .012) + o * 5., 2, .5); col *= 1. + uCh * .35 * tilt * dot(normalize(E), gd);
    col *= 1. - seam * .55;
    diffuseColor.rgb = col;
    gRA = pores * .2 * pk - late * .04 + seam * .25 - ray * .05;
    gH = -pores * .00005 * pk + fine * .000006 - seam * .0003;
    gCC = gFbm(P / .005 + o, 3, .5) * .00003 * uVn - seam * .0003;` });
}

// ============================================================ glass vessels: thick walls, a real cavity, a liquid inside
// M.vessel(shape, opts) builds a bottle / tumbler / jar as one Group: a closed glass shell (outer wall, a rounded lip, the inner
// wall, a thick base) and, if asked, the liquid inside. Both shaders know the shape, so every pixel traces its own path:
//   glass   tint by the length of glass the eye looks through (clear walls, green-blue edges and base), refraction by that length
//           (a solid band along each side where the eye misses the cavity, the thick base acts as a lens), total internal
//           reflection near the edges (bright and dark bands), the far inner wall reflecting the room (soft inner reflections)
//   liquid  coloured by absorption along the real path (deep where thick, light at the edges, never a flat panel), a reflecting
//           surface with a bright meniscus line where it meets the glass, side walls deeper, the level animatable
// shape: [[r, y], ...]                       a round profile from the bottom up (r = radius, metres; y = 0 is the floor)
//        { profile, sides: 8, corner: .25 }  a faceted prism (r = distance to a flat face; corner 0..1 rounds the facet edges)
//        { box: [w, h, d], corner: .006 }    a rectangular block (corner radius in metres); add neck: [radius, height] for a bottle
//        { profile, aspect: .6, corner: .2 } a rounded rectangle section (half width r, depth r * aspect)
//        a third number in a profile point blends the section into a circle there (1 = round): [.009, .07, 1] for a round neck
// opts: wall (m), base (bottom thickness, m), bevel (edge radius, m), segments, glass: { tint, absorb, ior, inner }, cap: false,
//       liquid: { color, level 0..1 of the inner height (or levelY in metres), density (1 = you see `color` looking straight
//       through its depth; thinner paths are lighter, longer ones deeper), ior, meniscus (m), glow }
// Returns a Group with .glass, .liquid, .levelY (metres) and .setLevel(fraction). Scale it uniformly only.
const SECT = { round: 0, rect: 1, poly: 2 };
function secSD(x, z, k, S) { const dc = Math.hypot(x, z) - 1; let ds = dc;
  if (S.kind === 1) { const hx = 1 - S.corner, hz = S.aspect - S.corner, dx = Math.abs(x) - hx, dz = Math.abs(z) - hz; ds = Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0) - S.corner; }
  else if (S.kind === 2) { const an = Math.PI / S.sides; let a = Math.atan2(z, x); a = ((a + an) % (2 * an) + 2 * an) % (2 * an) - an; const L = Math.hypot(x, z), px = L * Math.cos(a), py = Math.abs(L * Math.sin(a)), ap = 1 - S.corner, he = ap * Math.tan(an), ex = px - ap, ey = py - Math.min(Math.max(py, 0), he); ds = Math.hypot(ex, ey) * Math.sign(ex) - S.corner; }
  return ds + (dc - ds) * k; }
const secR = (th, k, S) => { if (S.kind === 0 || k >= 1) return 1; const c = Math.cos(th), s = Math.sin(th); let lo = .05, hi = 3; for (let i = 0; i < 34; i++) { const m = (lo + hi) / 2; if (secSD(m * c, m * s, k, S) > 0) hi = m; else lo = m; } return (lo + hi) / 2; };
// round the corners of a polyline [[r, y, k], ...] with arcs of radius R (shorter where the segments are short)
function fillet(pl, R, steps = 7) { if (!(R > 0)) return pl; const o = [pl[0]];
  for (let i = 1; i < pl.length - 1; i++) { const A = pl[i - 1], B = pl[i], C = pl[i + 1]; let ux = A[0] - B[0], uy = A[1] - B[1], vx = C[0] - B[0], vy = C[1] - B[1]; const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
    if (lu < 1e-9 || lv < 1e-9) { o.push(B); continue; } ux /= lu; uy /= lu; vx /= lv; vy /= lv; const th = Math.acos(Math.max(-1, Math.min(1, ux * vx + uy * vy)));
    if (th > Math.PI * .97) { o.push(B); continue; } let td = R / Math.tan(th / 2); td = Math.min(td, lu * .48, lv * .48); const r = td * Math.tan(th / 2);
    let bx = ux + vx, by = uy + vy; const lb = Math.hypot(bx, by); bx /= lb; by /= lb; const cd = r / Math.sin(th / 2), cx = B[0] + bx * cd, cy = B[1] + by * cd;
    const a0 = Math.atan2(B[1] + uy * td - cy, B[0] + ux * td - cx), a1 = Math.atan2(B[1] + vy * td - cy, B[0] + vx * td - cx); let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    for (let s = 0; s <= steps; s++) { const a = a0 + da * s / steps; o.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, B[2]]); } }
  o.push(pl[pl.length - 1]); return o; }
function densify(pl, maxL) { const o = [pl[0]]; for (let i = 1; i < pl.length; i++) { const A = pl[i - 1], B = pl[i], n = Math.max(1, Math.ceil(Math.hypot(B[0] - A[0], B[1] - A[1]) / maxL)); for (let s = 1; s <= n; s++) { const t = s / n; o.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]); } } return o; }
// offset a profile polyline sideways by w (to the left of its direction: inwards for a wall drawn bottom-up), mitred corners
function offsetPl(pl, w) { const nrm = (a, b) => { let tr = b[0] - a[0], ty = b[1] - a[1]; const l = Math.hypot(tr, ty) || 1; return [-ty / l, tr / l]; };
  return pl.map((p, i) => { const n1 = i > 0 ? nrm(pl[i - 1], p) : null, n2 = i < pl.length - 1 ? nrm(p, pl[i + 1]) : null; let m;
    if (n1 && n2) { const dd = 1 + n1[0] * n2[0] + n1[1] * n2[1], k = 1 / Math.max(dd, .2); m = [(n1[0] + n2[0]) * k, (n1[1] + n2[1]) * k]; } else m = n1 || n2;
    return [p[0] + m[0] * w, p[1] + m[1] * w, p[2]]; }); }
// a surface of revolution of the polyline with the section shape; rows = profile points, wrap-around columns, smooth normals
function revolve(pl, S, seg) {
  const n = pl.length, pos = new Float32Array(n * seg * 3), uv = new Float32Array(n * seg * 2), L = [0]; for (let i = 1; i < n; i++) L.push(L[i - 1] + Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]));
  const kCache = new Map(), rows = k => { const key = Math.round(k * 200); if (!kCache.has(key)) { const a = new Float32Array(seg); for (let j = 0; j < seg; j++) a[j] = secR(j / seg * Math.PI * 2, key / 200, S); kCache.set(key, a); } return kCache.get(key); };
  for (let i = 0; i < n; i++) { const [r, y, k] = pl[i], R = rows(k); for (let j = 0; j < seg; j++) { const th = j / seg * Math.PI * 2, q = (i * seg + j); pos[q * 3] = r * R[j] * Math.cos(th); pos[q * 3 + 1] = y; pos[q * 3 + 2] = r * R[j] * Math.sin(th); uv[q * 2] = j / seg; uv[q * 2 + 1] = L[i] / L[n - 1]; } }
  const idx = []; for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) { const a = i * seg + j, b = i * seg + (j + 1) % seg, c = (i + 1) * seg + (j + 1) % seg, d = (i + 1) * seg + j; idx.push(a, b, d, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  // outward: the faces along the widest, steepest stretch of the profile must face away from the axis (vote over all of them)
  let vote = 0; const best = Math.max(...pl.map(p => p[0]));
  for (let i = 0; i < n - 1; i++) { if (Math.min(pl[i][0], pl[i + 1][0]) < best * .9 || Math.abs(pl[i + 1][1] - pl[i][1]) < Math.abs(pl[i + 1][0] - pl[i][0])) continue;
    for (let j = 0; j < seg; j += Math.max(1, seg >> 4)) { const t = (i * seg + j) * 6, A = idx[t] * 3, B = idx[t + 1] * 3, C = idx[t + 2] * 3;
      const ax = pos[A] - pos[B], ay = pos[A + 1] - pos[B + 1], az = pos[A + 2] - pos[B + 2], cx = pos[C] - pos[B], cy = pos[C + 1] - pos[B + 1], cz = pos[C + 2] - pos[B + 2];
      const nx = cy * az - cz * ay, nz = cx * ay - cy * ax; vote += Math.sign(nx * pos[A] + nz * pos[A + 2]) * (pl[i + 1][1] > pl[i][1] ? 1 : -1); } }
  // rows climbing the outside face outwards; rows coming down an inside wall face the cavity (towards the axis): both count as right
  if (vote < 0) { for (let t = 0; t < idx.length; t += 3) { const x = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = x; } g.setIndex(idx); g.computeVertexNormals(); }
  g.computeBoundingBox(); g.computeBoundingSphere(); return g; }
// the radius of a polyline at height y (the largest crossing), with its section blend
function radiusAt(pl, y) { let r = 0, k = 0; for (let i = 1; i < pl.length; i++) { const A = pl[i - 1], B = pl[i]; const lo = Math.min(A[1], B[1]), hi = Math.max(A[1], B[1]); if (y < lo || y > hi) continue; const t = hi - lo < 1e-9 ? 1 : (y - A[1]) / (B[1] - A[1]); const rr = A[0] + (B[0] - A[0]) * t; if (rr > r) { r = rr; k = A[2] + (B[2] - A[2]) * t; } } return [r, k]; }
const VESSEL_GL = /* glsl */`
float vSec(vec2 q, float k){ float dc = length(q) - 1., ds = dc;
  if (uVs.x > .5 && uVs.x < 1.5) { vec2 dd = abs(q) - (vec2(1., uVs.y) - uVs.z); ds = length(max(dd, 0.)) + min(max(dd.x, dd.y), 0.) - uVs.z; }
  else if (uVs.x > 1.5) { float an = 3.14159265 / uVs.w, a = atan(q.y, q.x); a = mod(a + an, 2. * an) - an; vec2 p = length(q) * vec2(cos(a), abs(sin(a))); float ap = 1. - uVs.z; vec2 e = p - vec2(ap, clamp(p.y, 0., ap * tan(an))); ds = length(e) * sign(e.x) - uVs.z; }
  return mix(ds, dc, k); }
// x: distance to the outside of the glass (< 0 inside the glass or the cavity), y: distance to the cavity wall (< 0 in the cavity)
vec2 vSD(vec3 q){ vec4 pr = texture2D(uVp, vec2((q.y - uVr.x) / (uVr.y - uVr.x), .5)); if (q.y < uVr.x || q.y > uVr.y) return vec2(1.);
  return vec2(pr.x > 1e-5 ? vSec(q.xz / pr.x, pr.z) * pr.x : 1., pr.y > 1e-5 ? vSec(q.xz / pr.y, pr.z) * pr.y : 1.); }
vec3 vGrad(vec3 q, int w){ vec2 e = vec2(uVr.w * .004, 0.); if (w == 0) return normalize(vec3(vSD(q + e.xyy).x - vSD(q - e.xyy).x, vSD(q + e.yxy).x - vSD(q - e.yxy).x, vSD(q + e.yyx).x - vSD(q - e.yyx).x));
  return normalize(vec3(vSD(q + e.xyy).y - vSD(q - e.xyy).y, vSD(q + e.yxy).y - vSD(q - e.yxy).y, vSD(q + e.yyx).y - vSD(q - e.yyx).y)); }
// the light of the stage's lamps (sun, key, spots) arriving here, unshadowed: a liquid scatters a little of it inside
vec3 vLampIn(vec3 pv){ vec3 s = vec3(0.);
#if NUM_DIR_LIGHTS > 0
  for (int i = 0; i < NUM_DIR_LIGHTS; i++) s += directionalLights[i].color;
#endif
#if NUM_SPOT_LIGHTS > 0
  for (int i = 0; i < NUM_SPOT_LIGHTS; i++) { vec3 l = normalize(spotLights[i].position - pv); s += spotLights[i].color * smoothstep(spotLights[i].coneCos, spotLights[i].penumbraCos, dot(l, spotLights[i].direction)); }
#endif
  return s; }
// how far a ray from o along d runs before it leaves the vessel's box
float vExit(vec3 o, vec3 d){ vec3 dd = d + vec3(1e-6), b0 = vec3(-uVb.x, uVr.x, -uVb.y), b1 = vec3(uVb.x, uVr.y, uVb.y), t1 = (b0 - o) / dd, t2 = (b1 - o) / dd, tf = max(t1, t2); return max(0., min(min(tf.x, tf.y), tf.z)); }
`;
export function vessel(shape, { wall = .0025, base = null, bevel = null, segments = null, lip = true, glass: G = {}, liquid: Lq = null } = {}) {
  // ---- the profile and the section
  let pl, S = { kind: 0, aspect: 1, corner: 0, sides: 6 };
  if (Array.isArray(shape)) pl = shape;
  else if (shape.box) { const [w, h, d] = shape.box, hw = w / 2; S = { kind: 1, aspect: d / w, corner: Math.min(.95, (shape.corner ?? Math.min(hw, d / 2) * .25) / hw), sides: 4 };
    pl = [[hw, 0], [hw, h]]; if (shape.neck) { const [nr, nh] = shape.neck; pl = [[hw, 0, 0], [hw, h, 0], [nr, h, 1], [nr, h + nh, 1]]; } }
  else { pl = shape.profile; if (shape.sides) S = { kind: 2, aspect: 1, corner: shape.corner ?? .2, sides: shape.sides }; else if (shape.aspect) S = { kind: 1, aspect: shape.aspect, corner: shape.corner ?? .2, sides: 4 }; }
  pl = pl.map(p => [p[0], p[1], p[2] ?? 0]);
  const H = Math.max(...pl.map(p => p[1])) - pl[0][1], rmax = Math.max(...pl.map(p => p[0]));
  base = base ?? Math.max(wall * 2.5, H * .06); bevel = bevel ?? Math.max(wall * .9, rmax * .08);
  const seg = segments ?? (S.kind === 0 ? 160 : 224);
  if (pl[0][0] > 1e-5) pl.unshift([0, pl[0][1], pl[0][2]]);
  const outer = fillet(pl, bevel, 8);
  // inner wall: the outer wall offset inwards, cut at the top of the base, its floor corner rounded generously
  let inner = offsetPl(pl.slice(1), wall), y0 = pl[0][1], yb = y0 + base, ci = inner.findIndex(p => p[1] >= yb);
  if (ci < 0) throw new Error('vessel: base is thicker than the vessel');
  if (ci > 0) { const A = inner[ci - 1], B = inner[ci], t = (yb - A[1]) / (B[1] - A[1]); inner = [[A[0] + (B[0] - A[0]) * t, yb, A[2]], ...inner.slice(ci)]; } else inner = [[inner[0][0], yb, inner[0][2]], ...inner];
  inner = inner.map(p => [Math.max(p[0], wall * .6), p[1], p[2]]); inner.unshift([0, yb, inner[0][2]]); inner = fillet(inner, Math.max(bevel, wall) * 1.6, 8);
  const top = outer[outer.length - 1], itop = inner[inner.length - 1], lipPts = [];
  if (lip) { const cx = (top[0] + itop[0]) / 2, cy = Math.max(top[1], itop[1]), rr = (top[0] - itop[0]) / 2; for (let s = 1; s < 12; s++) { const a = s / 12 * Math.PI; lipPts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * .9, top[2]]); } }
  const closed = densify([...outer, ...lipPts, ...inner.slice().reverse()], H / 90);
  const shellG = revolve(closed, S, seg);
  // ---- the shape table the shaders read: outer radius, cavity radius, section blend over height
  const NT = 256, y1 = Math.max(...closed.map(p => p[1])), tab = new Uint16Array(NT * 4);
  for (let i = 0; i < NT; i++) { const y = y0 + (y1 - y0) * (i + .5) / NT, [ro, k] = radiusAt(outer, y), ri = y >= yb ? radiusAt(inner, y)[0] : 0;
    tab[i * 4] = THREE.DataUtils.toHalfFloat(ro); tab[i * 4 + 1] = THREE.DataUtils.toHalfFloat(ri); tab[i * 4 + 2] = THREE.DataUtils.toHalfFloat(k); tab[i * 4 + 3] = THREE.DataUtils.toHalfFloat(1); }
  const tex = new THREE.DataTexture(tab, NT, 1, THREE.RGBAFormat, THREE.HalfFloatType); tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;
  const bx = S.kind === 2 ? rmax / Math.cos(Math.PI / S.sides) : rmax, bz = S.kind === 1 ? rmax * S.aspect : bx;
  const span = Math.hypot(2 * bx, 2 * bz, y1 - y0);
  const ytopIn = itop[1], levelOf = f => yb + (ytopIn - yb) * f;
  let levelY = Lq ? (Lq.levelY ?? levelOf(Lq.level ?? .7)) : -1e3;
  const shared = { uVp: U(tex), uVr: U(new THREE.Vector4(y0, y1, 0, span)), uVs: U(new THREE.Vector4(S.kind, S.aspect, S.corner, S.sides)), uVb: U(new THREE.Vector2(bx * 1.02, bz * 1.02)), uLev: U(levelY) };
  // ---- glass
  const Gk = { tint: '#e2eeea', absorb: .07, ior: 1.5, roughness: 0, inner: .9, liquidLens: .55, edge: '#585d5e', flat: S.kind === 0 ? 1 : .6, lamp: .85, cap: 1.3, roll: 1.5, ...G }, tl = hex(Gk.tint);
  const sig = new THREE.Vector3(-Math.log(Math.max(tl.r, 1e-3)) / Gk.absorb, -Math.log(Math.max(tl.g, 1e-3)) / Gk.absorb, -Math.log(Math.max(tl.b, 1e-3)) / Gk.absorb);
  const glassM = procedural(phys({ color: '#ffffff', metalness: 0, roughness: Gk.roughness, transmission: 1, thickness: 1, ior: Gk.ior, attenuationDistance: Infinity, specularIntensity: 1, envMapIntensity: 1 }, { shadowOpacity: Gk.shadow ?? .2, glint: 'vesselGlass', cards: true }), {
    key: 'vesselGlass', uniforms: { ...shared, uSig: U(sig), uIn: U(Gk.inner), uLk: U(Gk.liquidLens), uDark: U(hex(Gk.edge)), uFlat: U(Gk.flat), uLamp: U(Gk.lamp), uCap: U(Gk.cap), uRoll: U(Gk.roll) }, functions: VESSEL_GL + FACET_GL,
    main: `
    // flat facets: a softer mirror and rolled-off lamp highlights (no white panels); the rounded facet edges keep a fine bright bevel
    { float edge = gEdge(NO, P); gSpec = mix(uFlat, 1.2, edge); gDS = uLamp * mix(.6, 1.25, edge); gCap = uCap; gSCap = mix(uRoll, 0., edge); }
    float sc = length(modelMatrix[0].xyz); vec3 o = P / sc, d = -normalize(E); float span = vExit(o, d);
    const int N = 64; float st = span / float(N), j = fract(gHash(vec3(gl_FragCoord.xy, uGlSeed * 3.1)) + uGlSeed * .618), tg = 0., tc = 0., tq = 0.; vec3 pe = o, pg = o; bool cav = false;
    for (int i = 0; i < N; i++) { vec3 q = o + d * (float(i) + j) * st; vec2 s = vSD(q);
      if (s.y < 0.) { tc += st; cav = true; pe = q; if (q.y < uLev) tq += st; } else if (s.x < 0.) { tg += st; if (!cav) pg = q; } }
    // refine the exits found by the march (a few halvings), so the normals there are smooth, not jittered
    if (cav) { vec3 a = pe, b = pe + d * st; for (int k = 0; k < 5; k++) { vec3 m = (a + b) * .5; if (vSD(m).y < 0.) a = m; else b = m; } pe = a; }
    else if (tg > 0.) { vec3 a = pg, b = pg + d * st; for (int k = 0; k < 5; k++) { vec3 m = (a + b) * .5; if (vSD(m).x < 0.) a = m; else b = m; } pg = a; }
    vec3 T = exp(-uSig * tg * sc); gTk = T; gThk = tg + tq * uLk;
    mat3 mm = mat3(modelMatrix);
    if (cav) {   // the far inner wall reflects the room back through the glass (weak behind the liquid)
      vec3 nc = vGrad(pe, 1); float c = clamp(dot(d, nc), 0., 1.), Fr = .04 + .96 * pow(1. - c, 5.);
      gEm += gEnv(mm * reflect(d, nc), .04) * Fr * uIn * T * (pe.y < uLev ? .25 : 1.);
    } else if (tg > 0.) {   // solid glass all the way (the band along the sides, the base): total internal reflection near the edge
      // (on a bright ground thick edges read dark: the light they bend in comes from the darker room round the set)
      vec3 no = vGrad(pg, 0); float c = dot(d, no), tir = smoothstep(.8, .45, c);
      gTk *= mix(vec3(1.), uDark, tir * .7); gEm += gEnv(mm * reflect(d, no), .08) * tir * T * uIn * .25;
    }` });
  shellG.userData.vessel = { outer, inner, y0, yb, y1, ytopIn, section: S };   // keepNested reads it
  const shell = new THREE.Mesh(shellG, glassM); shell.name = 'vesselGlass';
  const grp = new THREE.Group(); grp.add(shell); grp.glass = shell; grp.liquid = null; grp.levelY = levelY; grp.userData.vessel = { outer, inner, y0, yb, y1, ytopIn, section: S };
  grp.setLevel = f => { grp.levelY = shared.uLev.value = levelOf(f); return grp; };
  grp.setLevelY = y => { grp.levelY = shared.uLev.value = y; return grp; };
  if (Lq) {
    const Lk = { color: '#e8892c', density: 1, ior: 1.36, meniscus: .0012, glow: .12, gap: .0002, ...Lq }, lc = hex(Lk.color), Lref = 2 * Math.max(...inner.map(p => p[0])) * (S.kind === 1 ? Math.min(1, S.aspect) : 1);   // the depth the eye usually looks through
    const sl = new THREE.Vector3(...[lc.r, lc.g, lc.b].map(c => -Math.log(Math.max(c, 1e-3)) * Lk.density / Lref));
    // the liquid fills the cavity to the brim; the shader cuts it at the level (so the level can move)
    const lp = offsetPl(inner.slice(1), Lk.gap); lp.unshift([0, yb + Lk.gap, inner[0][2]]); lp.push([0, lp[lp.length - 1][1], lp[lp.length - 1][2]]);
    const liqG = revolve(densify(lp, H / 90), S, seg);
    const liqM = procedural(phys({ color: '#ffffff', metalness: 0, roughness: 0, transmission: 1, thickness: 1, ior: Lk.ior, attenuationDistance: Infinity, specularIntensity: 1, side: THREE.DoubleSide }, { shadowOpacity: Lk.shadow ?? .3, glint: 'liquid' }), {
      key: 'vesselLiquid', uniforms: { ...shared, uSl: U(sl), uLc: U(lc), uMen: U(Lk.meniscus), uGlow: U(Lk.glow) }, functions: VESSEL_GL,
      main: `
      float sc = length(modelMatrix[0].xyz); vec3 o = P / sc, d = -normalize(E); mat3 mm = mat3(modelMatrix);
      // above the level only the far side stays, and only where the eye looks up through the surface (it mirrors the liquid)
      // facing from the mesh's own normal: gl_FrontFacing is flipped while three draws the far side into the refraction buffer
      bool front = dot(NO, E) > 0., under = false;
      if (o.y > uLev) { if (front || d.y <= 1e-4) discard; vec3 qu = o - d * ((o.y - uLev) / d.y); if (vSD(qu).y >= 0.) discard; under = true; }
      if (front) { gThk = 0.; }   // seen directly (an open glass from above): the far side, drawn behind it, carries the colour
      else {
        // the straight path from the eye to this exit point, through the liquid
        float span = vExit(o, -d); const int N = 40; float st = span / float(N), j = fract(gHash(vec3(gl_FragCoord.xy, uGlSeed * 5.7)) + uGlSeed * .618), tl = 0., md = 1e3;
        for (int i = 0; i < N; i++) { vec3 q = o - d * (float(i) + j) * st; float s = vSD(q).y; if (s < 0. && q.y < uLev) { tl += st; md = min(md, -s); } }
        vec3 T = exp(-uSl * tl * sc);
        float side = 1. - smoothstep(0., uVr.w * .035, md);   // a path that hugs a side wall all the way: deeper, more saturated
        T *= mix(vec3(1.), uLc * uLc, side * .5);
        gTk = T; gThk = 0.; gSpec = 0.;
        if (under) {   // total internal reflection under the surface: a band that mirrors the deep liquid below, edged bright
          gTk = T * uLc * .55; gEm += gEnv(mm * reflect(d, vec3(0., -1., 0.)), .05) * uLc * .25;
        } else {
          // from above: where the path crosses the level inside the glass, a mirror at a grazing angle plus the meniscus line
          float ts = (o.y - uLev) / min(d.y, -1e-4); vec3 qs = o - d * ts;
          if (d.y < -1e-4 && ts > 0. && vSD(qs).y < 0.) {
            float c = clamp(-d.y, 0., 1.), Fr = .02 + .98 * pow(1. - c, 5.), dw = -vSD(qs).y, men = exp(-dw / uMen);
            gTk *= (1. - Fr) * (1. - men * .45); gEm += gEnv(mm * reflect(d, vec3(0., 1., 0.)), .02) * (Fr + men * .55);
          }
        }
        gEm += uLc * (gIrr(vec3(0., 1., 0.)) + vLampIn(-vViewPosition) * .35) * uGlow * (1. - dot(T, vec3(.3333)));   // in the liquid's own colour
      }` });
    const liq = new THREE.Mesh(liqG, liqM); liq.name = 'vesselLiquid'; grp.add(liq); grp.liquid = liq;
  }
  return grp;
}
// just the closed thick-walled shell (lip, inner wall, base) of the same shapes, for any material: a thrown cup, a bowl, a vase
export const vesselGeometry = (shape, opts = {}) => vessel(shape, { ...opts, liquid: null }).glass.geometry;

// ============================================================ surfaces for sets (walls, sweeps, table tops)
// plaster: a warm white wall, soft cloudy tone, faint trowel marks that catch a low sun
export function plaster({ color = '#efe9e0', trowel = .6, tone = .5, seed = 53 } = {}) {
  return procedural(phys({ color: hex(color), metalness: 0, roughness: .92, specularIntensity: .25 }, { glint: 'plaster' }), {
    key: 'plaster', uniforms: { uTw: U(trowel), uTo: U(tone), uSeed: U(seed) },
    main: `vec3 o = vec3(uSeed); float c = gFbm(P / .6 + o, 4, .55), m = gFbm(P / .12 + o * 2., 3, .5);
      vec3 sq = P / vec3(.16, .05, .16) + o * 3.; float tw = smoothstep(.05, .3, gFbm(sq, 3, .5)) - .5;   // flat trowel sweeps
      diffuseColor.rgb *= 1. + (c * .06 + m * .03) * uTo; gH = (tw * .00035 + gFbm(P / .0025 + o, 2, .5) * .00004) * uTw; gRA = tw * .05 * uTw;` });
}
// backdrop: a seamless paper or a hand-painted canvas backdrop (the photographer's kind): a slow painted mottle (mottle 0..1),
// fine paper tooth (grain 0..1); keeps a dark set from ever reading as flat grey
export function backdrop({ color = '#2b2d33', mottle = .6, grain = .5, warm = 0, seed = 59 } = {}) {
  return procedural(phys({ color: hex(color), metalness: 0, roughness: .93, specularIntensity: .2 }, { glint: 'backdrop' }), {
    key: 'backdrop', uniforms: { uMo: U(mottle), uGr: U(grain), uWm: U(warm), uSeed: U(seed) },
    main: `vec3 o = vec3(uSeed); float a = gFbm(P / 1.1 + o, 4, .6), b = gFbm(P / .35 + o * 2., 3, .55);
      diffuseColor.rgb *= 1. + (a * .55 + b * .25) * uMo; diffuseColor.rgb *= mix(vec3(1.), vec3(1.05, 1., .93), clamp(a + .5, 0., 1.) * uWm);
      gH = gFbm(P / .0012 + o, 2, .5) * .00002 * uGr;` });
}
// slate: honed dark grey stone, faint cleft layers, a few paler veins and tiny mica glints
export function slate({ color = '#3b3f45', roughness = .5, cleft = .5, seed = 61 } = {}) {
  return procedural(phys({ color: hex(color), metalness: 0, roughness, specularIntensity: .5, clearcoat: .15, clearcoatRoughness: .35 }, { glint: 'slate' }), {
    key: 'slate', uniforms: { uCl: U(cleft), uSeed: U(seed) },
    main: `vec3 o = vec3(uSeed); float lay = gFbm(vec3(P.x / .4, P.y / .002, P.z / .4) + o, 3, .5), c = gFbm(P / .15 + o, 4, .55), d = gFbm(P / .02 + o * 2., 3, .5);
      float vein = 1. - smoothstep(.0, .05, abs(gFbm(P / .25 + o * 3., 4, .55)));
      diffuseColor.rgb *= 1. + c * .18 + d * .06 + vein * .12 * uCl; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.95, 1., 1.06), clamp(c + .5, 0., 1.) * .5);
      vec3 sp = gHash3(floor(P / .0004)); float mica = step(.985, sp.x) * (1. - smoothstep(.0002, .0006, FW));
      gH = (d * .00012 + lay * .00008) * uCl; gRA = d * .12 - mica * .4 + lay * .05; gMet = mica * .8;` });
}

// all presets with their default look (for swatches and quick tries)
export const PRESETS = { plastic, glass, frostedGlass, ice, brass, goldLeaf, silver, copper, porcelain, glaze, satin, felt, wood, paper, clay, blackGlass, lacquer, plaster, backdrop, slate };
