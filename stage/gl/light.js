// The light everyone stands in. Leaf, petal, stem, pot and water include this, so they all sit in the same room.
//
// THE ROOM: one large soft window (the key), a sky that is kinder on the window side, a warm floor, and a faint
// light from behind on the far side, which is what makes petals glow and gives dark leaves an edge.
//
// HOW TO USE IT
//   vertex shader   = HEAD + LIGHT_VS + MOTION + yours      -> call skyAt(P, N, thick) with the REST position (before motion)
//   fragment shader = HEAD + LIGHT_FS + yours               -> fill a Surf, c = shade(P, N, V, s), then emit(c, distance to the eye)
//   uniforms        = one object shared by every program of the stage: lightUniforms(THREE) + motionUniforms(THREE) + your own
//   material        = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms, defines })
//   gl_Position     = uVP * vec4(P, 1.)       P in plant space, after motion. Eye is uEye, V = normalize(uEye - P).
//   shadow pass     = SHADOW_FS, with `out vec3 vPass` from the vertex shader (colour let through, vec3(0.) for solid things), uVP again
//   sky pass        = the very same programs as the shadow pass, with the plant held still (only their depth is used)
//   Draw makes two copies of every material: one with #define DESK (writes finished sRGB straight into an 8 bit target)
//   and one without (writes light and depth for the blur pass). emit() hides the difference. Never write to outputs yourself.
//
// USEFUL IN A FRAGMENT SHADER
//   float metresPerPixel(vec3 P)   size of a pixel at P, growing where the picture is blurred. Fade fine detail by it.
//   float sWrap, sLift, sBleed     set before shade(): how far key light wraps round the form (default .12), how far above the
//                                  surface the shadow is looked up, in metres (.003), how much the turning edge warms, for flesh (0).
//   vec3 sOwn                      what a thing leaves of the key light that has to pass through itself first (1)
//   vec3 keyShadow(vec3 P, vec3 N, float lift, out float vis)      colour of the key light that arrives, 1 = all of it
//   vec3 roomIn(vec3 dir), windowIn(vec3 dir, float rough)         what a mirror would see
//   void emitA(vec3 c, float a, float depth)                       see-through things. c is NOT premultiplied. Blending ONE, ONE_MINUS_SRC_ALPHA
//   void emitGlow(vec3 c)                                          light with no body (alpha 0). Same blending.
import { TONE } from './post.js';

export const HEAD = /* glsl */`
precision highp float; precision highp int;
precision highp sampler2D; precision highp sampler2DShadow;
`;

// Names shared by both sides
const ROOM = /* glsl */`
uniform vec3 uEye;
uniform vec3 uKeyD, uKeyU, uKeyR, uKeyC;      // the window: where, its up and right, its strength
uniform vec3 uRimD, uRimC;                    // the light from behind
uniform vec3 uSkyT, uSkyH, uGnd;              // above, horizon, floor
uniform vec4 uWin;                            // half width, half height, bar width, brightness
// focus distance, blur strength in px, largest blur in px, metres per pixel at distance 1
uniform vec4 uFoc;
`;

// ---------------------------------------------------------------- vertex side
/** Looking round from a point: how much of the room does it see? */
export const ROOM_SEEN = /* glsl */`
uniform highp sampler2DShadow uAo;            // 16 small depth maps round the plant, drawn once when it has grown
uniform mat4 uAoM[16]; uniform vec3 uAoD[16]; uniform vec4 uAoW[16];
uniform float uAoE;                           // size of one of their texels, in metres
float aoSeen(int i, vec3 p) {
  vec3 s = (uAoM[i] * vec4(p, 1.)).xyz * .5 + .5;
  vec2 tile = vec2(float(i & 3), float(i >> 2));
  vec2 uv = clamp(s.xy, .006, .994);
  const float r = .0055;
  float v = texture(uAo, vec3((uv + vec2(r, r * .4) + tile) * .25, s.z));
  v += texture(uAo, vec3((uv + vec2(-r * .4, r) + tile) * .25, s.z));
  v += texture(uAo, vec3((uv + vec2(-r, -r * .4) + tile) * .25, s.z));
  v += texture(uAo, vec3((uv + vec2(r * .4, -r) + tile) * .25, s.z));
  return v * .25;
}
// How much of the room a point sees. F: from its own side, split into above, left, right, floor.
// B: from the other side of the tissue: above, all round, then how open its own side is (0..1), then the light from behind.
void skySeen(vec3 P, vec3 N, float thick, out vec4 F, out vec4 B) {
  F = vec4(0.); B = vec4(0.); float all = 0., open = 0.;
  float eps = uAoE * 1.2 + .0006;
  for (int i = 0; i < 15; i++) {
    vec3 d = uAoD[i]; float c = dot(N, d);
    vec3 q = P + (c > 0. ? N * eps : -N * (thick + eps)) + d * eps;
    float v = aoSeen(i, q); vec4 w = uAoW[i] * abs(c);
    if (c > 0.) { F += w * v; open += c * v; all += c; }
    else { w *= v + .12 * (1. - v); B.x += w.x; B.y += w.y + w.z + w.w; }
  }
  B.z = open / max(all, 1e-3);
  float c = dot(N, uAoD[15]);
  B.w = aoSeen(15, P + (c > 0. ? N * eps : -N * (thick + eps)) + uAoD[15] * eps);
}
`;
export const LIGHT_VS = /* glsl */`
${ROOM}
uniform mat4 uVP;
${ROOM_SEEN}
out vec4 vSkyF, vSkyB; out vec3 vSkyN;
/** Stems, pot, soil: look round once per vertex. P and N at rest, thick = metres to the other side */
void skyAt(vec3 P, vec3 N, float thick) { skySeen(P, N, thick, vSkyF, vSkyB); vSkyN = N; }
/** Organs and what sits on them: read it from the organ's own tile. uv as in organAt, N the normal it has now */
uniform highp sampler2D uT0, uT1; uniform vec2 uTs;
void skyTile(int id, vec2 uv, vec3 N) {
  vec2 c = (vec2(float(id % 120) * 17., float(id / 120) * 12.) + .5 + uv * vec2(16., 11.)) * uTs;
  vSkyF = textureLod(uT0, c, 0.); vSkyB = textureLod(uT1, c, 0.); vSkyN = N;
}
`;

// ---------------------------------------------------------------- fragment side
export const LIGHT_FS = /* glsl */`
${ROOM}
${TONE}
uniform highp sampler2DShadow uSh, uShB;      // key shadow: full size, and the same at half, quarter, eighth ... stacked
// small and smooth: what the light passed through (and cover), depth times cover and cover
uniform highp sampler2D uShT, uShZ;
uniform mat4 uSM; uniform vec4 uShP;          // width in metres, depth in metres, softness (metres per metre), texels
in vec4 vSkyF, vSkyB; in vec3 vSkyN;

#ifdef DESK
layout(location = 0) out vec4 oC; layout(location = 1) out vec4 oG;      // the second is only its own light, for the bloom of a wild garden. Nobody listens to it otherwise
#else
layout(location = 0) out vec4 oC; layout(location = 1) out vec4 oD;
#endif

vec3 sEmit = vec3(0.);      // light of its own that is already part of the colour
float sWrap = .12, sLift = .003, sBleed = 0.; vec3 sOwn = vec3(1.);

float blurPx(float z) { return min(abs(1. - uFoc.x / z) * uFoc.y, uFoc.z); }
float metresPerPixel(vec3 P) { float z = length(uEye - P); return z * uFoc.w * (1. + .5 * max(blurPx(z) - .5, 0.)); }

// ---- what is written
#ifdef DESK
vec3 ownLight(vec3 c) { return 1. - exp(-c * .8); }
void emit(vec3 c, float depth) { oC = vec4(finish(c), 1.); oG = vec4(ownLight(sEmit), 1.); }
void emitA(vec3 c, float a, float depth) { a = clamp(a, 0., 1.); oC = vec4(finish(c) * a, a); oG = vec4(0., 0., 0., a); }
void emitGlow(vec3 c) { oC = vec4(finish(c), 0.); oG = vec4(ownLight(c), 0.); }
#else
vec3 squeeze(vec3 c) { c = max(c * uExp, vec3(0.)); return c / (1. + max(c.r, max(c.g, c.b))); }   // so bright edges resolve cleanly
void emit(vec3 c, float depth) { oC = vec4(squeeze(c), 1.); oD = vec4(1. / depth, 0., 0., 1.); }
void emitA(vec3 c, float a, float depth) { a = clamp(a, 0., 1.); oC = vec4(squeeze(c) * a, a); oD = vec4(a / depth, 0., 0., a); }
void emitGlow(vec3 c) { oC = vec4(squeeze(c), 0.); oD = vec4(0.); }
#endif

// ---- the room as a mirror sees it
vec3 roomIn(vec3 d) {
  vec3 c = mix(uSkyH, uSkyT, smoothstep(0., .9, d.y));
  c = mix(c, uGnd, smoothstep(.15, -.35, d.y));
  return c * (1. + .5 * dot(d, normalize(vec3(uKeyD.x, .15, uKeyD.z))));
}
float slab(float x, float a, float s) { return smoothstep(-s, s, a - x) * smoothstep(-s, s, a + x); }
vec3 windowIn(vec3 r, float rough) {
  float z = dot(r, uKeyD); if (z < .05) return vec3(0.);
  vec2 p = vec2(dot(r, uKeyR), dot(r, uKeyU)) / z, a = uWin.xy;
  float s = .03 + rough * rough * 1.7;
  float m = slab(p.x, a.x, s) * slab(p.y, a.y, s) * min(1., a.x / s * 1.05) * min(1., a.y / s * 1.05);
  float crisp = 1. - smoothstep(0., .2, s);
  float bars = 1. - (1. - smoothstep(uWin.z - s * .7, uWin.z + s * .7, abs(p.x))) * crisp;
  bars *= 1. - (1. - smoothstep(uWin.z - s * .7, uWin.z + s * .7, abs(p.y - a.y * .12))) * crisp;
  return uKeyC * uWin.w * m * bars * smoothstep(.05, .3, z);
}

// ---- shadow of the window. No noise anywhere: wide shadows are read from smaller maps, so few steady samples are smooth
vec2 spin(vec2 p) { return vec2(p.x * -.7373688 - p.y * .6754903, p.x * .6754903 - p.y * .7373688); }
float shTap(vec2 uv, float z, float level) {
  if (level < .5) return textureLod(uSh, vec3(uv, z), 0.);
  float k = exp2(-level);                                             // level 1 is half size and lies at the bottom of the stack
  return textureLod(uShB, vec3(uv.x * 2. * k, uv.y * k + 1. - 2. * k, z), 0.);
}
vec3 keyShadow(vec3 P, vec3 N, float lift, out float vis) {
  float graze = 1. - abs(dot(N, uKeyD));
  vec3 w = P + N * lift * (1. + graze) + uKeyD * uShP.x / uShP.w * 1.5;
  vec3 q = (uSM * vec4(w, 1.)).xyz * .5 + .5; vis = 1.;
  if (any(lessThan(q, vec3(.004))) || any(greaterThan(q, vec3(.996)))) return vec3(1.);
  // how far away is what stands in the way
#ifdef PLAIN_WALL                                                       // a smooth pale wall hides nothing: more samples, and a softer edge
  const int NB = 24; const int NP = 32; const float WIDE = 2.2;
#elif defined(DESK)
  const int NB = 7; const int NP = 10; const float WIDE = 1.;
#else
  const int NB = 13; const int NP = 18; const float WIDE = 1.;
#endif
  float R = clamp(uShP.z * .26 / uShP.x, 6. / uShP.w, .07) * min(WIDE, 1.5), bias = .008 / uShP.y, sum = .004, far = sum * .04 / uShP.y, some = 0.;
  vec2 d = vec2(.6, .8); vec4 tint = vec4(0.);
  for (int i = 0; i < NB; i++) {
    d = spin(d); vec2 uv = q.xy + d * R * sqrt((float(i) + .3) / float(NB));
    vec2 zc = textureLod(uShZ, uv, 0.).rg; if (zc.y < .002) continue;      // depth times cover, cover
    float dz = q.z - zc.x / zc.y, k = smoothstep(0., bias, dz) * zc.y;
    far += dz * k; sum += k; some += k; tint += textureLod(uShT, uv, 0.) * k;
  }
  if (some <= 0.) return vec3(1.);
  far = far / sum * uShP.y;
  // radius of the soft edge, in texels, and the map whose texels are about as large as the gaps between samples
#ifdef DESK
  const float LEAST = 1.6;
#else
  const float LEAST = 2.6;                                             // near by, a texel is wide enough to be seen as a step
#endif
  float r = clamp(far * uShP.z / uShP.x * uShP.w * WIDE, LEAST, 46.);
  float reach = 1.15 * sqrt(float(NP) / 3.1416), level = clamp(log2(r / reach), 0., 3.99), lo = floor(level), f = level - lo;
  float z = q.z - (r / uShP.w * uShP.x * .5 + .0004) / uShP.y, sumA = 0.; r /= uShP.w;
  // neighbouring samples take turns between two maps, so there is no step where the choice changes
  for (int i = 0; i < NP; i++) {
    d = spin(d); vec2 uv = q.xy + d * r * sqrt((float(i) + .5) / float(NP));
    sumA += shTap(uv, z, lo) * (1. - f); if (f > .02) sumA += shTap(uv, z, lo + 1.) * f; else sumA += shTap(uv, z, lo) * f;
  }
  vis = sumA / float(NP);
  vec3 dye = tint.rgb / max(tint.a, .001) * .75;
#ifdef PLAIN_WALL                                                       // on a white wall the colour of far petals would look like a stain
  dye = mix(dye, vec3(dot(dye, vec3(.3, .6, .1))), smoothstep(.02, .20, far));
#endif
  return vec3(vis) + (1. - vis) * dye;
}

// ---- light on a surface
struct Surf { vec3 R; vec3 T; float rough, spec, sheen; vec3 sheenC; float ao, irid; };
vec3 skyFrom(vec4 f) {                                                // light of the four parts of the room
  float s = uKeyD.x * .5;
  return uSkyT * f.x + uSkyH * (f.y * (1. - s) + f.z * (1. + s)) + uGnd * f.w;
}
vec3 skyOpen(vec3 N) {                                                // the same with nothing in the way
  float u = clamp(N.y * .5 + .5, 0., 1.);
  return mix(uGnd * .75 + uSkyH * .3, uSkyT * .62 + uSkyH * .38, u * u * (3. - 2. * u));
}
vec3 shade(vec3 P, vec3 N, vec3 V, Surf s) {
  float nv = clamp(dot(N, V), 0., 1.), nl = dot(N, uKeyD), vis;
  vec3 g = normalize(vSkyN);
  vec3 sh = keyShadow(P, g, sLift, vis);                               // the smooth normal: relief must not fray the shadow
  vec3 key = uKeyC * sh * sOwn;
  // relief leans the soft light too: compare the bumped normal with the smooth one the sky was gathered for
  vec4 lean = clamp((vec4(N.y, -N.x, N.x, -N.y) + 1.15) / (vec4(g.y, -g.x, g.x, -g.y) + 1.15), .55, 1.6);
  float open = clamp(vSkyB.z, 0., 1.) * s.ao;
  vec3 seen = skyFrom(vSkyF * lean) * s.ao, hid = skyOpen(N) * (1. - open);
  vec3 back = uSkyT * vSkyB.x + uSkyH * vSkyB.y;
  vec3 rim = uRimC * vSkyB.w; float rl = dot(N, uRimD);
  // light falling on it, and light coming through it
  float d = max((nl + sWrap) / (1. + sWrap), 0.); d = mix(d, d * d * (3. - 2. * d), .25);
  vec3 dd = mix(vec3(d), pow(vec3(d + 1e-4), vec3(.72, .95, 1.1)), sBleed);
  vec3 c = s.R * (key * dd + seen + hid * s.R * .55 + rim * max(rl, 0.) * .30);
  float toward = .6 + 1.0 * pow(clamp(dot(-V, uKeyD), 0., 1.), 3.);
  c += s.T * (key * max(-nl, 0.) * toward + back + hid * s.R * .2 + rim * max(-rl, 0.) * .8);
  // reflections
  vec3 r = reflect(-V, N);
  float F = .04 + (.96 - .6 * s.rough) * pow(1. - max(nv, .06), 5.) * (1. - .8 * s.rough);
  vec3 m = windowIn(r, s.rough) * vis * smoothstep(-.1, .2, nl) + roomIn(r) * open * open * (1. - .5 * s.rough);
  m += uRimC * vSkyB.w * smoothstep(.75 - .5 * s.rough, 1., dot(r, uRimD)) * (1. - .6 * s.rough);
  if (s.irid > .003) {
    vec3 film = .5 + .5 * cos(6.2832 * (nv * 1.5 + vec3(0., .33, .67)));
    m *= mix(vec3(1.), film * 1.8, min(s.irid * 1.4, 1.)); F *= 1. + 1.5 * s.irid;
  }
  c = c * (1. - F * s.spec) + m * F * s.spec;
  // fine hairs and velvet catch light at the edge
  c += s.sheenC * s.sheen * pow(1. - nv, 3.) * (key * (.15 + .4 * max(nl + .3, 0.)) + seen * .9 + back * .5 + rim * .5);
  return c;
}
`;

// ---- small passes
export const SHADOW_FS = HEAD + /* glsl */`
in vec3 vPass; layout(location = 0) out vec4 oT; layout(location = 1) out vec4 oZ;
void main() { oT = vec4(vPass, 1.); oZ = vec4(gl_FragCoord.z, 0., 0., 1.); }`;

// ---------------------------------------------------------------- JS side
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const unit = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };

export const LIGHTS = {
  day: { keyDir: [-.72, .84, .50], keyCol: [2.30, 2.12, 1.84], skyTop: [.30, .355, .455], skyHor: [.335, .345, .35],
        ground: [.19, .155, .125], rimCol: [.80, .76, .66], exposure: .93 },
  dusk: { keyDir: [.82, .42, .34], keyCol: [2.75, 1.62, .92], skyTop: [.27, .285, .45], skyHor: [.50, .36, .33],
        ground: [.20, .145, .15], rimCol: [.66, .50, .62], exposure: .90 },
  night: { keyDir: [-.55, .92, .36], keyCol: [.95, 1.18, 1.62], skyTop: [.115, .150, .255], skyHor: [.135, .155, .235],
        ground: [.125, .09, .07], rimCol: [.58, .43, .29], exposure: 1.02 },
};

/** Light for the sky() object of life/sky.js. Night keeps a cool moon at the window and a little lamp warmth behind. */
export function lightFor(s) {
  if (!s) return LIGHTS.day;
  const L = LIGHTS, day = clamp(s.day), gold = clamp(s.golden) * (.35 + .65 * day), moon = clamp((s.moon ?? .5) * (s.moonUp ?? .5));
  const out = {}; for (const k of ['keyCol', 'skyTop', 'skyHor', 'ground', 'rimCol']) out[k] = mix(mix(L.night[k], L.day[k],
      day), L.dusk[k], gold);
  const nightKey = .72 + .42 * moon; out.keyCol = out.keyCol.map(v => v * (day + (1 - day) * nightKey));
  out.exposure = L.night.exposure + (L.day.exposure - L.night.exposure) * day;
  // the window light walks from left to right with the sun and sinks when the sun is low
  const side = clamp(s.side ?? -.7, -1, 1), high = .46 + .5 * clamp(s.noon ?? .7) + .28 * (1 - day);
  out.keyDir = unit([.86 * side, high, .5 + .2 * (1 - Math.abs(side))]);
  return out;
}

/** The uniforms every program of the stage shares. draw.js keeps them up to date. */
export function lightUniforms(THREE) {
  const u = v => ({ value: v }), v3 = () => new THREE.Vector3(), many = f => Array.from({ length: 16 }, f);
  return {
    uVP: u(new THREE.Matrix4()), uEye: u(v3()), uExp: u(1), uFoc: u(new THREE.Vector4(1, 0, 0, .001)),
    uKeyD: u(v3()), uKeyU: u(v3()), uKeyR: u(v3()), uKeyC: u(v3()), uRimD: u(v3()), uRimC: u(v3()),
    uSkyT: u(v3()), uSkyH: u(v3()), uGnd: u(v3()), uWin: u(new THREE.Vector4(.34, .46, .022, 1)),
    uAo: u(null), uAoM: u(many(() => new THREE.Matrix4())), uAoD: u(many(v3)), uAoW: u(many(() => new THREE.Vector4())),
        uAoE: u(.003),
    uSh: u(null), uShB: u(null), uShT: u(null), uShZ: u(null), uT0: u(null), uT1: u(null), uTs: u(new THREE.Vector2(1, 1)),
        uSM: u(new THREE.Matrix4()), uShP: u(new THREE.Vector4(1, 1, .2, 1024)),
  };
}

/** Put a light object into the uniforms. */
export function setLight(U, light) {
  const l = { ...LIGHTS.day, ...light }, D = U.uKeyD.value.set(...unit(l.keyDir));
  const R = U.uKeyR.value.set(D.z, 0, -D.x).normalize(); U.uKeyU.value.crossVectors(D, R);
  U.uKeyC.value.set(...l.keyCol); U.uSkyT.value.set(...l.skyTop); U.uSkyH.value.set(...l.skyHor); U.uGnd.value.set(...l.ground);
  U.uRimD.value.set(...rimDir(l)); U.uRimC.value.set(...(l.rimCol || l.keyCol.map(v => v * .45)));
  U.uExp.value = l.exposure; const w = U.uWin.value; w.w = Math.PI / (4 * w.x * w.y) * .8;
}
/** The light from behind stands across from the window. */
export function rimDir(l) { const x = clamp(-l.keyDir[0] * 3, -1, 1); return unit([.62 * x, .50, -.70]); }

/** The 15 directions the sky is gathered from, and how each belongs to above, left, right, floor. The 16th is the light from behind. */
export function skyDirs(U, rim) {
  const s = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
  for (let i = 0; i < 15; i++) {
    const y = 1 - (i + .5) / 15 * 1.62, a = i * 2.3999632 + .4, q = Math.sqrt(1 - y * y), d = [Math.cos(a) * q, y, Math.sin(a) * q];
    U.uAoD.value[i].set(...d);
    const top = s(0, .9, y), low = s(.15, -.35, y), side = (1 - top) * (1 - low), right = .5 + .5 * d[0], k = 1.62 * 2 / 15 * .92;
    U.uAoW.value[i].set(top * k, side * (1 - right) * k, side * right * k, low * k);
  }
  U.uAoD.value[15].set(...rim); U.uAoW.value[15].set(0, 0, 0, 0);
}
