// How the water talks to the rest of the stage: where a leaf or petal is (leaf.js, petal.js, moving as motion.js says),
// how much window light and sky reach a place (the maps draw.js has just drawn), and how the picture under a drop is stored.
//
//   const host = beadHost(draw)            once per stage, for every plant
//   new Beads(renderer, host)              one per plant that is wet
//
// The same code serves both views. Beads compiles it twice, with DESK defined for the small finished picture.
import { ORGAN, MOVES } from './tissue.js';
import { LEAF_SHAPE } from './leaf.js';
import { PETAL_SHAPE } from './petal.js';

// The compiler of the graphics driver writes a loop of known length out in full, copy after copy, and then needs seconds for these
// long programs, long enough for the browser to think the card has hung. A loop whose length is a uniform stays a loop.
const loops = glsl => 'uniform int wN5, wN9;\n' + glsl.replace(/i < 5;/g, 'i < wN5;').replace(/i < STEPS;/g, 'i < wN9;');

// Places on an organ are (u, v) for the water: u -1..1 from edge to edge, v 0..1 from the end of the stalk to the tip.
const PLACE = /* glsl */`
float gSky = 1.;                              // how much of the room this place sees, from the organ's own light tile
uniform highp sampler2D uT1; uniform vec2 uTs;
void readSky(int id, vec2 uv) {
  vec2 c = (vec2(float(id % 120) * 17., float(id / 120) * 12.) + .5 + uv * vec2(16., 11.)) * uTs;
  gSky = clamp(textureLod(uT1, c, 0.).z, 0., 1.);
}
// Wax, down and petal skin hold water up in round beads. Plain green leaves let it lie flatter
float seatCoat(int id) {
  Organ o = organOf(id);
  return clamp(o.wax * 1.05 + petalness(o.fate) * .50 + o.thick * .45 + o.hairs * .35 + .10, 0., 1.);
}
`;

// organPlace() of leaf.js and petal.js ask for three and five neighbouring points in a row, and the compiler writes each one out in full.
// Here that is one loop, which compiles three times as fast. The points come from their own midSurface() and petalPoint(), and the
// thickness of a leaf is worked out as organPlace() does it, so a drop sits exactly on what is drawn. face: 1 the upper, -1 the underside.
const LEAF_PLACE = /* glsl */`
void leafPlace(Organ o, Move mv, float face, float x, float s, out vec3 P, out vec3 N, out vec3 T) {
  Now n = nowOf(o); s = clamp(s, 0., .9992);
  vec3 C = vec3(0.); float ds = s / float(wN9);
  for (int i = 0; i < wN9; i++) { float t = heading(o, n, mv, (float(i) + .5) * ds); C += vec3(0., cos(t), sin(t)) * ds * o.len; }
  float th = heading(o, n, mv, s), hw = 0., b = 0., e = s > .99 ? -.004 : .004, ex = x > 0. ? -.02 : .02;
  vec3 M = vec3(0.), Mx = M, Ms = M;
  for (int i = 0; i < wN5 - 2; i++) {
    float h1, b1; bool on = i == 2;
    vec3 q = midSurface(o, n, mv, i == 1 ? x + ex : x, on ? s + e : s, on ? C + vec3(0., cos(th), sin(th)) * e * o.len : C, on ? heading(o, n, mv, s + e) : th, h1, b1);
    if (i == 0) { M = q; hw = h1; b = b1; } else if (i == 1) Mx = (q - M) / ex; else Ms = (q - M) / e;
  }
  vec3 xd = normalize(Mx + vec3(1e-7, 0., 0.)), nn = cross(xd, Ms); nn = nn / max(length(nn), 1e-9);
  float h = sqrt(max(1. - x * x, 0.)), W = n.width, fat = smoothstep(.12, .45, o.thick), stalk = (1. - smoothstep(-.02, .12, b)) * step(.012, o.stalk) * (1. - n.pet);
  float thick = mix(thickAt(o, n, hw, b), hw * .95, stalk), up = mix(1., face > 0. ? .62 : 1.38, fat), round_ = max(fat, stalk); nn *= face;
  vec3 p = M + nn * h * thick * up, ns = normalize(mix(nn, normalize(nn * (h * hw + 1e-7) + xd * x * thick * up), round_) + vec3(0., 0., 1e-6));
  P = o.pos + mv.shift + qrot(mv.turn, qrot(o.q, p * n.size)); N = qrot(mv.turn, qrot(o.q, ns)); T = qrot(mv.turn, qrot(o.q, normalize(Ms + vec3(0., 1e-7, 0.))));
}
`;

const LEAF_SEAT = ORGAN + MOVES + loops(LEAF_SHAPE) + PLACE + LEAF_PLACE + /* glsl */`
bool seatMine(int id) { return id < 100000 && otex(id, 12).w < .5; }
float seatHalf(int id, float v) { Organ o = organOf(id); Now n = nowOf(o); float b; return halfWidth(o, n, o.stalk + (1. - o.stalk) * v, b) * n.size; }
void seatAt(int id, float face, float u, float v, out vec3 P, out vec3 N, out vec3 T) {
  Organ o = organOf(id);
  Move m = moveOf(o); leafPlace(o, m, face, clamp(u, -1., 1.), o.stalk + (1. - o.stalk) * v, P, N, T);
  readSky(id, vec2(.5 + face * (asin(clamp(u, -1., 1.)) / 1.5708 - 1.) * .25, mix(min(o.stalk, .16), 1., v)));
}
`;

const PETAL_PLACE = /* glsl */`
void petalPlace(Organ o, Move mv, float turn, float v, out vec3 P, out vec3 N, out vec3 T) {
  Now n = nowOf(o); float st = o.stalk, t, hw; const float e = .004, ev = .006;
  float vm = clamp(v, st > .001 ? st + .004 : 0., .985), v0 = max(vm - ev * .5, st > .001 ? st + .0004 : 0.);
  vec3 p = vec3(0.), du = vec3(0.), dv = vec3(0.);
  for (int i = 0; i < wN5; i++) {
    vec2 at = i == 0 ? vec2(turn, v) : i == 1 ? vec2(turn + e, vm) : i == 2 ? vec2(turn - e, vm) : i == 3 ? vec2(turn, v0 + ev) : vec2(turn, v0);
    vec3 q = petalPoint(o, n, mv, at.x, at.y, t, hw);
    if (i == 0) p = q; else if (i == 1) du = q; else if (i == 2) du -= q; else if (i == 3) dv = q; else dv -= q;
  }
  vec3 nn = cross(du, dv); float l = length(nn); nn = l > 1e-14 ? nn / l : vec3(0., 0., 1.);
  P = o.pos + mv.shift + qrot(mv.turn, qrot(o.q, p)); N = qrot(mv.turn, qrot(o.q, nn)); T = qrot(mv.turn, qrot(o.q, normalize(dv + vec3(0., 1e-9, 0.))));
}
`;

const PETAL_SEAT = ORGAN + MOVES + loops(PETAL_SHAPE) + PLACE + PETAL_PLACE + /* glsl */`
bool seatMine(int id) { return id < 100000 && otex(id, 12).w > .5; }
float seatHalf(int id, float v) { Organ o = organOf(id); return petalWide(o, nowOf(o), v, o.stalk + (1. - o.stalk) * v); }
void seatAt(int id, float face, float u, float v, out vec3 P, out vec3 N, out vec3 T) {
  Organ o = organOf(id); float turn = .5 - face * (.5 - acos(clamp(-u, -1., 1.)) / 6.2831853);
  Move m = moveOf(o); petalPlace(o, m, turn, o.stalk + (1. - o.stalk) * v, P, N, T);
  readSky(id, vec2(turn, mix(o.stalk > .001 ? .22 : 0., 1., v)));
}
`;

// Never textureLod() on a shadow map in a vertex shader: on some cards the browser's graphics process hangs and dies.
// texture() reads the same place, a shadow map has one level.
// x: window light that arrives, y: how open the place is to the room
const LIGHT = /* glsl */`
uniform highp sampler2DShadow uSh; uniform mat4 uSM; uniform vec4 uShP; uniform vec3 uKeyD;
vec2 seatLight(vec3 P, vec3 N) {
  vec3 q = (uSM * vec4(P + N * .003 + uKeyD * uShP.x / uShP.w * 2., 1.)).xyz * .5 + .5;
  if (any(lessThan(q, vec3(.004))) || any(greaterThan(q, vec3(.996)))) return vec2(1., gSky);
  float a = 0.;
  for (int k = 0; k < 8; k++) { float t = float(k) * 2.4; a += texture(uSh, vec3(q.xy + vec2(cos(t), sin(t)) * sqrt((float(k) + .3) / 8.) * 3.2 / uShP.w, q.z - .0012)); }
  return vec2(a / 8., gSky);
}
`;

const LOOK = /* glsl */`
uniform float uExp;
#ifdef DESK
// The small picture is finished colour with an ordinary depth buffer beside it. The curve below is close to finish() of post.js and can be undone
uniform mat4 wInv; uniform vec3 wEyeAt;
float blurOf(float d) { return 0.; }
float distanceAt(vec4 t, float a, vec2 uv) {
  if (t.r > .99999) return 1e3;
  vec4 p = wInv * vec4(vec3(uv, t.r) * 2. - 1., 1.); return length(p.xyz / p.w - wEyeAt);
}
float depthSlack(float d) { return .0004; }
vec3 openColour(vec3 c) { c = clamp(c, 0., .985); return -log(1. - pow(c, vec3(2.05))) / (1.22 * uExp); }
vec3 closeColour(vec3 c) { return pow(1. - exp(-max(c, 0.) * 1.22 * uExp), vec3(1. / 2.05)); }
#else
uniform vec4 uFoc;                            // see light.js
float blurOf(float d) { return min(abs(1. - uFoc.x / d) * uFoc.y, uFoc.z); }
float distanceAt(vec4 t, float a, vec2 uv) { return a < .02 ? 1e3 : a / max(t.r, 1e-4); }
float depthSlack(float d) { return d * d * 3e-4; }                          // one step of the 16 bit channel that holds 1 / distance
vec3 openColour(vec3 c) { return c / max(1. - max(c.r, max(c.g, c.b)), .004) / uExp; }
vec3 closeColour(vec3 c) { c = max(c * uExp, vec3(0.)); return c / (1. + max(c.r, max(c.g, c.b))); }
#endif
`;

const PICTURE = /* glsl */`
#ifdef DESK
layout(location = 0) out vec4 oC;
void put(vec3 c, float a, float depth) { oC = vec4(closeColour(c) * a, a); }
void stain(vec3 c, float weight, float a) { oC = vec4(closeColour(c) * weight, a); }
#else
layout(location = 0) out vec4 oC; layout(location = 1) out vec4 oD;
void put(vec3 c, float a, float depth) { oC = vec4(closeColour(c) * a, a); oD = vec4(a / depth, 0., 0., a); }
void stain(vec3 c, float weight, float a) { oC = vec4(closeColour(c) * weight, a); oD = vec4(0.); }
#endif
`;

// The outside of the pot: a turned form, its radius read from a map (Wall in spray.js)
export const POT_ROW = 100000;
const POT_SEAT = /* glsl */`
float gSky = .75; uniform highp sampler2D wWall; uniform vec4 wWallAt;        // wWallAt: height of its top, how tall, its shine, is there one
bool seatMine(int id) { return id >= ${POT_ROW} && wWallAt.w > .5; }
float seatHalf(int id, float v) { return 1.; }
float seatCoat(int id) { return .22 + .38 * wWallAt.z; }
vec3 wallAt(vec2 p) { float a = p.x * 3.14159265; return vec3(vec3(cos(a), 0., sin(a)) * textureLod(wWall, vec2((p.x + 1.) * .5 + .5 / 256., (p.y * 63. + .5) / 64.), 0.).r + vec3(0., wWallAt.x - p.y * wWallAt.y, 0.)); }
void seatAt(int id, float face, float u, float v, out vec3 P, out vec3 N, out vec3 T) {
  vec2 p = vec2(u, v), e = vec2(2. / 256., 0.), f = vec2(0., 1. / 63.); P = wallAt(p); T = normalize(wallAt(p + f) - wallAt(p - f)); N = normalize(cross(T, wallAt(p + e) - wallAt(p - e)));
  if (dot(N.xz, P.xz) < 0.) N = -N;
}
`;

export const beadHost = draw => ({ surfaces: [LEAF_SEAT, PETAL_SEAT, POT_SEAT], light: LIGHT, look: LOOK, picture: LOOK + PICTURE, colour: 0, depth: 1, uniforms: { ...draw.U, wN5: 5, wN9: 9 } });
