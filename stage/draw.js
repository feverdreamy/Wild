// Draws one plant, with its pot and its shadow, into the plant's own see-through picture.
//
//   const draw = new Draw(renderer);
//   const model = draw.make(potShape, genome, choice);     choice: null for the pot it came in, or { kind, n } of potkinds.js
//   draw.setPot(model, choice)                             another pot for a living plant
//   draw.update(model, build(record, day));                whenever the plant has grown
//   draw.render(model, { day, width, height, view, proj, eye, light, close, ... }) -> { texture, width, height }
//
// What costs little and changes every frame: the shadow of the window, and the picture.
// What is done only when the plant has grown (or the sun has walked on): the soft light of the sky. 16 small depth maps are drawn
// round the plant, and each organ keeps in a small tile how much of the room it sees.
import * as THREE from 'three';
import { HEAD, SHADOW_FS, lightUniforms, setLight, skyDirs, rimDir, LIGHTS } from './gl/light.js';
import { motionUniforms } from './gl/motion.js';
import { NET_FS } from './gl/tissue.js';
import { LEAF } from './gl/leaf.js';
import { PETAL } from './gl/petal.js';
import { QUAD_VS, HALF_FS, GATHER_FS, SOFTEN_FS, FINISH_FS, BLOOM_FIRST, BLOOM_DOWN, BLOOM_UP, BLOOM_MIX } from './gl/post.js';
import { SHRINK_FS, SMOOTH_FS, HALO } from './gl/small.js';
import { MOTE, GRAINS, GLINT_FS, GLINTS } from './gl/show.js';
import { STEM, stemUniforms, setStem, stemGeometry } from './gl/stem.js';
import { POT, SOIL, MOSS, GROUND, SOLID_SHADOW_VS, potUniforms, setPot, potGeometry } from './gl/pot.js';
import { potMesh } from './pot.js';
import { hangs, pierces, SHELF } from './potsets.js';
import { Skins, skinUniforms } from './gl/potskin.js';
import { goodPot, dressPot } from './potkinds.js';

const SKY_TILE = 512, ROW = 120;                        // size of one of the 16 sky maps, organs per row of light tiles
const DESK_SHADOW = 1024, CLOSE_SHADOW = 2048;
// Mesh of an organ: columns round it, rows along it, from this many pixels of length on. Leaves with lobes or teeth need more rows
const LOD = [[56, 60, 620], [40, 40, 300], [28, 24, 130], [20, 14, 58], [12, 9, 24], [8, 6, 0]];
const LOD_CUT = [[32, 104, 500], [20, 68, 215], [14, 44, 92], [10, 28, 38], [8, 16, 14], [8, 7, 0]];
const LOD_SHADE = [10, 11], LOD_SKY = [10, 8];

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** A grid of places on an organ, 0..1 round and 0..1 along, drawn once per organ in `ids`. */
function gridOf(cols, rows) {
  // the upper face ends at .4999 and the lower one starts at .5, each with a corner of its own on the rim: with one between them, half the last strip of a thin leaf had the colour and light of its back
  const round = []; for (let x = 0; x <= cols; x++) { if (cols > 5 && x * 2 === cols) round.push(.4999); round.push(x / cols); }
  const w = round.length, g = new Float32Array(w * (rows + 1) * 2), index = new Uint16Array(cols * rows * 6); let k = 0;
  for (let y = 0; y <= rows; y++) for (const x of round) { g[k++] = x; g[k++] = y / rows; }
  k = 0;
  for (let y = 0; y < rows; y++) for (let x = 0; x < w - 1; x++) { if (round[x] === .4999) continue; const a = y * w + x;
    index.set([a, a + 1, a + w, a + 1, a + w + 1, a + w], k); k += 6; }
  return { grid: new THREE.BufferAttribute(g, 2), index: new THREE.BufferAttribute(index, 1) };
}

/** One instanced mesh whose list of organs can be changed. */
class Batch {
  constructor(shape, material) {
    this.shape = shape; this.room = 0; this.mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), material);
    this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.set([]);
  }
  set(ids) {
    const n = ids.length;
    if (n > this.room || !this.room) {
      this.free(); this.room = Math.max(16, Math.ceil(n * 1.4)); const q = this.mesh.geometry = new THREE.InstancedBufferGeometry();
      q.setAttribute('grid', this.shape.grid); q.setIndex(this.shape.index);
      q.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e3);
      this.ids = new THREE.InstancedBufferAttribute(new Float32Array(this.room), 1);
      this.ids.setUsage(THREE.DynamicDrawUsage); q.setAttribute('aId', this.ids);
    }
    this.ids.array.set(ids); this.ids.needsUpdate = true; this.mesh.geometry.instanceCount = n; this.mesh.visible = n > 0;
  }
  /** The grid belongs to every plant: it must not go with this one, or another plant loses its leaves. */
  free() { const g = this.mesh.geometry; g.deleteAttribute('grid'); g.setIndex(null); g.dispose(); }
}

/** Does this plant have markings, or colours that change with age? Then it is drawn by the programs that know about them. */
export function isDyed(b) { if (b.dyed === undefined) { b.dyed = !!b.marks; for (let i = 0, d = b.organs; i < b.n && !b.dyed; i++) for (let k = 60; k < 64; k++) if (d[i * 64 + k]) b.dyed = true; } return b.dyed; }

export class Draw {
  constructor(renderer) {
    this.r = renderer; const gl = this.gl = renderer.getContext();
    for (const e of ['EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'OES_texture_float_linear',
        'EXT_float_blend']) gl.getExtension(e);
    const u = v => ({ value: v });
    this.U = {
      ...lightUniforms(THREE), ...motionUniforms(THREE), ...stemUniforms(THREE, renderer), ...potUniforms(THREE, renderer),
      uOrg: u(null), uDay: u(0), uNet: u(null), uNetN: u(null), uCell: u(null), uWet: u(null), uSlim: u(0),
      uLoop: u(new THREE.Vector2(5, 9)), uHalo: u(new THREE.Vector4()), uMarks: u(null), uNest: u(null), ...skinUniforms(),
    };
    this.bare = this._marks(null); this.U.uMarks.value = this.bare;
    this.dry = this.U.uWet.value = new THREE.DataTexture(new Uint8Array(64), 64, 1, THREE.RedFormat,
        THREE.UnsignedByteType); this.dry.needsUpdate = true;
    this.cam = new THREE.Camera(); this.grids = new Map(); this._materials(); this._quad(); this._net();
  }

  // ------------------------------------------------------------ setting up
  _materials() {
    const M = (vs, fs, o = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs,
          fragmentShader: fs, uniforms: this.U, blending: THREE.NoBlending, ...o });
    const over = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor,
          blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor,
          blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
    const organs = defines => ({ leaf: M(LEAF.vs, LEAF.fs, { defines }), petal: M(PETAL.vs, PETAL.fs, { defines }) });
    const both = defines => ({ ...organs(defines),
      stem: M(STEM.vs, STEM.fs, { defines, side: THREE.DoubleSide }), pot: M(POT.vs, POT.fs, { defines }), soil: M(SOIL.vs, SOIL.fs, { defines }),
          moss: M(MOSS.vs, MOSS.fs, { defines, side: THREE.DoubleSide }),
      // light on light never burns out
      ground: M(GROUND.vs, GROUND.fs, { defines, ...over }), halo: M(HALO.vs, HALO.fs, { defines, ...over, depthTest: false,
            blendSrc: THREE.OneMinusDstColorFactor }),
      mote: M(MOTE.vs, MOTE.fs, { defines, ...over }),
      glint: M(LEAF.glintVs, GLINT_FS, { defines, ...over }), glow: M(PETAL.glintVs, GLINT_FS, { defines, ...over }),
    });
    const two = { side: THREE.DoubleSide }, flat = { ...two, depthTest: false, depthWrite: false };
    const shades = defines => ({ leaf: M(LEAF.shadowVs, SHADOW_FS, { ...two, defines }), petal: M(PETAL.shadowVs, SHADOW_FS, { ...two, defines }) });
    const tiles = defines => ({ leaf: M(LEAF.tileVs, LEAF.tileFs, { ...flat, defines }), petal: M(PETAL.tileVs, PETAL.tileFs, { ...flat, defines }) });
    this.m = {
      desk: both({ DESK: 1 }), close: both({}),
      // also for the 16 sky maps, with the plant held still
      shade: { ...shades({}), stem: M(STEM.shadowVS, SHADOW_FS, two), solid: M(SOLID_SHADOW_VS, SHADOW_FS, two) },
      tile: tiles({}),
    };
    this.skins = new Skins(this.r, this.U, M, this);           // the fancy pots. Nothing of them is compiled before one is wanted
    // the same leaves and petals for plants with markings or colours that change with age
    this.dyed = { desk: organs({ DESK: 1, DYED: 1 }), close: organs({ DYED: 1 }), shade: shades({ DYED: 1 }), tile: tiles({ DYED: 1 }) };
  }

  /**
   * Lets the card compile everything beside us, so nothing stutters later. Resolves when the desk view is ready; the close view follows on its own.
   * Rendering earlier works too, it only waits for the compiler. dyed: whether there are plants with markings, plants without any, or 'both'; what they need comes first, and the rest after
   */
  async compile(dyed = false) {
    const g = this.quad.geometry, scene = sets => { const s = new THREE.Scene();
      for (const set of sets) for (const m of Object.values(set)) { const q = new THREE.Mesh(g, m); q.frustumCulled = false;
        s.add(q); } return s; };
    const both = dyed === 'both', first = k => both ? { ...this.m[k], dyedLeaf: this.dyed[k].leaf, dyedPetal: this.dyed[k].petal } : dyed ? { ...this.m[k], ...this.dyed[k] } : this.m[k], rest = dyed ? this.m : this.dyed;
    await (this.first = this.r.compileAsync(scene([first('desk'), first('shade'), first('tile'), { a: this.f.shrink, b: this.f.smooth }]), this.cam));
    this.later = this.r.compileAsync(scene([first('close'), this.f]), this.cam);
    // the others are not needed yet, but a new plant may need them any day
    this.idle = both ? this.later : this.later.then(() => { const r = this.r, was = r.getRenderTarget(); r.setRenderTarget(this.net);
      const all = r.compileAsync(scene(['desk', 'shade', 'tile', 'close'].map(k => ({ a: rest[k].leaf, b: rest[k].petal }))), this.cam); r.setRenderTarget(was); return all; });
  }

  /**
   * A program is only finished when something is drawn with it: the compiler guesses one picture as its target, and ours have two. That build takes up to a second or two, once,
   * and nothing on the screen moves meanwhile. So everything that is not in use yet is drawn once ahead of time, one by one. After the first day it comes from a cache and takes no time.
   * calm: resolves at a moment when nobody would notice. this.rehearsed: true when the plants may go wild. this.wanted: music plays and they should, so that part does not wait for calm
   */
  rehearse(calm) { return this.ready ||= this._rehearse(calm || (async () => { })).catch(e => { this.rehearsed = true; console.error('rehearse: ' + (e.stack || e)); }); }
  async _rehearse(calm) {
    await (this.idle || this.later); const T = o => new THREE.WebGLRenderTarget(4, 4, o), two = T({ count: 2, samples: 4 }), one = T({ type: THREE.HalfFloatType, depthBuffer: false }); let slow = false;
    const go = async (m, t, v) => { await calm(); const from = performance.now(); this._guard(() => this._pass(m, t, v)); await this.done(); slow = performance.now() - from > 220; await new Promise(ok => setTimeout(ok, slow ? 400 : 24)); };
    // first the small ones that only a wild garden needs, then leaves and petals of the kind no plant here has yet, then the close look of those
    const { halo, mote, glint, glow } = this.m.desk; for (const m of [halo, mote, glint, glow]) await go(m, two);
    for (const k of ['bFirst', 'bDown', 'bUp', 'bMix']) await go(this.f[k], one, { uPix: new THREE.Vector4(1, 1, 1, 1), ...k === 'bFirst' || k === 'bDown' ? {} : { uK: 0 } }); this.rehearsed = true;
    for (const k of ['desk', 'shade', 'tile', 'close']) for (const m of [...Object.values(this.dyed[k]), ...Object.values(this.m[k])]) await go(m, two); two.dispose(); one.dispose();
    for (const kind of new Set(SHELF.map(s => s.kind))) { await calm(); await this.skins.need(kind).catch(() => { }); } return true;      // and the pots of the shelf
  }
  /** Resolves when the card has done all it was asked to, without holding anything up. */
  async done() {
    const gl = this.gl, s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); do await new Promise(ok => setTimeout(ok, 8)); while (gl.getSyncParameter(s, gl.SYNC_STATUS) !== gl.SIGNALED && !gl.isContextLost()); gl.deleteSync(s);
  }

  _quad() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position',
      new THREE.BufferAttribute(new Float32Array([-1, -1, 3, -1, -1, 3]), 2));
    this.quad = new THREE.Mesh(g, null); this.quad.frustumCulled = false; this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quad);
    const F = (fs, names, o = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: QUAD_VS,
          fragmentShader: fs, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      uniforms: Object.fromEntries(names.map(n => [n, n === 'uFoc' ? this.U[n] : { value: null }])), ...o });
    this.f = {
      shrink: F(HEAD + SHRINK_FS, ['uZ'], { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth, colorWrite: false }),
      smooth: F(HEAD + SMOOTH_FS, ['uT', 'uZ', 'uPix']),
      net: F(NET_FS, []),
      half: F(HALF_FS, ['uC', 'uD', 'uPix', 'uFoc']), gather: F(GATHER_FS, ['uC', 'uD', 'uPix', 'uFoc']),
      soften: F(SOFTEN_FS, ['uC', 'uD', 'uN', 'uPix', 'uFoc']),
      finish: F(FINISH_FS, ['uC', 'uD', 'uFar', 'uNear', 'uBloomT', 'uPix', 'uFoc', 'uMix', 'uBackA', 'uBackB']),
    };
    Object.assign(this.f, { bFirst: F(BLOOM_FIRST, ['uA', 'uPix']), bDown: F(BLOOM_DOWN, ['uA', 'uPix']), bUp: F(BLOOM_UP, ['uA', 'uB', 'uPix', 'uK']), bMix: F(BLOOM_MIX, ['uA', 'uB', 'uPix', 'uK']) });
    // exposure is already in the light the plant pass wrote
    this.f.finish.uniforms.uExp = { value: 1 };
  }
  _pass(material, target, values = {}) {
    for (const k in values) material.uniforms[k].value = values[k];
    this.quad.material = material; this.r.setRenderTarget(target); this.r.render(this.quadScene, this.cam);
  }

  /** The woven skin pattern, drawn once. */
  _net() {
    const t = new THREE.WebGLRenderTarget(1536, 1536, { count: 3, depthBuffer: false, wrapS: THREE.RepeatWrapping,
          wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
          magFilter: THREE.LinearFilter, anisotropy: 8 });
    this._guard(() => this._pass(this.f.net, t)); this.net = t; [this.U.uNet.value, this.U.uNetN.value, this.U.uCell.value] = t.textures;
  }

  /** The markings of one plant (marks.js), a layer for each way each of them grew. null: one empty layer, for plants without any */
  _marks(b) {
    const t = b ? new THREE.DataArrayTexture(b.data, b.w, b.h, b.layers) : new THREE.DataArrayTexture(new Uint8Array(2), 1, 1, 1);
    Object.assign(t, { format: THREE.RGFormat, type: THREE.UnsignedByteType, magFilter: THREE.LinearFilter, minFilter: b ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
      generateMipmaps: !!b, anisotropy: b ? 8 : 1, unpackAlignment: 1, needsUpdate: true }); return t;
  }

  _grid(size) { const k = size.join(); if (!this.grids.has(k)) this.grids.set(k, gridOf(size[0], size[1]));
    return this.grids.get(k); }

  /** Shadow maps are shared: every plant draws its own just before it is drawn. */
  _shadow(size) {
    this.sh ||= {}; if (this.sh[size]) return this.sh[size];
    const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType); depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    const map = new THREE.WebGLRenderTarget(size, size, { count: 2, depthTexture: depth, minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter, generateMipmaps: false });
    Object.assign(map.textures[1], { format: THREE.RedFormat, type: THREE.FloatType, minFilter: THREE.NearestFilter,
          magFilter: THREE.NearestFilter });
    const dB = new THREE.DepthTexture(size / 2, size, THREE.UnsignedIntType); dB.compareFunction = THREE.LessEqualCompare;
    dB.minFilter = dB.magFilter = THREE.LinearFilter;
    const small = new THREE.WebGLRenderTarget(size / 2, size, { depthTexture: dB, format: THREE.RedFormat, generateMipmaps: false });
    const soft = new THREE.WebGLRenderTarget(256, 256, { count: 2, depthBuffer: false, type: THREE.HalfFloatType,
          minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    return this.sh[size] = { size, map, small, soft };
  }

  // ------------------------------------------------------------ one plant
  /** shape: from potShape(). genome: the plant's own, for the colour of its bark and what is painted on its pot. */
  make(shape, genome, choice = null, pot = null) {
    const m = { shape, own: shape, hangs: hangs(genome), genome, built: null, version: 0, seen: '', U: {} };
    m.pot = pot || potGeometry(THREE, potMesh(shape)); m.shared = !!pot;
    m.org = null; m.gen = null; m.stem = null;
    const scene = () => { const s = new THREE.Scene(); s.matrixAutoUpdate = false; s.matrixWorldAutoUpdate = false; return s; };
    const put = (s, geometry, material, order) => { if (!geometry) return null;
      const q = new THREE.Mesh(geometry, material); q.frustumCulled = false; q.matrixAutoUpdate = false;
      q.renderOrder = order; s.add(q); return q; };
    m.view = {};
    for (const k of ['desk', 'close']) {
      const s = scene(), mat = this.m[k], v = m.view[k] = { scene: s, leaf: [], petal: [], cut: [] };
      const add = (list, sizes, material) => sizes.forEach((size, i) => { const b = new Batch(this._grid(size),
            material); b.mesh.renderOrder = i; s.add(b.mesh); list.push(b); });
      add(v.leaf, LOD, mat.leaf); add(v.cut, LOD_CUT, mat.leaf); add(v.petal, LOD, mat.petal);
      v.stem = put(s, new THREE.BufferGeometry(), mat.stem, 6); v.pot = put(s, m.pot.pot, mat.pot, 7);
      put(s, m.pot.soil, mat.soil, 8); put(s, m.pot.moss, mat.moss, 9); v.ground = put(s, m.pot.ground, mat.ground, 20);
      v.halo = new Batch(this._grid([1, 1]), mat.halo); v.halo.mesh.renderOrder = 30; s.add(v.halo.mesh);
      v.mote = new Batch(this._grid([1, 1]), mat.mote); v.mote.mesh.renderOrder = 31; s.add(v.mote.mesh);
      v.glint = [mat.glint, mat.glow].map(g => { const b = new Batch(this._grid([1, 1]), g); b.mesh.renderOrder = 32; s.add(b.mesh); return b; });      // on leaves, and in flowers
    }
    for (const [k, size] of [['shade', LOD_SHADE], ['sky', LOD_SKY]]) {
      const s = scene(), mat = this.m.shade, v = m[k] = { scene: s, leaf: new Batch(this._grid(size), mat.leaf),
            petal: new Batch(this._grid(size), mat.petal) };
      s.add(v.leaf.mesh, v.petal.mesh); v.stem = put(s, new THREE.BufferGeometry(), mat.stem, 2);
      v.pot = put(s, m.pot.pot, mat.solid, 3); put(s, m.pot.soil, mat.solid, 4);
    }
    { const s = scene(), v = m.tile = { scene: s, leaf: new Batch(this._grid([1, 1]), this.m.tile.leaf),
            petal: new Batch(this._grid([1, 1]), this.m.tile.petal) }; s.add(v.leaf.mesh, v.petal.mesh); }
    // sky maps: only their depth is used
    const d = new THREE.DepthTexture(SKY_TILE * 4, SKY_TILE * 4, THREE.UnsignedShortType);
    d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter;
    m.ao = new THREE.WebGLRenderTarget(SKY_TILE * 4, SKY_TILE * 4, { depthTexture: d, format: THREE.RedFormat,
          generateMipmaps: false });
    m.aoM = Array.from({ length: 16 }, () => new THREE.Matrix4()); m.aoE = .003;
    m.choice = null; m.skin = null; m.dressed = null; if (goodPot(choice)) { m.wait = true; m.dressed = this.setPot(m, choice); }
    return m;
  }

  /**
   * Puts the plant into another pot, without growing anything again. It takes about a tenth of a second for the strokes, laid in a worker, and the first
   * time a kind is used a little longer, until the card has compiled it; until then the plant keeps the pot it has (m.wait: it never had one). Resolves to true when it is done, false if something newer was asked for or it failed.
   */
  setPot(m, choice) {
    const c = goodPot(choice), same = (a, b) => a === b || a && b && a.kind === b.kind && a.n === b.n && a.form === b.form, turn = m.turn = (m.turn || 0) + 1;
    if (!c) { m.wait = false; if (m.skin) this._wear(m, null); m.choice = null; return Promise.resolve(true); }
    if (same(c, m.choice) && m.skin) return Promise.resolve(true);
    // what the desk needs to open is compiled first
    let d = dressPot(m.own, m.genome, c, m.hangs); const b = m.leaves || m.built; if (!m.hangs && c.form && b && pierces(d.shape, b)) { m.hangs = true; d = dressPot(m.own, m.genome, c, true); }      // leaves already hang where the wall would be
    const ready = this.skins.isReady(c.kind) ? null : Promise.resolve(this.first).catch(() => { }).then(() => this.skins.need(c.kind));
    const go = ([, art]) => { if (m.turn !== turn || m.freed) return null; this._guard(() => this._wear(m, this.skins.make(d, art))); m.choice = c; m.wait = false; return true; };
    return Promise.all([ready, this.skins.paint(d)]).then(go).catch(e => { console.error('pot ' + c.kind + ': ' + (e.stack || e)); if (m.turn === turn) m.wait = false; return false; });
  }
  /** The pot of m alone, without the plant, for a picture of it. Free it like any other. */
  still(m) {
    const s = this.make(m.own, m.genome, null, m.pot); s.hangs = m.hangs; s.leaves = m.built; const none = new Float32Array(0), k = Object.fromEntries(['position', 'normal', 'aS', 'aC', 'aM', 'aB'].map(n => [n, none]));
    this.update(s, { day: 1, n: 0, organs: none, leaf: none, petal: none, gen: new Float32Array(12), genRows: 1, stem: { ...k, index: new Uint32Array(0) }, low: -m.shape.H, top: 0, wide: m.shape.rim * 2, id: [], node: [], joints: [], joint: none }); return s;
  }
  /** Swaps the body of the pot and what it is drawn with. Soil, stones and moss stay. */
  _wear(m, skin) {
    const g = skin ? potGeometry(THREE, { pot: this.skins.mesh(skin), soil: null, moss: null, ground: null }).pot : m.pot.pot, mat = skin && this.skins.material(skin.kind), old = m.view.desk.pot.geometry, wasOn = m.view.desk.ground.geometry; m.shape = skin ? skin.dress.shape : m.own;
    let floor = m.pot.ground; if (m.shape.H !== m.own.H) { floor = m.pot.ground.clone(); const p = floor.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, -m.shape.H); } if (wasOn !== m.pot.ground) wasOn.dispose();
    for (const k of ['desk', 'close']) { m.view[k].ground.geometry = floor; m.view[k].pot.geometry = g; m.view[k].pot.material = mat ? mat[k] : this.m[k].pot; } for (const v of [m.shade, m.sky]) v.pot.geometry = g;
    const more = this.skins.extra(skin); for (const k of ['desk', 'close']) { const v = m.view[k]; if (v.more) { v.scene.remove(v.more); v.more.geometry.dispose(); v.more = null; } if (more) { const q = v.more = new THREE.Mesh(potGeometry(THREE, { pot: more[k].mesh }).pot, more[k].material); q.frustumCulled = false; q.matrixAutoUpdate = false; q.renderOrder = 10; v.scene.add(q); } }
    if (old !== m.pot.pot) old.dispose(); this.skins.free(m.skin); m.skin = skin; if (m.built) this._ball(m); m.dirty = true; m.seen = '';
  }

  /** Take over a newly built plant. The soft light is worked out again at the next render. going: it goes on from where it stood, so most of that light is still right, and is renewed bit by bit. */
  update(m, b, going = false) {
    const rows = Math.max(1, Math.ceil(b.n / 64)), size = 1024 * rows * 4;
    if (!m.org || m.org.image.height < rows) {
      m.org?.dispose(); const h = Math.max(rows, Math.ceil(rows * 1.3));
      m.org = new THREE.DataTexture(new Float32Array(1024 * h * 4), 1024, h, THREE.RGBAFormat, THREE.FloatType);
    }
    m.org.image.data.set(b.organs.length <= size ? b.organs : b.organs.subarray(0, size)); m.org.needsUpdate = true;
    if (!m.gen || m.gen.image.height !== b.genRows) { m.gen?.dispose();
      m.gen = new THREE.DataTexture(new Float32Array(12 * b.genRows), 3, b.genRows, THREE.RGBAFormat, THREE.FloatType); }
    m.gen.image.data.set(b.gen); m.gen.needsUpdate = true;
    if ((b.marks?.key || '') !== (m.marksKey || '')) { m.marks?.dispose(); m.marks = b.marks ? this._marks(b.marks) : null; m.marksKey = b.marks?.key; }
    this._dress(m, isDyed(b));
    m.stem?.dispose(); m.stem = stemGeometry(THREE, b.stem);
    for (const v of [m.view.desk, m.view.close, m.shade, m.sky]) v.stem.geometry = m.stem;
    for (const v of [m.shade, m.sky, m.tile]) { v.leaf.set(b.leaf); v.petal.set(b.petal); }
    const tall = 12 * Math.max(1, Math.ceil(b.n / ROW));
    if (!m.light || m.light.height < tall) {
      m.light?.dispose();
      m.light = new THREE.WebGLRenderTarget(17 * ROW, Math.ceil(tall / 12 * 1.3) * 12, { count: 2, depthBuffer: false,
            type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
            generateMipmaps: false });
    }
    // its first leaf over the rim: the wall draws in to where it grew, and a dish gets its foot
    if (!m.hangs && m.choice?.form && pierces(m.shape, b)) { const c = m.choice; m.hangs = true; m.choice = null; this.setPot(m, c); }
    m.built = b; this._ball(m); m.version++; m.left = 16; m.dirty ||= !going || !m.rim; m.seen = '';
  }
  /** The same parts in other places, on the way from one day to the next (flow.js). */
  move(m, b) {
    const d = m.org.image.data; d.set(b.organs.length > d.length ? b.organs.subarray(0, d.length) : b.organs); m.org.needsUpdate = true; if (b.bent) m.stem.attributes.position.needsUpdate = true; m.built = b; this._ball(m); m.left = 16; if (!(m.moves = (m.moves || 0) + 1 & 15)) m.version++;      // now and then it is looked up again which part needs how fine a mesh
  }
  /** The ball that holds plant and pot. */
  _ball(m) {
    const b = m.built, lo = Math.min(-m.shape.H - .01, b.low), hi = b.top + .03, half = Math.max(b.wide / 2, m.shape.rim) + .05, r = Math.hypot((hi - lo) / 2, half) * .98 + .02;
    // in steps, and a little too large: every other ball lays all shadows on other dots, and the whole plant would shimmer while it grows
    m.reach = 2 ** (Math.ceil(Math.log2(r * 1.03) * 8) / 8); const step = m.reach / 32; m.mid = [0, Math.round((lo + hi) / 2 / step) * step, 0];
  }

  /** Give a plant the programs that know about markings, or the plain ones */
  _dress(m, dyed) {
    if (!!m.dyed === dyed) return; m.dyed = dyed; const put = (v, set) => { for (const k of ['leaf', 'petal']) for (const b of [v[k], k === 'leaf' ? v.cut : []].flat()) if (b) b.mesh.material = set[k]; }, M = dyed ? this.dyed : this.m;
    put(m.view.desk, M.desk); put(m.view.close, M.close); put(m.shade, M.shade); put(m.sky, M.shade); put(m.tile, M.tile);
  }

  free(m) {
    m.freed = true; if (m.skin) this._wear(m, null);
    for (const v of [m.view.desk, m.view.close]) for (const b of [...v.leaf, ...v.cut, ...v.petal, v.halo, v.mote, ...v.glint]) b.free();
    for (const v of [m.shade, m.sky, m.tile]) { v.leaf.free(); v.petal.free(); }
    if (!m.shared) Object.values(m.pot).forEach(g => g?.dispose());
    for (const k of ['org', 'gen', 'stem', 'marks', 'light', 'ao', 'out']) m[k]?.dispose(); for (const t of m.spill || []) t.dispose(); m.ao.depthTexture.dispose();
  }

  // ------------------------------------------------------------ light
  /** Matrix that looks at the ball (mid, reach) from direction d. */
  _look(out, d, mid, reach) {
    const z = this._z ||= new THREE.Vector3(), x = this._x ||= new THREE.Vector3(), y = this._y ||= new THREE.Vector3();
    z.set(...d).normalize(); x.set(z.z, 0, -z.x); if (x.lengthSq() < 1e-6) x.set(1, 0, 0); x.normalize(); y.crossVectors(z, x);
    const k = 1 / reach, c = mid, dot = v => v.x * c[0] + v.y * c[1] + v.z * c[2];
    return out.set(x.x * k, x.y * k, x.z * k, -dot(x) * k, y.x * k, y.y * k, y.z * k, -dot(y) * k, -z.x * k, -z.y * k,
        -z.z * k, dot(z) * k, 0, 0, 0, 1);
  }

  /** Every organ looks round and notes how much of the room it sees. many: how many of the 16 maps are drawn anew. */
  _bake(m, rim, many = 16) {
    const U = this.U, r = this.r, still = [U.uReact.value, U.uAir.value.x, U.uJolt.value.clone(), U.uPushV.value.map(v => v.clone())];
    const wild = U.uWild.value.x; U.uWild.value.x = 0;
    U.uReact.value = 0; U.uAir.value.x = 0; U.uJolt.value.set(0, 0, 0); U.uPushV.value.forEach(v => v.set(0, 0, 0, 0));
    skyDirs(U, rim); m.aoE = 2 * m.reach / SKY_TILE; U.uAoE.value = m.aoE;
    const S = SKY_TILE, keep = U.uVP.value, ao = m.ao; U.uAo.value = null;
    for (let n = 0; n < many; n++) {
      const i = m.nth = ((m.nth ?? -1) + 1) % 16;
      const d = U.uAoD.value[i]; this._look(m.aoM[i], [d.x, d.y, d.z], m.mid, m.reach); U.uVP.value = m.aoM[i];
      ao.viewport.set((i & 3) * S, (i >> 2) * S, S, S); ao.scissor.copy(ao.viewport); ao.scissorTest = true;
      r.setRenderTarget(ao); r.clear(true, true, false); r.render(m.sky.scene, this.cam);
    }
    ao.scissorTest = false; ao.viewport.set(0, 0, S * 4, S * 4); U.uVP.value = keep;
    U.uAo.value = ao.depthTexture; U.uAoM.value = m.aoM; U.uTs.value.set(1 / m.light.width, 1 / m.light.height);
    U.uT0.value = U.uT1.value = null; r.setRenderTarget(m.light); r.render(m.tile.scene, this.cam);
    U.uWild.value.x = wild; U.uReact.value = still[0]; U.uAir.value.x = still[1]; U.uJolt.value.copy(still[2]);
    U.uPushV.value.forEach((v, i) => v.copy(still[3][i]));
    m.rim = rim; m.dirty = false; m.left = Math.max(0, m.left - many);
  }

  /**
   * From close by only part of the plant is in the picture. Then the whole shadow map goes to that part, so shadows stay fine on a single petal.
   * The window moves in whole texels and its size in steps, or the edges would swim while the camera glides. Returns its size as a share of the plant.
   */
  _zoomShadow(M, m, o, size) {
    const v = o.view, p = o.proj, away = Math.hypot(...o.eye.map((e, i) => e - m.mid[i])), e = M.elements, lo = [1, 1], hi = [-1, -1];
    for (const t of [Math.max(.02, away - m.reach), away + m.reach]) for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const a = (sx + p[8]) / p[0], b = (sy + p[9]) / p[5];
      const q = [0, 1, 2].map(i => o.eye[i] + t * (v[i * 4] * a + v[i * 4 + 1] * b - v[i * 4 + 2]));
      for (const i of [0, 1]) { const c = clamp(e[i] * q[0] + e[4 + i] * q[1] + e[8 + i] * q[2] + e[12 + i], -1, 1);
        lo[i] = Math.min(lo[i], c); hi[i] = Math.max(hi[i], c); }
    }
    const share = 2 ** (Math.ceil(Math.log2(Math.max(hi[0] - lo[0], hi[1] - lo[1]) / 2 + .05 / m.reach) * 4) / 4);
    if (share > .9) return 1;
    for (const i of [0, 1]) { const step = 2 * share / size, c = Math.round((lo[i] + hi[i]) / 2 / step) * step;
      for (const k of [0, 4, 8]) e[k + i] /= share; e[12 + i] = (e[12 + i] - c) / share; }
    return share;
  }

  _shadowPass(m, size, o) {
    const U = this.U, s = this._shadow(size), d = U.uKeyD.value, keep = U.uVP.value;
    this._look(U.uSM.value, [d.x, d.y, d.z], m.mid, m.reach);
    const share = o ? this._zoomShadow(U.uSM.value, m, o, size) : 1; U.uShP.value.set(2 * m.reach * share, 2 * m.reach, .13, size);
    U.uSh.value = U.uShB.value = U.uShT.value = U.uShZ.value = null; U.uVP.value = U.uSM.value;
    this.r.setRenderTarget(s.map); this.r.clear(true, true, false); this.r.render(m.shade.scene, this.cam); U.uVP.value = keep;
    this._pass(this.f.shrink, s.small, { uZ: s.map.textures[1] });
    this._pass(this.f.smooth, s.soft, { uT: s.map.textures[0], uZ: s.map.textures[1], uPix: 1 / 256 });
    U.uSh.value = s.map.depthTexture; U.uShB.value = s.small.depthTexture; U.uShT.value = s.soft.textures[0];
    U.uShZ.value = s.soft.textures[1];
  }

  // ------------------------------------------------------------ which organ gets which mesh
  _sort(m, o, v, mpp) {
    const key = [m.version, o.height, ...o.view, ...o.proj].map(x => +(+x).toFixed(5)).join(); if (v.key === key) return; v.key = key;
    const b = m.built, d = b.organs, e = o.eye, VP = this.U.uVP.value.elements;
    const lists = { leaf: LOD.map(() => []), cut: LOD.map(() => []), petal: LOD.map(() => []) }, glow = [];
    const see = id => {
      const k = id * 64, len = d[k + 8], x = d[k], y = d[k + 1], z = d[k + 2], a = Math.max(o.day, b.late || 0) - d[k + 3],
          grown = 1 - (1 - clamp(a / Math.max(d[k + 11], .01))) ** 2;
      const size = Math.max(len * grown, .002), D = Math.hypot(x - e[0], y - e[1], z - e[2]), near = Math.max(D - size * .5, .01);
      // outside the picture? (a ball of the organ's length round its base)
      const w = VP[3] * x + VP[7] * y + VP[11] * z + VP[15], cx = VP[0] * x + VP[4] * y + VP[8] * z + VP[12],
          cy = VP[1] * x + VP[5] * y + VP[9] * z + VP[13], ry = size * 1.35 * o.proj[5], rx = size * 1.35 * o.proj[0];
      if (w < -size * 1.35 || Math.abs(cx) > w + rx || Math.abs(cy) > w + ry) return null;
      return { id, D: D - size * .3, px: size / (near * mpp) };
    };
    for (const id of b.leaf) { const s = see(id); if (!s) continue;
      const cut = d[id * 64 + 20] > .5 && d[id * 64 + 21] > .02 || d[id * 64 + 22] > .05, L = cut ? LOD_CUT : LOD;
      lists[cut ? 'cut' : 'leaf'][L.findIndex(q => s.px >= q[2])].push(s); }
    for (const id of b.petal) { const s = see(id); if (!s) continue; lists.petal[LOD.findIndex(q => s.px * 1.25 >= q[2])].push(s); }
    for (const k in lists) lists[k].forEach((l, i) => v[k][i].set(l.sort((a, b) => a.D - b.D).map(s => s.id)));
    // organs that can light up get a soft halo, if there are not too many of them
    for (const list of [b.leaf, b.petal]) for (const id of list) { const g = d[id * 64 + 47];
      if (b.gen[g * 12 + 8] > .02 && d[id * 64 + 23] < .4) glow.push(id); }
    const most = 320, step = Math.max(1, glow.length / most), some = Array.from({ length: Math.min(glow.length, most) },
        (_, i) => glow[Math.floor(i * step)]); v.halo.set(some);
    // how many of these soft patches lie over each other: a leafy plant must not burn where a single flower only shines
    let area = 0; for (const id of some) area += (.5 * Math.max(d[id * 64 + 8], d[id * 64 + 9]) + .016) ** 2;
    v.haloGain = Math.min(step, .95 / Math.max(area * 1.4 / (b.wide * Math.max(b.top - b.low, .1) * .4), .02));
  }

  // ------------------------------------------------------------ the picture
  /**
   * view and proj are column-major arrays or THREE matrices. Water: wet = { beads: a Beads that is up to date, eye: its view (optional) }.
   * sharp: a chosen pot is painted as finely as this picture needs at once, not over the next frames. backdropColour: [[r, g, b] in the light, [r, g, b] away from it], linear, if the studio should not follow the light.
   */
  render(m, o) {
    if (!m.built) return null;
    const plain = q => q.elements || q; o = { day: m.built.day, close: 0, blur: 0, backdrop: 0, moisture: .4, ...o,
          view: plain(o.view), proj: plain(o.proj), eye: o.eye.isVector3 ? o.eye.toArray() : o.eye };
    const U = this.U, wet = o.wet?.beads || o.beads || null, close = o.close > .001, W = Math.max(8, Math.round(o.width)),
        H = Math.max(8, Math.round(o.height)), light = o.light || LIGHTS.day;
    return this._guard(() => {
      if (o.motion) for (const k in o.motion) if (U[k]) U[k].value = o.motion[k].value ?? o.motion[k];
      setLight(U, light); U.uDay.value = o.day; U.uOrg.value = m.org; U.uMarks.value = m.marks || this.bare; U.uGen.value = m.gen; U.uEye.value.set(...o.eye);
      (this._v ||= new THREE.Matrix4()).fromArray(o.view); U.uVP.value.fromArray(o.proj).multiply(this._v);
      const mpp = 2 / (o.proj[5] * H), focus = o.focus || 1, blur = close ? o.blur * Math.min(1, o.close) : 0;
      // px, the largest blur. Closer things blur faster, as in a real macro lens
      const most = blur > 0 ? Math.min(H * .035, blur * H * .034) : 0;
      U.uFoc.value.set(focus, blur > 0 ? blur * H * .030 * clamp(.55 / focus, .4, 3.2) : 0, most, mpp);
      const away = Math.hypot(o.eye[0] - m.mid[0], o.eye[1] - m.mid[1], o.eye[2] - m.mid[2]);
      // The sky maps live on into the close look. Keep the thinnest blades at their
      // normal width even when the desktop picture uses fewer pixels.
      const bladePixel = o.nativeHeight ? 2 / (o.proj[5] * o.nativeHeight) : mpp;
      U.uSlim.value = Math.min((close ? .30 : .42) * bladePixel * (close ? Math.min(focus, away) : away), .0014);
      U.uWet.value = wet?.wet || this.dry;
      setPot(U, m.shape, { moisture: o.moisture, day: o.day, low: m.built.low, top: m.built.top, wide: m.built.wide,
            width: W, height: H, shadow: 1 - .5 * o.backdrop });
      if (m.skin) { U.uGround.value.x = m.skin.dress.footR; this.skins.use(m.skin, { close, moisture: o.moisture, eye: o.eye, vp: U.uVP.value.elements, proj: o.proj, height: H, sharp: o.sharp }); }
      setStem(U, m.shape, m.genome, o.day, o.moisture);
      const rim = rimDir({ ...LIGHTS.day, ...light }),
          moved = !m.rim || rim[0] * m.rim[0] + rim[1] * m.rim[1] + rim[2] * m.rim[2] < .9975;
      if (m.dirty || moved) this._bake(m, rim); else if (m.left > 0) this._bake(m, m.rim, 4);
      skyDirsKeep(U, m); this._shadowPass(m, close ? CLOSE_SHADOW : DESK_SHADOW, close ? o : null);
      U.uAo.value = m.ao.depthTexture; U.uT0.value = m.light.textures[0]; U.uT1.value = m.light.textures[1];
      U.uTs.value.set(1 / m.light.width, 1 / m.light.height);
      const v = m.view[close ? 'close' : 'desk']; this._sort(m, { ...o, height: H }, v, mpp);
      v.halo.mesh.visible = U.uReact.value > 0 && v.halo.mesh.geometry.instanceCount > 0;
      const show = U.uWild.value.x > 0; for (const [b, n] of [[v.mote, GRAINS], [v.glint[0], GLINTS], [v.glint[1], GLINTS]]) { if (show && !b.ids.array[1]) b.set(Array.from({ length: n }, (_, i) => i)); b.mesh.visible = show; }
      U.uHalo.value.set(o.proj[0], o.proj[5], v.haloGain * Math.max(0, 1 - 1.25 * U.uWild.value.x), close ? 0 : 1);
      const spill = show && !close; this._out(m, W, H, close ? 0 : 4, !!wet, !close);
      const eye = wet && (o.wet?.eye || this._eye(o, light, mpp, away - m.reach));
      if (!close) { this.r.setRenderTarget(m.out); this.r.clear(true, true, false); this.r.render(v.scene, this.cam);
        wet?.draw({ width: W, height: H, textures: [m.out.textures[0]], depthTexture: m.out.depthTexture }, eye); if (spill) this._spill(m, W, H); }
      else this._close(m, v.scene, W, H, o, blur, wet, eye);
      // eye: for Beads.glints, which go on the screen last
      m.glow = spill ? .85 * U.uWild.value.x : 0; return { texture: m.out.texture, target: m.out, width: W, height: H, eye };
    });
  }

  /**
   * The plant's own picture. When there is water on it the desk picture keeps its depth, because drops have to know what is in front of them.
   * light: with a second picture beside it that holds only the light the plant makes. The desk always has it, though only a wild garden looks at it: the card builds
   * every program anew for another number of pictures, and that takes a second or two in which everything stands still.
   */
  _out(m, W, H, samples, depth, light = false) {
    depth = depth && samples > 0;
    if (m.out && m.out.width === W && m.out.height === H && m.out.samples === samples && !!m.out.depthTexture === depth && (m.out.textures.length > 1) === light) return;
    for (const t of m.spill || []) t.dispose(); m.spill = null;
    m.out?.depthTexture?.dispose(); m.out?.dispose();
    m.out = new THREE.WebGLRenderTarget(W, H, { count: light ? 2 : 1, samples, depthBuffer: samples > 0, minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter, generateMipmaps: false, resolveDepthBuffer: depth, stencilBuffer: false });
    if (depth) m.out.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
  }

  /** The light the plant makes itself runs over its edges: made smaller and smaller, then put together again from the smallest up. m.aura is laid over the picture on the screen. */
  _spill(m, W, H) {
    const f = this.f; if (!m.spill) { m.spill = []; for (let i = 1; i < 7; i++) { const w = W >> i, h = H >> i; if (w < 6 || h < 6) break; for (const _ of [0, 1]) m.spill.push(new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false })); } }
    const T = m.spill, n = T.length / 2, pix = t => new THREE.Vector4(1 / t.width, 1 / t.height, 1 / W, 1 / H); if (!n) return;
    this._pass(f.bFirst, T[0], { uA: m.out.textures[1], uPix: pix(m.out) }); for (let i = 1; i < n; i++) this._pass(f.bDown, T[i * 2], { uA: T[i * 2 - 2].texture, uPix: pix(T[i * 2 - 2]) });
    let up = T[n * 2 - 2]; for (let i = n - 2; i >= 0; i--) { this._pass(f.bUp, T[i * 2 + 1], { uA: up.texture, uB: T[i * 2].texture, uPix: pix(up), uK: 1 }); up = T[i * 2 + 1]; }
    m.aura = up.texture;
  }
  /** The finished picture as one target, for photographs. Give back what it returns if it is not m.out. */
  flat(m) {
    if (!m.glow) return m.out; const { width: W, height: H } = m.out, t = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false }), a = m.spill[1] || m.spill[0];
    this._guard(() => this._pass(this.f.bMix, t, { uA: m.aura, uB: m.out.textures[0], uPix: new THREE.Vector4(1 / a.width, 1 / a.height, 0, 0), uK: m.glow })); return t;
  }

  /** The camera as bead.js wants it. near: nothing of the plant is closer than this. */
  _eye(o, light, pixel, near) {
    const v = o.view, row = i => new THREE.Vector3(v[i], v[i + 4], v[i + 8]);
    return { vp: this.U.uVP.value.clone(), eye: new THREE.Vector3(...o.eye), right: row(0), up: row(1),
          fwd: row(2).negate(), pixel, light: { ...LIGHTS.day, ...light }, near: Math.max(.05, near) };
  }

  /** Give back the large working pictures of the close look. They are made again when it opens. */
  letGo() { this.skins.letGo(); if (this.big) { for (const t of Object.values(this.big)) t.dispose?.(); this.big = null; } }

  _scratch(W, H) {
    const k = W + 'x' + H; if (this.big?.k === k) return this.big;
    if (this.big) for (const t of Object.values(this.big)) t.dispose?.();
    const half = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter, generateMipmaps: false }, w = W >> 1, h = H >> 1;
    const hdr = new THREE.WebGLRenderTarget(W, H, { ...half, count: 2, samples: 4, depthBuffer: true,
          resolveDepthBuffer: false }); hdr.textures[1].format = THREE.RedFormat;
    const small = new THREE.WebGLRenderTarget(w, h, { ...half, count: 2 });
    Object.assign(small.textures[0], { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    small.textures[1].format = THREE.RedFormat;
    return this.big = { k, hdr, small, a: new THREE.WebGLRenderTarget(w, h, { ...half, count: 2 }),
          b: new THREE.WebGLRenderTarget(w, h, { ...half, count: 2 }) };
  }

  _close(m, scene, W, H, o, blur, wet, eye) {
    const s = this._scratch(W, H), [c, d] = s.hdr.textures, half = new THREE.Vector2(1 / (W >> 1), 1 / (H >> 1)),
        full = new THREE.Vector2(1 / W, 1 / H), light = { ...LIGHTS.day, ...(o.light || {}) };
    this.r.setRenderTarget(s.hdr); this.r.clear(true, true, false); this.r.render(scene, this.cam); wet?.draw(s.hdr, eye);
    this._pass(this.f.half, s.small, { uC: c, uD: d, uPix: full });
    if (blur > 0) {
      this._pass(this.f.gather, s.a, { uC: s.small.textures[0], uD: s.small.textures[1], uPix: half });
      this._pass(this.f.soften, s.b, { uC: s.a.textures[0], uN: s.a.textures[1], uD: s.small.textures[1], uPix: half });
    }
    const k = (light.skyHor[0] + light.skyHor[1] + light.skyHor[2]) / 1.03, warm = light.skyHor[0] / light.skyHor[2],
        back = o.backdropColour;
    const wall = [[.300 * k * warm, .335 * k, .335 * k / warm], [.070 * k * warm, .088 * k, .100 * k / warm]];
    this._pass(this.f.finish, m.out, { uC: c, uD: d, uFar: s.b.textures[0], uNear: s.b.textures[1],
          uBloomT: s.small.textures[0], uPix: full,
      uMix: new THREE.Vector4(blur > 0 ? 1 : 0, .035, o.backdrop, H), uBackA: new THREE.Vector3(...(back?.[0] || wall[0])),
          uBackB: new THREE.Vector3(...(back?.[1] || wall[1])) });
  }

  /**
   * How far away is what stands at this place of the last close picture (x, y in its pixels, from the top left)? For the focus. null: nothing there.
   * Takes the middle of a few pixels round it. It waits for the card, so ask once per click, not every frame.
   */
  depthAt(x, y, reach = 6) {
    const s = this.big; if (!s) return null;
    const gl = this.gl, t = this.r.properties.get(s.hdr.textures[1]).__webglTexture; if (!t) return null;
    const n = reach * 2 + 1, a = new Float32Array(n * n * 4), before = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING),
        fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D, t, 0);
    gl.readPixels(clamp(Math.round(x) - reach, 0, s.hdr.width - n), clamp(s.hdr.height - 1 - Math.round(y) - reach, 0,
        s.hdr.height - n), n, n, gl.RGBA, gl.FLOAT, a);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, before); gl.deleteFramebuffer(fb);
    const d = []; for (let i = 0; i < a.length; i += 4) if (a[i] > .02) d.push(1 / a[i]);
    return d.length > n ? d.sort((p, q) => p - q)[d.length >> 1] : null;
  }

  /** Leave the renderer as we found it. */
  _guard(f) {
    const r = this.r, t = r.getRenderTarget(), auto = r.autoClear, sort = r.sortObjects,
        c = (this._c ||= new THREE.Color()), a = r.getClearAlpha(); r.getClearColor(c);
    r.autoClear = false; r.sortObjects = false; r.setClearColor(0, 0);
    try { return f(); } finally { r.setRenderTarget(t); r.autoClear = auto; r.sortObjects = sort; r.setClearColor(c, a); }
  }

  dispose() { this.skins.dispose(); this.net.dispose(); this.bare.dispose(); for (const s of Object.values(this.sh || {})) for (const t of [s.map, s.small,
        s.soft]) t.dispose(); if (this.big) for (const t of Object.values(this.big)) t.dispose?.(); }
}

/** The sky directions are the same for every plant, only their matrices are its own. */
function skyDirsKeep(U, m) { skyDirs(U, m.rim); U.uAoM.value = m.aoM; U.uAoE.value = m.aoE; }
