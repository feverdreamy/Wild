// The fancy pots on the graphics card: one shader that lights porcelain, lacquer, enamel and metal, and the keeper of their pictures.
//
//   const skins = new Skins(renderer, uniforms, makeMaterial)
//   await skins.need(kind)          compiles what this kind needs, beside us
//   skins.paint(dress)              the strokes for it, laid in a worker
//   skins.make(dress, strokes) -> skin             paints it small, for the desk. free(skin) lets go of it
//   skins.use(skin, o)              before drawing: puts its pictures into the uniforms. From close by, the part in view is painted again, one texel for each
//                                   pixel of the screen. That is done in tiles, one to a frame, into a second set of pictures, and the two change places when it is ready
import * as THREE from 'three';
import { HEAD, LIGHT_FS } from './light.js';
import { POT, POT_BODY } from './pot.js';
import { QUAD_VS } from './post.js';
import { PAINT_VS, PAINT_FS, FORM, SKIN, SLOPE, KIND } from './potbake.js';
import { dressMesh, pack } from '../potkinds.js';
import { paint, painted } from '../potpaint.js';
import { isOne, one, ring, ringMesh, ringOf } from './potones.js';

const DESK = 250000;                                     // texels of the small picture
const PART = [1024, 768], ROOMS = [[2, 1], [2, 2], [3, 2], [3, 3], [4, 3]];      // the large one: size of a tile, and how many of them there is room for

// ---------------------------------------------------------------- the pot shader
const ROOM = /* glsl */`
// What polished things see. The room of light.js, with the walls darker away from the window and a table to stand on: metal lives by such differences
vec3 mirror(vec3 d, float rough) {
  vec2 h = normalize(uKeyD.xz + 1e-4); float side = smoothstep(-.95, .9, dot(d.xz / max(length(d.xz), .05), h) * length(d.xz)), s = .05 + rough * .75;
  vec3 c = mix(uSkyH * mix(.30, 1.30, side), uSkyT * mix(.55, 1.25, side), smoothstep(.05, .95, d.y));
  c *= 1. + (.42 - .5 * min(rough, .5)) * sin(atan(d.z, d.x) * 5. + 1.7) * smoothstep(.15, .6, length(d.xz));        // a doorway, a shelf, a pale wall between
  c = mix(c, uGnd * mix(.45, 2.1, side), smoothstep(s, -s, d.y + .10)); c *= 1. - .42 * exp(-pow((d.y + .06) / (.07 + rough * .5), 2.));
  // beside the window a glass door reaches down to the floor, and the polished table mirrors it: the long light on the side of every glazed pot
  vec2 a = normalize(d.xz + 1e-5); float across = a.x * h.y - a.y * h.x, soft = .035 + rough * .55, open = slab(across - .04, .23, soft) * smoothstep(.0, .3, dot(a, h)) * smoothstep(.08, .45, length(d.xz)) * min(1., .23 / soft);
  float bars = 1. - .85 * (1. - smoothstep(0., .12, soft - .02)) * (1. - smoothstep(.012 + soft * .3, .030 + soft * .3, abs(across - .04)));
  float cross_ = fract(d.y * 2.6 + .32), pane = 1. - .8 * (1. - smoothstep(0., .10, soft - .02)) * (1. - smoothstep(.02, .07, min(cross_, 1. - cross_)));
  c += uKeyC * open * bars * pane * mix(1.1, 1.9, smoothstep(-.12, .02, d.y)) * smoothstep(1., .45, abs(d.y));
  return c;
}
/** m as this metal shows it. Its dark places mostly mirror the metal itself, so gold gets browner there, never olive */
vec3 tint(vec3 m, vec3 F0, float nv) { float dark = smoothstep(.70, .05, dot(m, vec3(.3, .55, .15))); vec3 own = pow(max(F0, .01) / max(F0.r, max(F0.g, F0.b)), vec3(.55)); return m * mix(F0 * mix(vec3(1.), own, dark), vec3(1.), pow(1. - nv, 5.) * .7); }`;
const SAMPLE = /* glsl */`
uniform sampler2D uSkA, uSkB, uSkC, uSkD, uSkE, uSkF;    // the whole pot small, then the part in view large: colour and metal | slope | shine, height, spare
uniform vec4 uSkW, uSkV, uSkS;                           // where the large part lies: from u v, 1 / its size (0: there is none) | how much of it is painted, 1 / its soft edge | metres up the wall, span of heights, how cool it is
vec4 kA, kB, kC; float kNear;
void readSkin(vec2 uv) {
  vec2 dx = dFdx(uv), dy = dFdy(uv), w = vec2(fract(uv.x - uSkW.x), uv.y - uSkW.y) * uSkW.zw, e = min(w, uSkV.xy - w) * uSkV.zw;
  kNear = uSkW.z > 0. ? smoothstep(.1, 1., min(e.x, e.y)) : 0.;
  if (kNear < 1.) { kA = textureGrad(uSkA, uv, dx, dy); kB = textureGrad(uSkB, uv, dx, dy); kC = textureGrad(uSkC, uv, dx, dy); }
  if (kNear > 0.) { vec2 a = dx * uSkW.zw, b = dy * uSkW.zw; vec4 A = textureGrad(uSkD, w, a, b), B = textureGrad(uSkE, w, a, b), C = textureGrad(uSkF, w, a, b);
    if (kNear < 1.) { kA = mix(kA, A, kNear); kB = mix(kB, B, kNear); kC = mix(kC, C, kNear); } else { kA = A; kB = B; kC = C; } }
}
/** What is finer than a pixel cannot be seen as relief any more, only as a rougher surface: v is how much the slopes differ under this pixel */
float widen(float rough, float v) { float s = .03 + rough * rough * 1.7; return min(sqrt(max(sqrt(s * s + 5. * v) - .03, 0.) / 1.7), .95); }
float spread(vec3 g) { vec3 a = dFdx(g), b = dFdy(g); return max(kB.z - dot(kB.xy, kB.xy), 0.) + min(.25 * (dot(a, a) + dot(b, b)), .06); }
/** A window in gold is ten times brighter than white paper. Past white it only makes fog in the lens, so it bends over there and keeps its colour */
vec3 tame(vec3 c) { float m = max(c.r, max(c.g, c.b)) * uExp; return m > 1.2 ? c * (1.2 + 1.1 * (1. - exp((1.2 - m) / 1.1))) / m : c; }
float heightAt(vec2 uv) { vec2 w = vec2(fract(uv.x - uSkW.x), uv.y - uSkW.y) * uSkW.zw, e = min(w, uSkV.xy - w) * uSkV.zw; bool in_ = uSkW.z > 0. && min(e.x, e.y) > .5;
  return ((in_ ? textureLod(uSkF, w, 0.).g : textureLod(uSkC, uv, 0.).g) - .5) * uSkS.y; }
/** Does a ridge stand between this place and the window? l: direction of the light in the wall's own frame (round, up, out) */
float ridge(vec2 uv, vec3 l, float round_) {
  if (l.z < .03) return 1.; float h0 = heightAt(uv), most = min(uSkS.y * .6 / l.z, .022), dark = 0.;
  for (int i = 0; i < 6; i++) { float t = most * (float(i) + .6) / 6.; float up = heightAt(uv + vec2(l.x / round_, l.y / uSkS.x) * t) - h0 - l.z * t; dark = max(dark, smoothstep(0., uSkS.y * .10, up)); }
  return 1. - dark * smoothstep(.03, .2, l.z);
}`;
const FANCY_FS = /* glsl */`${HEAD}#define PLAIN_WALL
${LIGHT_FS}${ROOM}${SAMPLE}
// 0: glaze over it, how rough that is, how rough the metal is, how much light comes through | 1: colour inside, how much of the outside runs in there
// 2, 3: the two metals, and in w: share of the relief the glaze follows, moisture | 4: silk of crystals, how strongly ridges throw shadows, sheen, depth of the coat
uniform vec4 uFx[5];
in vec3 vP, vN; in vec4 vS, vT;
#define sat(x) clamp(x, 0., 1.)
void main() {
  vec3 V = uEye - vP; float z = length(V); V /= z; float reg = vS.z, mpp = metresPerPixel(vP);
  float inside = smoothstep(1.4, 1.9, reg) * (1. - smoothstep(2.1, 2.6, reg)), under = smoothstep(2.1, 2.6, reg), over = vT.x > 1. ? -1. : 1.;
  vec2 uv = vec2(vS.x, vT.x > 1. ? 2. - vT.x : vT.x); readSkin(uv);
  vec3 g = normalize(vN), T = normalize(vec3(-vP.z, 0., vP.x)), B = cross(T, g); float R0 = 6.2831853 * length(vP.xz);
  vec2 slope = kB.xy * vec2(1., over) * (1. - under) * mix(1., uFx[1].w, inside);
  vec3 N = normalize(g - T * slope.x - B * slope.y), Nc = normalize(g - (T * slope.x + B * slope.y) * uFx[2].w);
  float vari = spread(g) * (1. - under), keep = 1. - inside * (1. - uFx[1].w); vec3 R = mix(uFx[1].rgb, kA.rgb * kA.rgb, keep); float metal = kA.a * keep * (1. - under), shine = mix(1., kC.r, keep) * (1. - under);
  // damp from the soil
  R *= 1. - .28 * inside * uFx[3].w; R = mix(R, R * vec3(.90, .85, .78), inside * .35);

  float vis; vec3 sh = keyShadow(vP, g, .004, vis); vec3 l = vec3(dot(uKeyD, T), dot(uKeyD, B), dot(uKeyD, g));
  float cut = uFx[4].y > 0. && vis > .01 ? mix(1., ridge(uv, l, R0), uFx[4].y * (1. - inside)) : 1.; sh *= cut; vis *= cut;
  float nv = sat(dot(N, V)), nl = dot(N, uKeyD), open = sat(vSkyB.z);
  vec4 lean = clamp((vec4(N.y, -N.x, N.x, -N.y) + 1.15) / (vec4(g.y, -g.x, g.x, -g.y) + 1.15), .55, 1.6);
  vec3 seen = skyFrom(vSkyF * lean), hid = skyOpen(N) * (1. - open), key = uKeyC * sh, rim = uRimC * vSkyB.w;
  // what the body gives back, and what comes through a thin wall where there is no soil behind it
  float d = max((nl + .06) / 1.06, 0.), toward = smoothstep(-.7, .9, dot(g, normalize(vec3(uKeyD.x, 0., uKeyD.z))));
  seen += uKeyC * mix(uGnd, vec3(dot(uGnd, vec3(.33))), .85) * open * max(.10 - g.y * .62, 0.) * toward * 1.5;          // the lit table shines up under the belly
  seen = mix(seen, dot(seen, vec3(.30, .55, .15)) * vec3(.975, 1., 1.035), uSkS.z); // white china in a warm room still has to look white
  vec3 c = R * (key * d + seen + hid * R * .55 + rim * max(dot(N, uRimD), 0.) * .30);
  float thin = uFx[0].w * smoothstep(uFx[4].w - .004, uFx[4].w + .024, vP.y) * (1. - metal); if (thin > 0.) c += R * vec3(1., .80, .58) * thin * (uKeyC * max(-nl, 0.) * .55 + uSkyT * vSkyB.x + uSkyH * vSkyB.y + rim * max(-dot(N, uRimD), 0.) * .7);
  c += R * uFx[4].z * pow(1. - nv, 3.) * (key * .3 + seen);
  // crystals: needles that mirror the window in long streaks across themselves
  if (uFx[4].x > 0.) {
    vec2 q = kC.ba * 2. - 1.; float have = min(length(q), 1.); if (have > .02) { float a = .5 * atan(q.y, q.x); vec3 t = normalize(cos(a) * T + sin(a) * B); vec3 H = normalize(uKeyD + V), Hu = normalize(vec3(0., 1., 0.) + V);
      float s = pow(max(1. - pow(dot(t, H), 2.), 0.), 26.), u = pow(max(1. - pow(dot(t, Hu), 2.), 0.), 10.); c += uFx[4].x * have * have * keep * mix(R, vec3(1.), .12) * (key * s * .85 * sat(nl * 3. + .2) + seen * u * .9); }
  }
  // a film thinner than light is long: round a drop of silver the black glaze shines in colours that change as one goes by
  else if (kC.a > .02) { vec3 r = reflect(-V, Nc), f = .5 + .5 * cos(6.2832 * (1.25 * nv + .55 * kC.b + vec3(.12, .42, .78))); c += (windowIn(r, .55) * vis + mirror(r, .55) * open) * mix(uFx[3].rgb, f, .45) * kC.a * kC.a * .30; }
  // metal
  if (metal > .003) {
    vec3 F0 = mix(uFx[2].rgb, uFx[3].rgb, kC.b), r = reflect(-V, N); float rough = widen(uFx[0].z * mix(1.5, .8, kC.r), vari);
    vec3 m = windowIn(r, rough) * vis * smoothstep(-.1, .2, nl) + mirror(r, rough) * mix(.35, 1., open * open) + uRimC * vSkyB.w * smoothstep(.75 - .5 * rough, 1., dot(r, uRimD)) * .8;
    m += (seen + key * max(nl, 0.)) * .16 * (.4 + rough * 2.);                    // the part that is not a mirror
    c = mix(c, tint(m, F0, nv), metal); }
  // the glaze over all that is not metal
  float coat = uFx[0].x * shine * (1. - metal);
  if (coat > .003) {
    // where the wall turns out into its foot, and a little where it draws in under the rim, a sharp window would be bent into a torn scrap of light: there the glaze lies softer
    float rough = widen(mix(uFx[0].y, max(uFx[0].y, .42), smoothstep(.02, .30, g.y) * mix(.6, 1., smoothstep(.55, .35, vT.x))), vari * uFx[2].w * uFx[2].w), cv = sat(dot(Nc, V)), F = .04 + (.96 - .6 * rough) * pow(1. - max(cv, .06), 5.) * (1. - .8 * rough); vec3 r = reflect(-V, Nc);
    vec3 m = windowIn(r, rough) * vis * smoothstep(-.1, .2, dot(Nc, uKeyD)) + mirror(r, rough) * open * open * (1. - .5 * rough) + uRimC * vSkyB.w * smoothstep(.75 - .5 * rough, 1., dot(r, uRimD)) * (1. - .6 * rough);
    c = c * (1. - F * coat) + m * F * coat * 1.15; }
  emit(tame(c), z);
}`;

// Its own pot, broken and mended: the old glaze as it was, and gold in the cracks
const MENDED_FS = '#define PLAIN_WALL\n' + POT_BODY.replace('void main() {', ROOM + SAMPLE + '\nuniform vec4 uFx[5];\nvoid main() {') + /* glsl */`
  vec2 at = vec2(vS.x, vT.w > 1. ? 2. - vT.w : vT.w); readSkin(at); float on = smoothstep(.0, .004, at.y), gold = kA.a * on, seam = kC.b * on;      // a pot breaks through its foot too
  s.R *= mix(vec3(1.), vec3(.30, .20, .16), seam * .75);                          // the lacquer that holds it shows as a thin dark line
  s.spec *= 1. - gold; vec3 c = shade(vP, N, V, s);
  if (gold > .003) {
    vec3 g0 = normalize(vN), T = normalize(vec3(-vP.z, 0., vP.x)), B = cross(T, g0), M = normalize(g0 - T * kB.x - B * kB.y * (vT.w > 1. ? -1. : 1.)), r = reflect(-V, M); float vis; vec3 sh = keyShadow(vP, g0, .004, vis);
    float nv = sat(dot(M, V)), nl = dot(M, uKeyD), open = sat(vSkyB.z), rough = widen(uFx[0].z * mix(1.5, .8, kC.r), spread(g0)); vec3 seen = skyFrom(vSkyF), F0 = uFx[2].rgb;
    vec3 m = windowIn(r, rough) * vis * smoothstep(-.1, .2, nl) + mirror(r, rough) * mix(.35, 1., open * open) + uRimC * vSkyB.w * smoothstep(.75 - .5 * rough, 1., dot(r, uRimD)) * .8 + (seen + uKeyC * sh * max(nl, 0.)) * .16 * (.4 + rough * 2.);
    c = mix(c, tame(tint(m, F0, nv)), gold); }
  emit(c, z);
}`;

const u4 = () => ({ value: new THREE.Vector4() });
export const skinUniforms = () => ({ uSkA: { value: null }, uSkB: { value: null }, uSkC: { value: null }, uSkD: { value: null }, uSkE: { value: null }, uSkF: { value: null }, uSkW: u4(), uSkV: u4(), uSkS: u4(), uFx: { value: Array.from({ length: 5 }, () => new THREE.Vector4()) }, uOne: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, uRing: { value: Array.from({ length: 2 }, () => new THREE.Vector4()) } });

// ---------------------------------------------------------------- keeping their pictures
export class Skins {
  /** U: the uniforms every program shares. M(vs, fs, options): makes a material of the stage, as in draw.js. stage: the Draw they belong to */
  constructor(renderer, U, M, stage) {
    this.stage = stage; this.r = renderer; this.U = U; this.M = M; this.ready = new Map(); this.cam = new THREE.Camera(); this.bakes = {};
    const g = this.flat = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 3, -1, -1, 3]), 2)); this.quad = new THREE.Mesh(g, null); this.quad.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.add(this.quad);
    const own = this.own = { uWin: u4(), uSheet: u4(), uZone: u4(), uHow: { value: null }, uWall: { value: null }, uP0: { value: null }, uP1: { value: null }, uForm: { value: null }, uCol: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) }, uKnob: { value: Array.from({ length: 3 }, () => new THREE.Vector4()) }, uPixel: { value: new THREE.Vector2() } };
    const raw = (vs, fs, o = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms: own, depthTest: false, depthWrite: false, blending: THREE.NoBlending, ...o }); this.raw = raw;
    this.slope = raw(QUAD_VS, SLOPE); this.brush = [0, 1].map(PART => raw(PAINT_VS, PAINT_FS, { defines: { PART }, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));
  }
  _bakeOf(kind) { return this.bakes[kind] ||= { form: this.raw(QUAD_VS, FORM(KIND[kind].form)), skin: [0, 1].map(PART => this.raw(QUAD_VS, SKIN(KIND[kind].skin), { defines: { PART } })) }; }
  /** The two materials a pot of this kind is drawn with: { desk, close } */
  material(kind) { if (isOne(kind)) return this['one ' + kind] ||= this._two(one(kind, ROOM)); const mended = kind === 'kintsugi', k = mended ? 'mended' : 'fancy', fs = mended ? MENDED_FS : FANCY_FS; return this[k] ||= { desk: this.M(POT.vs, fs, { defines: { DESK: 1 } }), close: this.M(POT.vs, fs, { defines: {} }) }; }

  _two({ vs, fs }) { return { desk: this.M(vs, fs, { defines: { DESK: 1 } }), close: this.M(vs, fs, { defines: {} }) }; }
  /** What stands on the pot besides its body: { desk, close } of { geometry, material }, or null */
  extra(skin) { if (skin?.kind !== 'ferro') return null; const m = this.fluid ||= this._two(ring(ROOM)); return { desk: { mesh: ringMesh(skin.dress), material: m.desk }, close: { mesh: ringMesh(skin.dress, true), material: m.close } }; }

  isReady(kind) { return this.ready.get(kind) === true; }
  /** Compiles everything for this kind without holding anyone up. */
  need(kind) {
    const have = this.ready.get(kind); if (have) return Promise.resolve(have); const only = isOne(kind), b = only ? null : this._bakeOf(kind), m = this.material(kind), f = kind === 'ferro' ? this.fluid ||= this._two(ring(ROOM)) : null, s = new THREE.Scene(); for (const q of only ? [m.desk, m.close, ...f ? [f.desk, f.close] : []] : [...painted(kind) ? this.brush : [], b.form, ...b.skin, this.slope, m.desk, m.close]) { const o = new THREE.Mesh(this.flat, q); o.frustumCulled = false; s.add(o); }
    const r = this.r, was = r.getRenderTarget(), t = new THREE.WebGLRenderTarget(4, 4); let p; r.setRenderTarget(t); try { p = r.compileAsync(s, this.cam); } finally { r.setRenderTarget(was); }
    // and one stroke with each of those that stand among the plants: only then the card has finished them, see rehearse() in draw.js
    const two = new THREE.WebGLRenderTarget(4, 4, { count: 2, samples: 4 }), first = async () => { for (const q of [m.desk, f?.desk, m.close, f?.close]) if (q) { this.stage._guard(() => { this.quad.geometry = this.flat; this.quad.material = q; r.setRenderTarget(two); r.render(this.scene, this.cam); }); await this.stage.done(); } };
    const done = p.then(first).then(() => { this.ready.set(kind, true); return true; }).finally(() => { t.dispose(); two.dispose(); }); this.ready.set(kind, done); return done;
  }

  /** Resolves to the strokes, or null for kinds that are not painted. */
  paint(d) {
    if (!painted(d.kind)) return Promise.resolve(null); const here = () => paint(d); if (this.alone || typeof Worker === 'undefined') return Promise.resolve().then(here);
    if (!this.worker) { this.worker = new Worker(new URL('../potwork.js', import.meta.url), { type: 'module' }); this.jobs = new Map(); this.n = 0;
      this.worker.onmessage = ({ data }) => { const j = this.jobs.get(data.n); this.jobs.delete(data.n); if (data.error) console.error('pot painter: ' + data.error); if (j) data.error ? j.no(new Error(data.error)) : j.ok(data.art); if (!this.jobs.size) this.rest = setTimeout(() => this._sleep(), 20000); };
      this.worker.onerror = e => { console.error('pot painter: ' + e.message); this.alone = true; const all = [...this.jobs.values()]; this._sleep(); for (const j of all) j.ok(j.here()); }; }
    clearTimeout(this.rest); return new Promise((ok, no) => { const n = ++this.n; this.jobs.set(n, { ok, no, here }); this.worker.postMessage({ n, dress: pack(d) }); });
  }
  _sleep() { clearTimeout(this.rest); this.worker?.terminate(); this.worker = null; }
  make(d, art) {
    const skin = { dress: d, kind: d.kind, art: null, base: null }; if (isOne(d.kind)) return skin;
    if (art) { const g = skin.art = new THREE.BufferGeometry(), n = art.p.length / 2; g.setAttribute('aP', new THREE.BufferAttribute(art.p, 2)); g.setAttribute('aQ', new THREE.BufferAttribute(art.q, 4)); g.setAttribute('aI', new THREE.BufferAttribute(art.i, 1)); const h = Math.ceil(art.how.length / 12 / 512), a = new Float32Array(h * 512 * 12); a.set(art.how); skin.how = new THREE.DataTexture(a, 1536, h, THREE.RGBAFormat, THREE.FloatType); skin.how.needsUpdate = true; g.setIndex(new THREE.BufferAttribute(art.idx, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); skin.strips = n; }
    skin.wall = new THREE.DataTexture(d.line.at, d.line.n, 1, THREE.RGBAFormat, THREE.FloatType); skin.wall.minFilter = skin.wall.magFilter = THREE.LinearFilter; skin.wall.needsUpdate = true;
    const a = d.C / d.S, W = Math.min(2560, Math.round(Math.sqrt(DESK * a) / 8) * 8), H = Math.max(64, Math.round(DESK / W / 8) * 8);
    skin.base = this._target(W, H, true); this._bake(skin, skin.base, [0, 0, 1, 1]); skin.art?.dispose(); clearTimeout(this.idle); this.idle = setTimeout(() => { if (!this.job) this._tidy(); }, 4000); return skin;      // the strips wait in memory until someone comes close
  }
  mesh(skin) { return dressMesh(skin.dress); }
  free(skin) { if (!skin) return; skin.art?.dispose(); skin.how?.dispose(); skin.wall?.dispose(); skin.base?.dispose(); if (this.front?.skin === skin) { this.back ||= this.front.set; if (this.back !== this.front.set) this.front.set.dispose(); this.front = null; } if (this.job?.skin === skin) this.job = null; }
  /** The large pictures are shared by all pots, because one is looked at closely at a time. */
  letGo() { clearTimeout(this.calm); this.front?.set.dispose(); this.back?.dispose(); this.front = this.back = this.job = null; this._tidy(); }
  _tidy() { clearTimeout(this.idle); for (const t of Object.values(this.work || {})) t.dispose(); this.work = null; }
  dispose() { this.letGo(); this._sleep(); }

  _target(W, H, whole) {
    const make = (o = {}) => new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: whole ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, anisotropy: 8, ...o });
    const t = [make(), make({ type: THREE.HalfFloatType }), make()]; return { width: W, height: H, t, textures: t.map(q => q.texture), dispose() { for (const q of t) q.dispose(); } };
  }
  /** Working pictures of a size, kept while they are of use. round: they close round the pot. */
  _works(W, H, round) {
    const k = [W, H, round].join(); if (this.work && this.workK === k) return this.work; this._tidy(); this.workK = k;
    const o = { depthBuffer: false, type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: round ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping }, make = q => new THREE.WebGLRenderTarget(W, H, { ...o, ...q });
    return this.work = { paint: make(), lift: make(), form: make({ generateMipmaps: false, minFilter: THREE.LinearFilter }) };
  }
  /**
   * Paints a pot into t, whose whole face is the piece win = [u, v, wide, high] of the sheet. tile = [x, y, w, h]: only these texels of it. last: then the smaller sizes are made.
   * Round a tile a margin is painted as well, as wide as anything on this pot bleeds, so the tiles meet without a trace.
   */
  _bake(skin, t, win, tile = null, last = true) {
    const r = this.r, d = skin.dress, o = this.own, W = t.width, H = t.height, E = Math.max(win[2] * d.C / W, win[3] * d.S / H), [x, y, w, h] = tile || [0, 0, W, H], a = tile ? clampTo(Math.ceil((KIND[d.kind].bleed || 0) * 1.9 / E / 64), 1, 7) * 64 : 0, WW = w + 2 * a, HH = h + 2 * a;
    const q = this._works(WW, HH, !tile), at = [win[0] + (x - a) / W * win[2], win[1] + (y - a) / H * win[3], WW / W * win[2], HH / H * win[3]], b = this._bakeOf(d.kind), was = r.getRenderTarget(), auto = r.autoClear, sort = r.sortObjects, c = new THREE.Color(), alpha = r.getClearAlpha(); r.getClearColor(c); r.autoClear = false; r.sortObjects = false; r.setClearColor(0, 0);
    o.uWin.value.set(...at); o.uSheet.value.set(d.C, d.S, E, d.seed % 9973); o.uZone.value.set(d.footTop, d.belly, d.neck, d.look.span || .001); o.uWall.value = skin.wall; o.uPixel.value.set(1 / WW, 1 / HH);
    (d.look.col || []).forEach((v, i) => o.uCol.value[i].set(...v)); (d.look.knob || []).forEach((v, i) => o.uKnob.value[i].set(...v));
    const only = (T, X, Y, wide, high) => { T.scissorTest = true; T.scissor.set(X, Y, wide, high); }, pass = (m, T) => { this.quad.material = m; this.quad.geometry = this.flat; r.setRenderTarget(T); r.render(this.scene, this.cam); };
    try {
      o.uP0.value = o.uP1.value = o.uForm.value = null;
      if (skin.art) {
        o.uHow.value = skin.how; this.quad.geometry = skin.art; const k0 = Math.floor(at[0]), k1 = Math.max(k0, Math.ceil(at[0] + at[2] - 1e-7) - 1), cut = k => k <= k0 ? 0 : k > k1 ? WW : Math.round((k - at[0]) / at[2] * WW);
        [q.paint, q.lift].forEach((T, i) => {
          const pen = this.brush[i]; pen.blendEquation = d.look.most ? THREE.MaxEquation : THREE.AddEquation; this.quad.material = pen; T.scissorTest = false; r.setRenderTarget(T); r.clear(true, false, false);
          // where the tile looks over the seam each side is painted for itself and cut there, or the second would cover the first
          for (let k = k0; k <= k1; k++) { only(T, cut(k), 0, cut(k + 1) - cut(k), HH); T.texture.mipmapsAutoUpdate = k === k1; o.uWin.value.x = at[0] - k; r.setRenderTarget(T); r.render(this.scene, this.cam); }
        }); o.uWin.value.x = at[0]; o.uP0.value = q.paint.texture; o.uP1.value = q.lift.texture;
      }
      if (a) only(q.form, a - 4, a - 4, w + 8, h + 8); else q.form.scissorTest = false; pass(b.form, q.form); o.uForm.value = q.form.texture;
      for (const T of t.t) { T.viewport.set(x - a, y - a, WW, HH); only(T, x, y, w, h); T.texture.mipmapsAutoUpdate = last; } pass(b.skin[0], t.t[0]); pass(this.slope, t.t[1]); pass(b.skin[1], t.t[2]);
    } finally { r.setRenderTarget(was); r.autoClear = auto; r.sortObjects = sort; r.setClearColor(c, alpha); }
  }

  /** o: { close, moisture, eye, view-projection as elements, height of the picture, proj, sharp: no waiting, everything now } */
  use(skin, o) {
    if (isOne(skin.kind)) { const d = skin.dress, v = this.U.uOne.value; v[0].set(d.C, d.S, d.shape.H, o.moisture ?? .4); v[1].set(d.footTop, d.neck, d.shape.soil, 0); v[2].set(...d.look.inside, 0); if (skin.kind === 'ferro') ringOf(d).forEach((q, i) => this.U.uRing.value[i].set(...q)); return; }
    const U = this.U, d = skin.dress, l = d.look, b = skin.base.textures; U.uSkA.value = b[0]; U.uSkB.value = b[1]; U.uSkC.value = b[2]; U.uSkS.value.set(d.S, l.span || .001, l.cool ?? .12, 0);
    const F = U.uFx.value, m0 = l.metal || [1, .73, .32], m1 = l.metal2 || m0; F[0].set(l.coat ?? 1, l.coatRough ?? .07, l.metalRough ?? .2, l.through ?? 0); F[1].set(...(l.inside || [.8, .8, .8]), l.runsIn ?? 0); F[2].set(...m0, l.follow ?? 1); F[3].set(...m1, o.moisture ?? .4); F[4].set(l.silk ?? 0, l.shadow ?? 0, l.sheen ?? 0, d.shape.soil);
    const f = o.close ? this._near(skin, o) : null, [A, B, C] = f ? f.set.textures : b; U.uSkD.value = A; U.uSkE.value = B; U.uSkF.value = C;
    if (f) { const w = f.win, s = f.set; U.uSkW.value.set(((w[0] % 1) + 1) % 1, w[1], 1 / w[2], 1 / w[3]); U.uSkV.value.set(f.nx * PART[0] / s.width, f.ny * PART[1] / s.height, s.width / 24, s.height / 24); } else U.uSkW.value.set(0, 0, 0, 0);
  }
  /** Which part of the pot is in the picture, and how many pixels a metre of it takes there? */
  _seen(skin, o) {
    const L = skin.dress.line, P = o.vp, E = o.eye, ua = Math.atan2(E[2], E[0]) / (Math.PI * 2), NU = 128, NV = 40; let u0 = 9, u1 = -9, v0 = 9, v1 = -9, dense = 0;
    for (let j = 0; j <= NV; j++) {
      const k = Math.round(j / NV * (L.n - 1)) * 4, r = L.at[k], y = L.at[k + 1], nr = L.at[k + 3], ny = -L.at[k + 2], v = j / NV;
      for (let i = 0; i < NU; i++) {
        const du = (i + .5) / NU - .5, a = (ua + du) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), x = c * r, z = s * r; if ((E[0] - x) * c * nr + (E[1] - y) * ny + (E[2] - z) * s * nr < 0) continue;
        const w = P[3] * x + P[7] * y + P[11] * z + P[15]; if (w < .02) continue; const X = (P[0] * x + P[4] * y + P[8] * z + P[12]) / w, Y = (P[1] * x + P[5] * y + P[9] * z + P[13]) / w; if (X < -1.06 || X > 1.06 || Y < -1.06 || Y > 1.06) continue;
        if (du < u0) u0 = du; if (du > u1) u1 = du; if (v < v0) v0 = v; if (v > v1) v1 = v; dense = Math.max(dense, o.proj[5] * o.height / 2 / w);
      }
    }
    return u0 > u1 ? null : { ua, u0: u0 + ua - 1.1 / NU, u1: u1 + ua + 1.1 / NU, v0: Math.max(-.01, v0 - 1.1 / NV), v1: Math.min(1.01, v1 + 1.1 / NV), dense };
  }
  /** The large pictures of what is in view, or null while there are none. Makes new ones when these are too coarse or end too soon: one tile a frame, so turning and zooming stay smooth. */
  _near(skin, o) {
    const s = this._seen(skin, o), have = this.front?.skin === skin ? this.front : null; if (!s) return have; const d = skin.dress, [w, h] = PART, most = ROOMS.at(-1);
    // which way is it being turned? The piece ahead is wanted before it comes round
    let turn = this.eyed === skin ? s.ua - this.ua : 0; turn -= Math.round(turn); if (Math.abs(turn) > .06 || o.sharp) turn = 0; this.eyed = skin; this.ua = s.ua; this.turn = turn * .4 + (this.turn || 0) * .6; const lead = clampTo(this.turn * 16, -.10, .10), u0 = s.u0 + Math.min(lead, 0) - .004, u1 = s.u1 + Math.max(lead, 0) + .004;
    const a = (u1 - u0) * d.C, b = (s.v1 - s.v0) * d.S, base = d.C / skin.base.width; let E = Math.max(1 / s.dense, a / (most[0] * w), b / (most[1] * h)); if (base < E * 1.1) return null;      // the small picture will do
    const nx = Math.ceil(a / E / w - 1e-6), ny = Math.ceil(b / E / h - 1e-6); E = Math.max(a / (nx * w), b / (ny * h)); const mid = (u0 + u1) / 2;
    const holds = (f, x0, x1) => { const q = f.win, off = Math.round(mid - q[0] - f.wide / 2); return x0 - off >= q[0] && x1 - off <= q[0] + f.wide && s.v0 >= q[1] - .002 && s.v1 <= q[1] + f.high + .002; }, fine = f => f.E < E * 1.3 && f.E > E * .3;
    let job = this.job; if (job && (job.skin !== skin || !(job.E < E * 2.2 && job.E > E * .25))) job = this.job = null;
    if (!job && !(have && fine(have) && holds(have, s.u0 + lead * .6, s.u1 + lead * .6))) {
      const room = ROOMS.find(([x, y]) => x >= nx && y >= ny), W = room[0] * w, H = room[1] * h; if (this.back && (this.back.width < nx * w || this.back.height < ny * h)) { this.back.dispose(); this.back = null; } const set = this.back ||= this._target(W, H, false);
      const wide = nx * w * E / d.C, high = ny * h * E / d.S; job = this.job = { skin, set, nx, ny, E, i: 0, wide, high, win: [mid - wide / 2, clampTo((s.v0 + s.v1) / 2 - high / 2, Math.min(-.01, 1.01 - high), Math.max(-.01, 1.01 - high)), set.width * E / d.C, set.height * E / d.S] };
    }
    if (job) {
      const all = job.nx * job.ny; for (let n = o.sharp ? all : have ? 1 : 2; n > 0 && job.i < all; n--, job.i++) this._bake(skin, job.set, job.win, [job.i % job.nx * w, Math.floor(job.i / job.nx) * h, w, h], job.i === all - 1);
      if (job.i >= all) { this.back = this.front?.set || null; this.front = job; this.job = null; clearTimeout(this.calm); this.calm = setTimeout(() => { if (!this.job) { this.back?.dispose(); this.back = null; } this._tidy(); }, 8000); }
    }
    return this.front?.skin === skin ? this.front : null;
  }
}
const clampTo = (x, a, b) => Math.min(b, Math.max(a, x));
