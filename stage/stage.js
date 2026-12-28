// The stage: every pot on the screen, seen by its own camera, moved by one air, one sound and one pair of hands.
// Each plant is painted into its own see-through picture (draw.js) and the pictures are laid on the screen here.
// A plant that has not moved is not painted again.
import * as THREE from 'three';
import { Draw, isDyed } from './draw.js';
import { lightFor } from './gl/light.js';
import { motionUniforms } from './gl/motion.js';
import { Beads, prepareWater } from './gl/bead.js';
import { SprayGL } from './gl/spray.js';
import { Spray, Wall } from './spray.js'; import { POT } from './water.js';
import { View } from './view.js';
import { Water } from './water.js';
import { beadHost } from './gl/beadhost.js';
import { BANDS, ROWS } from '../life/ears.js';
import { Show } from './gl/show.js';
import { SPILL } from './gl/post.js';
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, ease = (dt, tau) => 1 - Math.exp(-dt / tau);
const DIST = 6.4, MARGIN = 26;                             // how far the eye stands, in plant units; empty pixels round a plant, for swaying and spray

const LAY_VS = `precision highp float; in vec2 position; uniform vec4 uRect; out vec2 vT; void main() { vT = position; gl_Position = vec4(mix(uRect.xy, uRect.zw, position), 0., 1.); }`;
const LAY_FS = `precision highp float; precision highp sampler2D; uniform sampler2D uPic, uAura; uniform float uFade, uGlow; uniform vec2 uSoft; in vec2 vT; out vec4 o;${SPILL} void main() { o = texture(uPic, vT); if (uGlow > 0.) { vec3 l = texture(uAura, vT).rgb * uGlow; o = spill(o, l); if (l.r + l.g + l.b > .002) { float n = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))) - .5; o += vec4(n, n, n, -n) / 255.; } } o *= uFade; if (uSoft.x > 0.) o *= smoothstep(0., uSoft.x, min(vT.x, 1. - vT.x)) * smoothstep(0., uSoft.y, 1. - vT.y); }      // n: a grain finer than the screen can show, or faint light would lie in rings. uSoft: whatever still reaches the edge of its picture ends softly`;

export class Stage {
  constructor(canvas, powerPreference = 'high-performance') {
    const r = this.r = new THREE.WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference });
    this.light = false;
    r.outputColorSpace = THREE.LinearSRGBColorSpace; r.autoClear = false; r.setClearColor(0, 0); r.info.autoReset = false;
    this.canvas = canvas; this.views = []; this.draw = new Draw(r); this.time = 0; this.leaving = null; this.show = new Show();
    this.motion = motionUniforms(THREE); this.motion.uEar.value = this.ear = new THREE.DataTexture(new Float32Array(BANDS * ROWS * 4), BANDS, ROWS, THREE.RGBAFormat, THREE.FloatType);
    this.motion.uSway.value = this.sway = new THREE.DataTexture(new Float32Array(BANDS * ROWS * 4), BANDS, ROWS, THREE.RGBAFormat, THREE.FloatType); for (const t of [this.ear, this.sway]) Object.assign(t, { magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, wrapT: THREE.RepeatWrapping, needsUpdate: true });
    this.host = beadHost(this.draw); prepareWater(r, this.host); this.beads = new Map(); this.air = new Spray(); this.airGL = new SprayGL(r, this.host.look);
    const lay = this.lay = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: LAY_VS, fragmentShader: LAY_FS, uniforms: { uPic: { value: null }, uAura: { value: null }, uGlow: { value: 0 }, uRect: { value: new THREE.Vector4() }, uFade: { value: 1 }, uSoft: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2)); g.setIndex([0, 1, 2, 2, 1, 3]); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 9); this.quad = new THREE.Mesh(g, lay); this.quad.frustumCulled = false; this.scene = new THREE.Scene(); this.scene.add(this.quad); this.cam = new THREE.Camera();
    this.n = 0; this.waiting = new Map(); this.growers = []; this.home = new Map(); this.most = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) >> 1));
    this.resize();
  }
  /** Let the graphics card get everything ready beside us. Resolves when the desk can be drawn; the close look follows on its own. dyed: some plant has markings, see draw.js */
  async warm(dyed) { const t = new THREE.WebGLRenderTarget(4, 4); this.r.setRenderTarget(t); try { await this.draw.compile(dyed); } finally { this.r.setRenderTarget(null); this.draw.later?.finally(() => t.dispose()); } }
  /** Draw every part of a plant once, small and unseen, from afar (0) or close up (1). The card only finishes a program when it first draws with it. */
  async rehearse(view, close) {
    const v = view, b = v.built; if (!b) return; const m = v.model, S = 96, foot = -v.pot.H, cam = new v.camera.constructor(), light = lightFor(null); this.draw.update(m, b); v.sent = v.version; v.moved = true;
    cam.set({ x: S / 2, y: S * .95, k: S * .6, yaw: 0, pitch: .1, foot, aim: 0, D: DIST, rect: { x: 0, y: 0, w: S, h: S } });
    const wait = () => this.draw.done();
    const w = new Water(), organs = b.id.slice(0, 40); for (const o of organs) { w.add(o, .1, .5, .006); w.haze(o, .1, .6, 6); }
    const beads = new Beads(this.r, this.host), V = new THREE.Vector3(), eye = { vp: this.vp(cam), eye: new THREE.Vector3(...cam.eye), fwd: new THREE.Vector3(...cam.fwd), right: new THREE.Vector3(...cam.right), up: new THREE.Vector3(...cam.up), pixel: 1 / cam.f, light, near: DIST - .5, centre: V, scale: 1 };
    const air = new Spray(), t = new THREE.WebGLRenderTarget(S, S); for (let i = 0; i < 6; i++) { air.emit(-.3, .3, 0, [1, 0, 0], .05); air.dust(0, .2, 0); air.fall(0, .3, 0, .01); }
    this.host.patient = true;                             // here, waiting for the compiler is the point
    beads.update(w, v.slotOf, b.n, true); this.draw.render(m, { day: b.day, width: S, height: S, view: cam.view, proj: cam.proj, eye: cam.eye, light, close, focus: DIST, blur: close * .5, backdrop: close, motion: this.motion, moisture: .5, wet: { beads, eye } }); this.host.patient = false; await wait();
    beads.glints(t, eye, [0, 0, S, S], 1); this.airGL.draw(air, eye, t, [0, 0, S, S]); await wait();
    beads.free(); t.dispose(); v.key = '';
  }
  /** The same for the kind of leaf no plant here has yet, with markings or without, on a double that stands nowhere. */
  async rehearseOther(view) { const v = Object.create(view); v.built = { ...view.built, dyed: !isDyed(view.built) }; v.model = this.draw.make(view.own, view.genome, null); try { for (const close of [0, 1]) await this.rehearse(v, close); } finally { this.draw.free(v.model); } }
  /** Ask a background worker for something. Each plant has a worker it stays with; there are up to four, so a full garden wakes quickly. */
  ask(job, o) {
    let i = this.home.get(o.id) ?? 0; if (o.id && job !== 'forget' && !this.home.has(o.id)) { const n = Array(this.most).fill(0); for (const h of this.home.values()) n[h]++; i = n.indexOf(Math.min(...n)); this.home.set(o.id, i); } if (job === 'forget') this.home.delete(o.id);
    return this.tell(i, job, o);
  }
  tell(i, job, o) {
    const w = this.growers[i] ||= (() => {
      const w = new Worker(new URL('./grower.js', import.meta.url), { type: 'module' }), mine = f => { for (const [n, q] of this.waiting) if (q.w === w) { this.waiting.delete(n); f(q); } };
      w.onmessage = ({ data }) => { const q = this.waiting.get(data.n); this.waiting.delete(data.n); if (q) data.error ? q.no(new Error(data.error)) : q.ok(data.out); };
      w.onerror = e => { mine(q => q.no(new Error(e.message))); console.error('grower: ' + e.message); }; return w;
    })();
    return new Promise((ok, no) => { const n = ++this.n; this.waiting.set(n, { ok, no, w }); w.postMessage({ job, n, ...o }); });
  }
  /** Of these seeds, the one least like any plant in the garden. */
  async stranger(seeds) { const hearts = (await Promise.all(this.growers.map((w, i) => w && this.tell(i, 'hearts', {})))).flat().filter(Boolean); return this.tell(0, 'stranger', { seeds, hearts }); }

  /** pot: null, or the { kind, n } chosen for it */
  add(id, seed, genome, age, pot = null) { const v = new View(this, id, seed, genome, age); v.model = this.draw.make(v.own, v.genome, pot); v.model.dressed?.then(() => this.fresh(v)); v.fresh = this.time > 0; this.views.push(v); return v; }
  /** Seconds since a pot was set down here. One that was here from the start stands there already. */
  since(v) { return v.fresh ? this.time - (v.came ?? this.time) : 99; }
  /** Something about this plant looks new although it has not moved. changed: set by the app, to wake its loop */
  fresh(v) { v.key = ''; this.changed?.(); }
  remove(v) { if (v.gone) return; v.gone = true; if (v.still) this.draw.free(v.still); this.views.splice(this.views.indexOf(v), 1); this.draw.free(v.model); this.beads.get(v)?.free?.(); this.beads.delete(v); this.ask('forget', { id: v.id }); }
  resize() { this.ratio = Math.min(2, window.devicePixelRatio || 1); this.W = innerWidth; this.H = innerHeight; this.r.setPixelRatio(this.ratio); this.r.setSize(this.W, this.H, false); for (const v of this.views) v.key = ''; }

  // ---------- hands ----------
  spray(x, y, dt, views) { this.nozzle = { x, y, views }; this.pumped = (this.pumped || 0) + dt; }
  leans(v, x) { if (!this.airK) return -1; const b = v.box(); return this.air.lean(x / this.airK, (b.x + b.w / 2) / this.airK, Math.min(this.unit(v), .8 * this.H / this.airK)); }
  puff(hit, a) { const v = hit.pot.view, p = this.toAir(v, hit.point); for (let i = 0; i < 26 * a; i++) this.air.dust?.(p[0], p[1], p[2], this.unit(v)); }

  // ---------- the air is one space for all pots, as large on the screen from near as from afar: units are plant units at desk size, x to the right along the desk, y up ----------
  unit(v) { return v.at.k / this.airK; }
  toAir(v, [x, y, z]) { const c = v.camera.project(x, y, z), s = this.unit(v); return [c[0] / this.airK, (this.H - c[1]) / this.airK, (v.camera.D - c[2]) * s]; }
  airPlants(list) {
    this.wallDue = true;                                   // the map of a pot takes some milliseconds: one in a frame
    return list.filter(i => i.view.built && !i.hidden).map(i => { const v = i.view; return Object.assign(v.stand ||= { water: v.water, view: v }, { targets: v.leaves, wall: this.wallOf(v), eye: v.camera, px: this.airK, high: this.H, scale: this.unit(v), soil: v.pot.soil, rim: v.pot.rim, floor: -v.pot.H }); });
  }

  // ---------- one moment ----------
  render({ dt, time, sky, ears, reaction, list, closeness }) {
    this.time = time; const M = this.motion, light = { ...lightFor(sky) }, drops = [];
    // the room's air: still most of the time, with a slow breath now and then
    const breath = .5 + .5 * Math.sin(time * .11) * Math.sin(time * .037 + 2), a = time * .021; M.uAir.value.set(.010 + .012 * breath, .25 * Math.sin(time * .19), Math.cos(a), Math.sin(a)); M.uClock.value = time % (1200 * Math.PI);      // every slow swing is a whole number of hundredths, so this start-over cannot be seen
   
    if (reaction > 1 && !this.draw.rehearsed) { this.draw.wanted = ears.presence > .02; this.draw.rehearse(); reaction = 1; }      // the wild part starts when the card is ready for it
    const music = this.show.step(dt, ears, reaction) * ears.presence, wild = this.show.wild, hush = (1 - mix(.24, .05, clamp(sky?.day ?? 1)) * clamp(music)) * (1 - mix(.42, .16, clamp(sky?.day ?? 1)) * wild); for (const k of ['keyCol', 'skyTop', 'skyHor', 'ground']) light[k] = light[k].map(v => v * hush);      // after dark the room dims a little when music plays, so the plants' own light can be seen; by day the desktop stays bright, so they do too
    M.uReact.value = music > .004 ? music : 0; M.uWild.value.set(music > .004 ? wild : 0, this.show.power, this.show.surge, this.show.far); M.uHead.value = ears.head + ears.tick; if (music > .004) { this.ear.image.data.set(ears.tex); this.ear.needsUpdate = true; if (wild) { this.sway.image.data.set(ears.sway); this.sway.needsUpdate = true; } }
    this.airK = 250 * clamp(this.H / 900, .75, 1.8);
    this.water(dt, list, drops);
    // paint
    const order = list.filter(i => !i.hidden).sort((p, q) => (p.near || 0) - (q.near || 0)), R = this.r, D = this.ratio; this.painted = 0;
    for (const i of list) { i.view.at = i; i.view.see(i.day, i.playing); i.view.fit(dt); }
    for (const i of list) this.crown(i, dt);
    this.going = this.goes || 0; this.goes = 0; this.room = 3; this.beat = mix(this.beat ?? dt, Math.min(dt, .1), .1); for (const i of order) this.paint(i, dt, light, closeness, music);
    // nothing new anywhere: leave the screen as it is
    let coming = false; for (const i of order) if (this.since(i.view) < 3) { coming = true; this.changed?.(); }
    const same = [this.W, this.H, order.length, closeness, this.air.n].join(); if (!coming && !this.painted && !this.air.n && same === this.same) return drops; this.same = same;
    R.setRenderTarget(null); R.setViewport(0, 0, this.W, this.H); R.clear(true, false, false);
    for (const i of order) {
      // a new pot is set down, it does not just appear
      const v = i.view; if (!v.pic) continue; v.came ??= time; const set = clamp(this.since(v) / .75), high = 26 * (1 - set) ** 3, q = { ...v.rect, y: v.rect.y - high }, U = this.lay.uniforms; U.uPic.value = v.pic; U.uAura.value = v.model.aura || null; U.uGlow.value = v.model.aura ? v.model.glow : 0; U.uRect.value.set(q.x / this.W * 2 - 1, 1 - (q.y + q.h) / this.H * 2, (q.x + q.w) / this.W * 2 - 1, 1 - q.y / this.H * 2); U.uFade.value = (i.near ? 1 : 1 - closeness) * smooth(Math.min(1, set * 2.4)); U.uSoft.value.set(v.roam && !i.near ? 50 / q.w : 0, 50 / q.h); R.render(this.scene, this.cam);
      const b = this.beads.get(v); if (b && v.wet) b.glints(null, v.eyeGL, [Math.round(q.x * D), Math.round((this.H - q.y - q.h) * D), Math.round(q.w * D), Math.round(q.h * D)], U.uFade.value);
    }
    if (this.air.n) this.airGL.draw(this.air, this.airView(list, light), null, [0, 0, Math.round(this.W * D), Math.round(this.H * D)]);
    return drops;
  }

  /** The middle of the plant and its size, wherever it has grown to: the pollen of light circles round it. */
  crown(i, dt) {
    const v = i.view; v.roam = this.show.wild > 0; if (!v.roam) return;
    if (v.built && v.mid?.b !== v.built) { const d = v.built.organs, n = v.built.n, s = [0, 0, 0]; for (let r = 0; r < n; r++) for (let q = 0; q < 3; q++) s[q] += d[r * 64 + q] / n; v.mid = { b: v.built, s }; }
    const b = v.shape, tall = Math.max(b.top, .1), m = v.mid?.s || [0, .1, 0], r = clamp(.50 * tall + .20 * b.wide + .13, .30, 1.15), C = { x: m[0] * .8, y: Math.max(mix(tall * .62, m[1], .4) + .06, r * 1.12 - .6 * v.pot.H), z: m[2] * .8, r }, c = v.heart ||= C; for (const q in C) c[q] += (C[q] - c[q]) * ease(dt, .8);
  }

  /** Paint one plant, if anything about it has changed. */
  paint(i, dt, light, closeness, music) {
    const v = i.view, near = i.near || 0; if (!v.built || v.model.wait && !v.pic) return;      // a plant whose pot is still in the kiln comes a moment later
    // On a dense screen only the little pictures can cost less. Keep the canvas, pointer,
    // close look and photographs at the usual resolution, and every sample round a leaf.
    const D = this.light && !near ? Math.min(1.25, this.ratio) : this.ratio;
    const moving = v.swing(dt), b = v.shape, foot = -v.pot.H, close = near > 0;
    const D0 = DIST * mix(1, clamp(.35 + .65 / Math.max(1, i.k / 900), .3, 1), near);       // step closer for the macro view, for a truer lens
    const top = Math.max(b.top, v.built.top) - foot, wide = Math.max(b.wide, v.built.wide, v.pot.rim * 2.6), cam = v.camera;
    let rect; if (close) rect = { x: 0, y: 0, w: this.W, h: this.H }; else { const c = v.roam && v.heart, need = c && [Math.max(wide + .5 * c.r, 3.1 * c.r + 2 * Math.abs(c.x)), Math.max(top + .35 * c.r, c.y + 1.6 * c.r - foot)], fits = v.fits = c ? need.map((n, q) => { const h = v.fits?.[q] || 0; return h > n && h < n * 1.5 ? h : n * 1.08; }) : null, [W, T] = fits || [wide, top], under = Math.ceil((Math.max(0, foot - Math.min(b.low, v.built.low)) + wide * .03) * i.k), w = Math.ceil(W * i.k + 2 * MARGIN), h = Math.ceil(T * i.k + 2 * MARGIN + v.pot.rim * i.k * .12) + under; rect = { x: Math.round(i.x - w / 2), y: Math.round(i.y + MARGIN * .8) + under - h, w, h }; }
    cam.set({ x: i.x, y: i.y, k: i.k, yaw: i.yaw, pitch: i.pitch, foot, aim: mix(foot + top * .5, foot + top * .5, near), D: D0, rect }); if (i.hold) cam.hold(i.hold); v.rect = rect;
    const damp = i.moisture * (v.built.day < 1 ? mix(.2, 1, smooth(clamp((this.since(v) - .8) / 1.8))) : 1);      // the soil round a new seed is dry until its first water
    // is there anything new to see?
    const lit = light.keyCol[0] + light.keyDir[0] * 3 + light.exposure, key = [v.version, i.k.toFixed(3), i.x.toFixed(2), i.y.toFixed(2), i.yaw.toFixed(4), cam.px.toFixed(1), cam.py.toFixed(1), i.pitch.toFixed(4), damp.toFixed(2), lit.toFixed(3), rect.w, rect.h].join(), wet = v.water.n + v.water.nFine > 0;
    // still air moves a leaf less than a pixel in a twelfth of a second
    v.idle = (v.idle || 0) + dt; const rest = !moving && music < .004 && !wet && !close && !v.roam, going = v.flow.pace * i.k * D, gap = clamp(.6 / going, Math.max(1 / 62, this.going / 260, this.going * this.beat / 3), this.light ? 1 / 6 : 1 / 13); if (going > 8 && !close) { this.goes = (this.goes || 0) + 1; this.changed?.(); }      // while it grows: so often that nothing moves by more than about half a dot at once, and less often when many do: about three a frame
    if (rest && (going > 8 && v.pic ? v.idle < gap - .002 || this.room < 1 : key === v.key && v.idle < gap - .002)) return; if (going > 8) this.room--; const told = v.grow(v.idle); v.key = key; v.idle = 0; this.painted++;
    const m = v.model; if (v.sent !== v.version) { this.draw.update(m, v.built, !!v.sent); v.sent = v.version; v.moved = true; } else if (told) this.draw.move(m, v.built);
    const M = this.motion, to = [cam.eye[0], cam.eye[2]], far = Math.hypot(...to) || 1; M.uFace.value.set(to[0] / far, 0, to[1] / far, this.show.flow);
    if (v.roam) { M.uMany.value.set(v.built.n, v.seed % 2 ? 1 : -1, 0, 0); M.uHeart.value.set(v.heart.x, v.heart.y, v.heart.z, v.heart.r); }
    v.push.forEach((p, n) => { M.uPushP.value[n].set(...p.p, p.r); M.uPushV.value[n].set(...p.x, 0); }); M.uJolt.value.set(...v.bump.x);
    let beads = null; if (wet) { beads = this.beads.get(v); if (!beads) this.beads.set(v, beads = new Beads(this.r, this.host)); beads.setWall(v.wall); beads.update(v.water, v.slotOf, v.built.n, v.moved); v.moved = false; } v.wet = wet;
    const front = Math.min(b.wide * .25, .3), reach = v.reach ||= { o: front }, want = i.focus ? D0 - cam.project(...i.focus)[2] : front; reach.o = mix(reach.o, want, close ? ease(dt, .22) : 1);      // in front of its middle, so that a zoom does not leave it behind
    const zoom = i.k / Math.max(1, this.H * .5);
    v.eyeGL = { vp: this.vp(cam), eye: new THREE.Vector3(...cam.eye), fwd: new THREE.Vector3(...cam.fwd), right: new THREE.Vector3(...cam.right), up: new THREE.Vector3(...cam.up), pixel: 1 / (cam.f * D), light, near: Math.max(.05, D0 - b.wide / 2) };
    const nativeHeight = D === this.ratio ? undefined : Math.round(rect.h * this.ratio);
    const pic = this.draw.render(m, { day: v.built.day, width: Math.round(rect.w * D), height: Math.round(rect.h * D), nativeHeight, view: cam.view, proj: cam.proj, eye: cam.eye, light, close: near, focus: D0 - reach.o, blur: close ? clamp(zoom * .55) * near : 0, backdrop: smooth(near), motion: M, moisture: damp, wet: wet ? { beads, eye: v.eyeGL } : null });
    v.pic = pic?.texture;
  }
  vp(c) { return new THREE.Matrix4().fromArray(c.proj).multiply(new THREE.Matrix4().fromArray(c.view)); }

  // ---------- water ----------
  water(dt, list, drops) {
    const here = list.filter(i => i.view.at), just = !this.nozzle && here.find(i => { const t = this.since(i.view); return t > .7 && t < 1.7 && !i.near && i.view.built?.day < 1; });
    const N = this.nozzle || just && { x: just.x - .24 * this.air.side * just.k, y: just.y - (just.view.pot.H + .05) * just.k, views: [just.view] }; this.nozzle = null; /* whoever plants a seed waters it */ if (!here.length) return; const busy = N || this.air.n || here.some(i => i.view.water.n || i.view.water.nFine); if (!busy) return;
    const stands = this.air.n || N ? this.airPlants(here) : [];
    if (N) {
      const x = N.x / this.airK, y = (this.H - N.y) / this.airK; let best = null, far = 1e9; for (const s of stands) { if (!N.views.includes(s.view)) continue; const b = s.view.box(), cx = (b.x + b.w / 2) / this.airK, cy = (this.H - b.y - (b.h - s.view.pot.H * s.view.at.k) * .5) / this.airK, d = Math.hypot(cx - x, cy - y); if (d < far) { far = d; best = { v: s.view, x: cx, y: cy, scale: s.scale }; } }
      // the mist comes down where the pointer is, on the leaf that is there. Never larger than the picture, however near it is
      if (best) { const v = best.v, h = v.pick(N.x, N.y), z = h ? (v.camera.D - h.depth) * best.scale : 0, size = Math.min(best.scale, .8 * this.H / this.airK), a = this.air.aim(x, y, z, best.x, size, dt), k = size / best.scale; this.air.emit(...a.from, a.dir, dt, { scale: size });
        this.air.at = [mix(this.W / 2 / this.airK, best.x, k), mix(this.H / 2 / this.airK, best.y, k), 0]; }      // who looks at the bow stands still before the plant: the bottle finds it
    }
    if (stands.length) {
      const { landed, caught } = this.air.step(dt, stands);
      for (const l of landed) { drops.push({ size: l.size, pan: clamp(l.x * this.airK / this.W * 2 - 1, -1, 1) }); if (l.organ >= 0) l.plant.view.touch(l.organ, 0, 5 + 10 * l.size); }
      for (const [p, volume] of caught) p.view.drunk += volume * DRINK;
    }
    for (const i of here) { const v = i.view, w = v.water; if (!w.n && !w.nFine && !w.nTrail || !v.built) continue; const T = v.leaves; if (v.wall) T.organs[POT] = v.wall.organ; for (const f of w.step(dt, T.organs, id => !!T.organs[id], null)) { const p = this.beads.get(v)?.placeOf(f.organ, f.random) || T.placeOf(f.organ, f.u, f.v); if (p) { const q = this.toAir(v, [p.x, p.y, p.z]); this.air.fall(q[0], q[1], q[2], f.r, f.organ, v.stand, this.unit(v)); } } }
  }
  /** The wall of its pot as the mist and the drops on it know it, from the mesh that is drawn. A chosen pot is always glazed, a plant's own may be bare clay. */
  wallOf(v) {
    const m = v.model, g = m?.view.close.pot?.geometry, a = g?.attributes, k = m?.skin ? {} : v.pot.look || {}; if (!a?.normal || !g.index || v.walled === g || !this.wallDue) return v.wall; v.walled = g; this.wallDue = false;
    return v.wall = new Wall(a.position.array, a.normal.array, g.index.array, v.pot, { raw: !!k.raw, shine: k.gloss });
  }
  /** A flat view for what is in the air: the desk seen straight on, from so far that near and far things stand where the plants do. */
  airView(list, light) {
    const D = 1000, w = this.W / this.airK, h = this.H / this.airK, c = [w / 2, h / 2, 0], f = this.airK * D, P = new THREE.Matrix4(), n = 500, r = 1500; P.elements.fill(0); P.elements[0] = 2 * f / this.W; P.elements[5] = 2 * f / this.H; P.elements[10] = (r + n) / (n - r); P.elements[11] = -1; P.elements[14] = 2 * r * n / (n - r);
    const V = new THREE.Matrix4().makeTranslation(-c[0], -c[1], -D), a = this.air; return { vp: P.multiply(V), eye: new THREE.Vector3(c[0], c[1], D), fwd: new THREE.Vector3(0, 0, -1), right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0), pixel: 1 / (f * this.ratio), light, scale: a.scale, centre: new THREE.Vector3(...a.at) };
  }

  /** Lets the card compile what these kinds of pot need, a few beside each other, before anyone waits for them. */
  async firePots(kinds) { const left = [...new Set(kinds)].filter(k => !this.draw.skins.isReady(k)), go = async () => { while (left.length) await this.draw.skins.need(left.shift()).catch(() => { }); }; await Promise.resolve(this.draw.later).catch(() => { }); return Promise.all([go(), go(), go()]); }
  /**
   * A small picture of this plant's pot as it would look in that kind: soil in it, no plant, nothing behind it. choice null: the pot it came in.
   * Resolves to a canvas of size x size pixels. One after the other, with frames between, so a whole shelf of them is never felt.
   */
  potPicture(view, choice, size = 160) { const p = (this.pictures || Promise.resolve()).then(() => this._potPicture(view, choice, Math.round(size))); this.pictures = p.catch(() => { }); return p; }
  async _potPicture(v, choice, S) {
    const breath = () => new Promise(r => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); r(); }); }); if (v.gone) return null; await breath();
    const m = v.still ||= this.draw.still(v.model); clearTimeout(v.stillT); v.stillT = setTimeout(() => { if (v.still) { this.draw.free(v.still); v.still = null; } }, 15000);
    if (!await this.draw.setPot(m, choice) && choice) return null; await breath(); if (v.gone || v.still !== m) return null;
    const p = m.shape, cam = this.stillEye ||= new v.camera.constructor(), pitch = .20, w = p.rim * 2 + p.lip * 2, tall = p.H * Math.cos(pitch) + w * Math.sin(pitch), k = S * .94 / Math.max(w * 1.03, tall * 1.03, v.own.rim * 2.3), foot = -p.H;
    cam.set({ x: S / 2, y: S / 2 + (p.H * Math.cos(pitch)) * k / 2, k, yaw: 0, pitch, foot, aim: foot * .5, D: DIST, rect: { x: 0, y: 0, w: S, h: S } });
    const out = this.draw.render(m, { day: 1, width: S, height: S, view: cam.view, proj: cam.proj, eye: cam.eye, light: lightFor(null), moisture: .4 }), px = new Uint8Array(S * S * 4); await this.r.readRenderTargetPixelsAsync(out.target, 0, 0, S, S, px);
    return toCanvas(px, S, S);
  }

  /** A still picture of one plant, large, with a quiet backdrop. */
  async photo(view, list) {
    const c = document.createElement('canvas'), i = list.find(i => i.view === view); if (!i || !view.pic) return null; const D = this.ratio; view.key = ''; const t = this.draw.flat(view.model), w = t.width, h = t.height, px = new Uint8Array(w * h * 4); this.r.readRenderTargetPixels(t, 0, 0, w, h, px); if (t !== view.model.out) t.dispose();
    c.width = w; c.height = h; const g = c.getContext('2d'), d = g.createImageData(w, h); for (let y = 0; y < h; y++) d.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); for (let k = 0; k < d.data.length; k += 4) { const a = d.data[k + 3]; if (a && a < 255) for (let q = 0; q < 3; q++) d.data[k + q] = Math.min(255, d.data[k + q] * 255 / a); }
    g.putImageData(d, 0, 0); return new Promise(ok => c.toBlob(async b => ok(b && await b.arrayBuffer()), 'image/png'));
  }
}
const smooth = t => t * t * (3 - 2 * t);
/** What the card drew, upside down and already multiplied by its alpha, as a canvas. */
function toCanvas(px, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), d = g.createImageData(w, h); for (let y = 0; y < h; y++) d.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  for (let k = 0; k < d.data.length; k += 4) { const a = d.data[k + 3]; if (a && a < 255) for (let q = 0; q < 3; q++) d.data[k + q] = Math.min(255, d.data[k + q] * 255 / a); } g.putImageData(d, 0, 0); return c;
}
const DRINK = 1500;                                        // a droplet's volume as a share of a full pot. Only a little extra: the pot being sprayed fills by time, see app.js
