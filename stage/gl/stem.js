// How stems look: green stems with joints, ribs, hairs and running colour, and bark that comes with age.
//
//   STEM.vs, STEM.fs        whole shaders (HEAD and light already in them)
// STEM.shadowVS for the shadow pass (with SHADOW_FS) and the sky pass; moves like the stem
// stemUniforms(THREE, renderer) uniforms to merge into the shared object; draws the bark once, about a millisecond
//   setStem(U, shape, genome)       per plant: call before drawing it
//   stemGeometry(THREE, stem)       BufferGeometry from the arrays of stems.js
import { HEAD, LIGHT_VS, LIGHT_FS } from './light.js';
import { MOTION } from './motion.js';
import { SAP, HUE } from './sap.js';

// ---------------------------------------------------------------- patterns, drawn once into textures
// They repeat without a seam.
export const TILE = /* glsl */`
uint mixBits(uint x) {
  x ^= x >> 16;
  x *= 0x7feb352du;
  x ^= x >> 15;
  x *= 0x846ca68bu;
  x ^= x >> 16;
  return x;
}
int wrap(int a, int n) { return a - n * int(floor(float(a) / float(n))); }
vec2 rnd2(ivec2 p, ivec2 per, int s) {
  uint a = mixBits(uint(wrap(p.x, per.x)) * 0x9E3779B1u ^ mixBits(uint(wrap(p.y, per.y)) * 0x85EBCA77u
      + uint(s) * 0xC2B2AE3Du));
  return vec2(a & 0xffffu, a >> 16) / 65535.;
}
// soft noise that repeats every per cells. p runs 0..per
float tnoise(vec2 p, ivec2 per, int s) {
  ivec2 i = ivec2(floor(p)); vec2 f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.);
  #define G(o) dot((rnd2(i + o, per, s) - .5) * 2., f - vec2(o))
  return .5 + .75 * mix(mix(G(ivec2(0, 0)), G(ivec2(1, 0)), u.x), mix(G(ivec2(0, 1)), G(ivec2(1, 1)), u.x), u.y);
}
float tfbm(vec2 uv, ivec2 per, int s, int oct) {
  float v = 0., a = .5, w = 0.;
  for (int k = 0; k < oct; k++) {
    v += a * tnoise(uv * vec2(per), per, s + k * 7);
    w += a;
    a *= .52;
    per *= 2;
  }
  return v / w;
}
// cells: distance to the border, distance to the middle, a random number. scale makes long cells measure true
vec3 tcells(vec2 p, ivec2 per, vec2 scale, float jit, int s) {
  ivec2 i = ivec2(floor(p)); vec2 f = fract(p), near = vec2(0), r2 = vec2(0); float a = 1e9; ivec2 best = i;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 g = i + ivec2(x, y);
    vec2 r = (vec2(x, y) + .5 + (rnd2(g, per, s) - .5) * jit - f) * scale;
    float d = dot(r, r);
    if (d < a) { a = d; near = r; best = g; }
  }
  float e = 1e9;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    ivec2 g = best + ivec2(x, y); if (x == 0 && y == 0) continue;
    vec2 r = (vec2(g - i) + .5 + (rnd2(g, per, s) - .5) * jit - f) * scale, q = r - near;
    e = min(e, dot(.5 * (r + near), q / max(length(q), 1e-5)));
  }
  return vec3(e, sqrt(a), rnd2(best, per, s + 50).x);
}
`;
/** Draws a repeating picture once and keeps it with all its smaller sizes, so it fades to its average with distance. */
// fine: 16 bit, for heights that are looked at closely
export function bakeTile(THREE, renderer, body, size = 1024, fine = false) {
  const rt = new THREE.WebGLRenderTarget(size, size,
      { depthBuffer: false, type: fine ? THREE.HalfFloatType : THREE.UnsignedByteType, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping, anisotropy: 8 });
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    vertexShader: `in vec3 position; out vec2 uv;
      void main() { uv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: `precision highp float; precision highp int; in vec2 uv; out vec4 o;\n${TILE}\n${body}`,
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mesh = new THREE.Mesh(g, m), scene = new THREE.Scene(), old = renderer.getRenderTarget();
  mesh.frustumCulled = false;
  scene.add(mesh);
  renderer.setRenderTarget(rt);
  renderer.render(scene, new THREE.Camera());
  renderer.setRenderTarget(old);
  g.dispose();
  m.dispose();
  return rt.texture;
}

// r: height of old plated bark, g: height of young smooth bark with its lenticels, b: tone of each plate, a: crusts
// of lichen
const BARK = /* glsl */`
void main() {
  vec2 w = vec2(tfbm(uv, ivec2(5, 3), 1, 4), tfbm(uv, ivec2(5, 3), 2, 4)) - .5;
  vec2 w2 = vec2(tfbm(uv, ivec2(18, 11), 3, 3), tfbm(uv, ivec2(18, 11), 4, 3)) - .5;
  vec2 q = uv + w * vec2(.10, .08) + w2 * vec2(.018, .030);
  // Growth tears old bark into long furrows that wander, split and join: the lines where a stretched noise changes
  // sign.
  float crumb = tfbm(uv + w2 * .03, ivec2(56, 44), 17, 4), grain = tfbm(q, ivec2(120, 10), 14, 4);
  float rough_ = (crumb - .5) * .5 + (grain - .5) * .35;
  float f1 = abs(tfbm(q, ivec2(8, 2), 5, 2) - .5) / .085, f2 = abs(tfbm(q + .31, ivec2(13, 3), 6, 2) - .5) / .080;
  float f3 = abs(tfbm(q + .17, ivec2(31, 6), 7, 2) - .5) / .075;
  float deep = smoothstep(0., 1.15, f1 + rough_), side = smoothstep(0., 1., f2 + rough_);
  float thin = smoothstep(0., .9, f3 + rough_);
  // short cracks across, only here and there, where the ridges have dried
  vec3 b = tcells((uv + w * vec2(.10, .05) + w2 * .06) * vec2(20., 13.), ivec2(20, 13), vec2(1., 1.5), 1., 9);
  float dry = smoothstep(.44, .62, tfbm(uv, ivec2(6, 4), 20, 3));
  float across = 1. - (1. - smoothstep(0., .20, b.x + rough_ * .22)) * dry;
  float tone = tfbm(q, ivec2(9, 5), 41, 3);
  float body = .52 + .30 * (tone - .5) + .16 * min(f1, 2.) * .5 + (b.z - .5) * .16 * dry;
  // the ridges flake: soft steps, a little lower each
  float lay = body * 5. + (crumb - .5) * 2.4 + (tfbm(q, ivec2(24, 12), 44, 3) - .5) * 3.;
  body += (floor(lay) + smoothstep(.1, .9, fract(lay)) - lay) * .10;
  float h = deep * mix(.62, 1., side) * mix(.86, 1., thin) * mix(.66, 1., across) * body * 1.35 + (grain - .5) * .10
      + (crumb - .5) * .08;
  // young bark: smooth skin with a few soft slits that lie across the stem, pointed at both ends
  float slit = 0., lip = 0.;
  for (int k = 0; k < 2; k++) {
    ivec2 per = k == 0 ? ivec2(7, 19) : ivec2(11, 34);
    vec2 p = (uv + w * .03) * vec2(per);
    ivec2 i = ivec2(floor(p));
    vec2 r = rnd2(i, per, 33 + k), z = rnd2(i, per, 37 + k), d = fract(p) - .5 - (r - .5) * vec2(.36, .5);
    float half_ = .16 + .16 * z.x, x = d.x / half_, y = d.y * vec2(per).x / vec2(per).y / half_;
    float t = y / (.20 * max(1. - x * x, 0.) + .012), on = step(k == 0 ? .50 : .66, z.y) * step(abs(x), 1.);
    lip = max(lip, on * exp(-t * t * .55) * (1. - x * x));
    slit = max(slit, on * exp(-t * t * 6.) * smoothstep(1., .6, abs(x)));
  }
  float skin = tfbm(uv, ivec2(12, 60), 40, 3);
  float young = .42 + .34 * lip - .16 * slit + (skin - .5) * .16 + (tfbm(uv, ivec2(60, 60), 43, 2) - .5) * .10;
  float li1 = tfbm(uv + w2 * .05, ivec2(5, 5), 60, 5), crust = tfbm(uv, ivec2(40, 40), 66, 3);
  o = vec4(clamp(h, 0., 1.), clamp(young, 0., 1.),
      clamp(tone + (crumb - .5) * .5 + (grain - .5) * .5 + (b.z - .5) * .25 * dry, 0., 1.),
      clamp(li1 + (crust - .5) * .16, 0., 1.));
}`;

// ---------------------------------------------------------------- pigment, mixed as leaves mix it (gl/tissue.js)
export const PIGMENT = /* glsl */`
vec3 pigment(vec4 c, float acid) {
  acid = clamp(acid, 0., 1.);
  vec3 red = vec3(.10, 2.20, 1.45), mid = vec3(.58, 1.95, .52), blue = vec3(1.80, 1.05, .20);
  vec3 an = acid < .5 ? mix(red, mid, smoothstep(0., .5, acid)) : mix(mid, blue, smoothstep(.5, 1., acid));
  return c.x * vec3(2.10, 1.18, 2.85) + c.y * vec3(.02, .46, 2.7) + c.z * an + c.w * vec3(.12, 2.00, .82);
}
// how a surface height (metres) that is a picture over uv turns the normal
vec3 relief(vec3 N, vec3 P, vec2 uv, vec2 slope) {
  vec3 px = dFdx(P), py = dFdy(P); vec2 ux = dFdx(uv), uy = dFdy(uv);
  vec3 r1 = cross(py, N), r2 = cross(N, px); float det = dot(px, r1); vec2 h = vec2(dot(slope, ux), dot(slope, uy));
  vec3 g = sign(det) * (h.x * r1 + h.y * r2) / max(abs(det), 1e-20);
  // no slope gets steeper than about 50 degrees, or fine relief turns into black specks
  return normalize(N - g / sqrt(1. + dot(g, g) * .55));
}
`;

/** Light in the stems (Strong and Full bloom): a ring for every beat, climbing. path: metres of stem back to the pot. Needs MOTION, SAP and HUE */
const RISING = /* glsl */`
vec4 sapAt(float path, float g) {
  if (uWild.x <= 0.) return vec4(0.); vec4 a = genOf(g, 0); float t = climb(path, a.w), b = swing(a.x * .34, t).z, h = hear(.12 + .7 * fract(path * 1.3), .04).y;
  return vec4(pure(hueOf(mix(sapTint(g), sapDeep(g), .5 + .5 * sin(path * 5. - uFace.w * .5)), uWild.w * 1.1 * sin(uFace.w * .37 + path * 5.))), uWild.x * (1. + .6 * uWild.z) * (.62 * b * b + .10 * b + .08 * h));
}
`;

const VS = /* glsl */`${HEAD}${LIGHT_VS}${MOTION}${SAP}${HUE}${RISING}
out vec4 vSap;
in vec3 position, normal; in vec4 aS, aC, aM, aB;
out vec3 vP, vN; out vec4 vS, vC, vB;
void main() {
  vec3 p = position + stemMove(position, aS.y, aM.x, aM.yz, aM.w), away = uEye - p;
  float px = length(away) * uFoc.w;
  // a hair: stands out from the skin, as wide as itself or two thirds of a pixel, and is gone when it would be only
  // a few pixels long
  if (aS.z > 7.5) {
    float show = smoothstep(.00042, .00020, px); if (show <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
    vec3 d = normalize(normal);
    p += d * aB.y * aB.x * show + normalize(cross(d, away)) * aS.x * max(.000022, px * .34);
    away = normalize(away);
  } else if (aS.z < 1.5) p += normalize(normal) * max(0., px * .42 - aS.w);      // never thinner than a picture point, or the rib of a withering fern breaks into dots
  skyAt(position, normalize(normal), .004);
  vP = p; vN = normal; vS = aS; vC = aC; vB = aB;
  // 0 at the outline of the stem, 1 where the hair points at us
  if (aS.z > 7.5) vB.z = smoothstep(.15, .75, abs(dot(normalize(normal), away)));
  vSap = aS.z > 7.5 ? vec4(0.) : sapAt(aS.y, aM.w);
  gl_Position = uVP * vec4(p, 1.);
}`;
const SHADOW_VS = /* glsl */`${HEAD}${MOTION}
uniform mat4 uVP; in vec3 position; in vec4 aS, aM; out vec3 vPass;
void main() {
  vPass = vec3(0.);
  gl_Position = uVP * vec4(position + stemMove(position, aS.y, aM.x, aM.yz, aM.w), 1.);
}
`;

const FS = /* glsl */`${HEAD}${LIGHT_FS}${PIGMENT}
uniform sampler2D uBark, uDirtT;
uniform vec4 uStem;      // acidity of its red, hairs, bark colour 0..1, how old and mossy
uniform vec4 uStemB;     // height of the soil at the wall, moisture, radius of the soil, how smooth-barked
in vec3 vP, vN; in vec4 vS, vC, vB, vSap;
#define sat(x) clamp(x, 0., 1.)

// four barks, blended: grey brown, charcoal, cherry, tan
void barkColours(float k, out vec3 deep, out vec3 mid, out vec3 high) {
  vec3 d0 = vec3(.060, .040, .028), m0 = vec3(.185, .138, .102), h0 = vec3(.36, .305, .25);
  vec3 d1 = vec3(.034, .029, .026), m1 = vec3(.105, .092, .082), h1 = vec3(.27, .25, .225);
  vec3 d2 = vec3(.062, .026, .017), m2 = vec3(.185, .088, .058), h2 = vec3(.37, .23, .165);
  vec3 d3 = vec3(.090, .062, .042), m3 = vec3(.285, .222, .165), h3 = vec3(.47, .405, .33);
  vec4 w = max(1. - abs(k * 3. - vec4(0., 1., 2., 3.)), 0.);
  deep = d0 * w.x + d1 * w.y + d2 * w.z + d3 * w.w;
  mid = m0 * w.x + m1 * w.y + m2 * w.z + m3 * w.w;
  high = h0 * w.x + h1 * w.y + h2 * w.z + h3 * w.w;
}

// What every material below needs to know about the place it colours. Filled at the start of main.
float mpp, radius, above, wood;          // metres per pixel, radius of the stem, height over the soil, how woody
vec3 V, N, deep, mid, high;              // to the eye, normal, three tones of its bark
const vec3 LEAFLIGHT = vec3(.80, .81, .70);

// A hair: clear as glass, so it shines wherever light comes from.
void hairLook(inout Surf s) {
  vec3 skin = LEAFLIGHT * exp(-pigment(vC, uStem.x) * .75);
  s.R = mix(mix(skin, vec3(.62, .64, .54), .75), skin * 1.15, max(vB.z, .45 * vB.x));
  s.T = s.R * .8; s.rough = .6; s.spec = .9 * (1. - vB.z); s.ao = 1.; sWrap = .5;
}

void earthLook(inout Surf s) {
  vec2 uv = vP.xz / .062 + .3; float d = 1.2 / 1024.;
  vec4 e = texture(uDirtT, uv);
  vec2 dh = vec2(texture(uDirtT, uv + vec2(d, 0.)).r, texture(uDirtT, uv + vec2(0., d)).r) - e.r;
  s.R = mix(vec3(.022, .015, .011), vec3(.060, .040, .027), e.g) * (.25 + 1.3 * e.r) * mix(1.25, .62, uStemB.y);
  s.ao *= .4 + .7 * e.r; s.rough = mix(.92, .6, uStemB.y); s.spec = .3;
  N = relief(N, vP, vP.xz, dh / d * .0036 / .062 * smoothstep(.0024, .0005, mpp));
}

// The scar of a fallen leaf: a pale corky shield with a darker rim, the cut veins only just to be seen.
void scarLook(inout Surf s) {
  vec2 q = vec2(vS.x, vB.y) * 2. - 1.;
  float d = max(length(q * vec2(.98, 1.)), abs(q.y)), age = smoothstep(4., 60., vB.z);
  vec3 g = LEAFLIGHT * exp(-pigment(vec4(max(vC.x, .3), max(vC.y, .1), vC.zw), uStem.x) * .9);
  float grain = texture(uBark, vec2(vS.x * .5 + vB.x, vB.y * .22)).z;
  float veins = exp(-pow((q.y + .10 - .22 * q.x * q.x) / .15, 2.)) * smoothstep(.62, .3, abs(q.x))
      * (.5 + .5 * cos(q.x * 16.));
  vec3 cork = mix(vec3(.27, .20, .135), vec3(.155, .105, .070), age) * (.72 + .56 * grain);
  cork = mix(cork, cork * .60, veins * .55 * smoothstep(.0009, .0002, mpp));
  vec3 skin = mix(g, mid, wood);
  s.R = mix(mix(g * 1.12, cork, .35 + .65 * age), skin * .62, smoothstep(.50, .78, d));
  s.R = mix(s.R, skin, smoothstep(.80, .97, d));
  s.rough = .8; s.spec = .4;
}

// The dry base of an old leaf: straw, thin as paper toward its margin, with fine ribs that meet at the tip, and brown where it still holds on.
void huskLook(inout Surf s) {
  float up = vB.y, edge = max(abs(vS.x * 2. - 1.), up), a = vS.x * 130. + vB.x * 9., near = smoothstep(.0012, .0002, mpp);
  vec4 fib = texture(uBark, vec2(vS.x * .5 + vB.x, up * .045 + vB.x * 3.));
  float rib = clamp(.5 + (fib.z - .5) + .08 * sin(a + 5. * fib.w), 0., 1.), paper = smoothstep(.62, 1., edge + .12 * (rib - .5));
  float pale = smoothstep(-.05, .75, up + .4 * (vB.x - .5) + .25 * (rib - .5));
  vec3 c = mix(vec3(.26, .155, .082), vec3(.56, .44, .29), pale);
  c = mix(c, vec3(.70, .60, .44), paper * .6) * mix(1., .82 + .36 * rib, near);
  c = mix(c, vec3(.46, .415, .35) * (.8 + .4 * rib), smoothstep(30., 150., vB.z) * .6);
  c = mix(c, c * vec3(.80, .50, .47), sat(vC.z + vC.w) * .45 * exp(-vB.z / 40.));
  s.R = c; s.T = c * mix(.12, .55, paper); s.rough = .70; s.spec = .5;
  N = relief(N, vP, vec2(vS.x, up), vec2(cos(a + 5. * fib.w) * .010 * radius * near, 0.));
}

// Living green skin. slope: how the surface rises around and along the stem.
void greenLook(inout Surf s, vec4 bk, out vec2 slope) {
  float a = vS.x * 6.2831853, r = radius;
  vec4 c = vC; float lit = sat(dot(vN, uKeyD) * .5 + .45), jd = vB.z, low = exp(-max(above, 0.) / .06);
  // colour gathers at joints, on the bright side and near the soil
  float ring = exp(-jd * jd * 1.1);
  float more = max(.12 + .50 * ring + .60 * lit * lit + .85 * low + .8 * (bk.w - .5), .04);
  c.x = max(c.x, .26 + .10 * bk.w);
  c.y = max(c.y, .10);
  c.z *= more * 1.15;
  c.w *= mix(1., more, .6);
  c.x *= mix(1., .80, ring) * (1. - .25 * low);
  c.x *= .90 + .25 * bk.w;
  // vascular ribs, never two alike
  float n = vB.x, ribPx = 6.2832 * r / n, seeRib = smoothstep(1.5, 5., ribPx / mpp) * step(.5, n);
  float wave = a * n + 1.1 * sin(a * 2. + r * 900.) + .7 * sin(a * 3. + 1.);
  float rb = cos(wave) * (.55 + .45 * sin(a * 3. + vB.y * .8));
  c.x *= 1. + .06 * rb * seeRib; c.z *= 1. + .12 * rb * seeRib;
  vec3 K = pigment(c, uStem.x); vec3 g = LEAFLIGHT * exp(-K * .92);
  float fine = texture(uBark, vec2(vS.x * 5., vB.y * 1.7)).y; g *= .93 + .14 * fine;
  float line = 1. - smoothstep(.05, .05 + max(.10, mpp / r * 1.5), jd);
  g = mix(g, g * vec3(.66, .60, .52), line * .55 * smoothstep(.4, 1.5, r / mpp));
  float nv = sat(dot(N, V));
  vec3 R = g;
  s.T = exp(-K * 1.1) * vec3(1., .98, .80) * .20 * smoothstep(.02, .002, r) * mix(.55, 1.4, 1. - nv);
  slope = vec2(-sin(wave) * n * 3.1416 * .016 * r * seeRib, 0.); 
  float rough = mix(.44, .62, uStem.y), spec = .75;
  s.sheen = uStem.y * .55; s.sheenC = mix(vec3(.72, .74, .68), R * 1.6, .4);
  s.R = R; s.rough = rough; s.spec = spec;
}

// Bark lies over the green skin as far as w says. t: one step in the picture of the bark, old: 1 plates, 0 smooth.
void barkLook(inout Surf s, vec4 bk, vec2 uv, float t, float w, float old, inout vec2 slope) {
  float r = radius; vec3 R = s.R; float rough = s.rough, spec = s.spec;
  vec4 bu = texture(uBark, uv + vec2(t, 0.)), bv = texture(uBark, uv + vec2(0., t));
  float h = mix(bk.y, bk.x, old), young = 1. - old;
  vec2 dh = (mix(vec2(bu.y, bv.y), vec2(bu.x, bv.x), old) - h) / t;
  // close by, the same bark again and much smaller lies over it, so there is always something finer to see
  float near = old * smoothstep(.0055, .0016, mpp / r);
  vec2 uf = uv * vec2(4., 3.) + .37;
  vec4 bf = texture(uBark, uf);
  dh += near * .17 * (vec2(texture(uBark, uf + vec2(t, 0.)).x, texture(uBark, uf + vec2(0., t)).x) - bf.x) / t
      * vec2(4., 3.) * .55;
  float up = dot(N, vec3(uKeyD.x * .4, .8, .2)), slit = smoothstep(.52, .74, bk.y) * young;
  float crack = smoothstep(.40, .06, mix(bk.x, texture(uBark, uv, 2.).x, .75)) * old;
  vec3 b = mix(mid * .72, mid * 1.18, bk.z);
  b *= mix(1., .72 + .55 * bf.x, near);
  b = mix(b, high, .55 * smoothstep(.45, .95, bk.x) * old + .12 * young);
  b = mix(b, deep, crack * .84);
  b = mix(b, high * 1.05, slit * .55); b = mix(b, b * vec3(1.12, .92, .82), young * .5);
  float lichen = smoothstep(.56, .62, bk.w) * old * smoothstep(-.15, .5, up) * (1. - crack * .7) * uStem.w;
  b = mix(b, mix(vec3(.33, .37, .29), vec3(.42, .42, .27), bk.z), lichen * .72);
  float foot = exp(-max(above - .004, 0.) / .030);
  float mossy = smoothstep(.50, .72, foot * .75 + .35 * bk.w + .15 * up - .1 + .2 * crack) * old * uStem.w;
  b = mix(b, mix(vec3(.030, .055, .012), vec3(.13, .175, .040), bk.z * bk.w * 1.8), mossy * .9);
  // damp and stained where it stands in the soil
  b *= mix(1., .62, foot * (1. - mossy) * .7 * (.6 + .4 * uStemB.y));
  float seen = 1. / (1. + mpp / (r * .02)); s.ao *= mix(1., mix(1., .55, crack), seen);
  slope = mix(slope, dh * 2. * r * mix(.030, .145, old) * (1. - .35 * foot) * (1. - .5 * lichen), w);
  R = mix(R, b, w);
  s.T *= 1. - w;
  s.sheen *= 1. - w;
  rough = mix(rough, mix(.62, .88, max(old, mossy)), w);
  spec = mix(spec, mix(.55, .30, old), w);
  s.R = R; s.rough = rough; s.spec = spec;
}

void stemLook(inout Surf s) {
  vec2 uv = vec2(vS.x * 2., vB.y * 2.), slope = vec2(0.);
  vec4 bk = texture(uBark, uv);
  float t = 1.2 / 1024. * max(1., mpp / (radius * 6.2832 / 2048.));
  // bark creeps up a green stem in long tongues, following its ribs
  float w = smoothstep(.30, .62, wood + (bk.y - .5) * .35 + (bk.z - .5) * .25);
  float old = w * smoothstep(.0050, .015, radius) * smoothstep(.38, .68, wood);
  s.R = vec3(0.); s.rough = .5; s.spec = .7;
  if (w < .995) greenLook(s, bk, slope);
  if (w > .005) barkLook(s, bk, uv, t, w, old, slope);
  // earth clings to the lowest few millimetres and little light gets there
  s.R = mix(s.R, vec3(.052, .036, .025), exp(-max(above, 0.) / .0035) * .75);
  s.ao *= 1. - .45 * exp(-max(above, 0.) / .009);
  N = relief(N, vP, vec2(vS.x, vB.y), slope);
}

void main() {
  V = uEye - vP; float z = length(V); V /= z;
  mpp = metresPerPixel(vP); radius = max(vS.w, 5e-4);
  float code = floor((vS.z + .01) * .5) * 2.; wood = max(vS.z - code, 0.);            // see stems.js: what kind of skin this is. Between two triangles the value may fall a hair short, and that hair was dark bark
  N = normalize(vN); if (!gl_FrontFacing) N = -N;
  float wall = length(vP.xz) / uStemB.z; above = vP.y - uStemB.x - .038 * max(0., 1. - wall * wall);
  // what hangs beside the pot stands in no earth: past the wall, or so low that it would be buried if it were inside
  above = mix(above, 1., max(smoothstep(.97, 1.03, wall), smoothstep(-.02, -.05, above)));
  barkColours(uStem.z, deep, mid, high);
  Surf s; s.T = vec3(0.); s.irid = 0.; s.sheen = 0.; s.sheenC = vec3(1.); s.ao = mix(.35, 1., vB.w);
  if (code > 7.) hairLook(s);
  else if (code > 5.) earthLook(s);
  else if (code > 3.) scarLook(s);
  else if (code > 1.) huskLook(s);
  else stemLook(s);
  vec3 c = shade(vP, N, V, s);
  // sap on fire: it shows through thin green skin. Old bark lets nothing through, there a warm light only climbs over it and brings out its grain
  if (vSap.w > .002) { vec3 skin = vSap.rgb * mix(vec3(1.), vSap.rgb, .45) * (.35 + .65 * sat(dot(N, V))), bark = s.R * mix(vSap.rgb, vec3(1., .70, .40), .5) * 3.4 * s.ao * (.55 + .45 * sat(N.y * .5 + dot(N, V))); sEmit = mix(skin, bark, wood) * vSap.w; c += sEmit; }
  emit(c, z);
}`;

export const STEM = { vs: VS, fs: FS, shadowVS: SHADOW_VS };

export function stemUniforms(THREE, renderer) {
  return {
    uBark: { value: bakeTile(THREE, renderer, BARK, 1024, true) },
    uStem: { value: new THREE.Vector4(.3, .1, .3, .6) },
    uStemB: { value: new THREE.Vector4(-.01, .4, 0, 0) },
  };
}

/** Per plant. shape is potShape(), genome the plant's first one, day its age, moisture 0..1. */
export function setStem(U, shape, genome, day = 120, moisture = .4) {
  const v = genome?.v || genome || {}, age = Math.min(1, Math.max(0, (day - 60) / 240));
  U.uStem.value.set(v.acid ?? .3, Math.min(1, v.hairs ?? .1), shape.look?.bark ?? shape.g5, age);
  U.uStemB.value.set(shape.soil, moisture, shape.rim - .02, 0);
}

export function stemGeometry(THREE, stem) {
  const g = new THREE.BufferGeometry();
  for (const [name, key, size] of [['position', 'position', 3], ['normal', 'normal', 3], ['aS', 'aS', 4],
      ['aC', 'aC', 4], ['aM', 'aM', 4], ['aB', 'aB', 4]])
    g.setAttribute(name, new THREE.BufferAttribute(stem[key], size));
  g.setIndex(new THREE.BufferAttribute(stem.index, 1)); return g;
}
