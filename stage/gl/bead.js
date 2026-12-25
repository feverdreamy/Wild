// Dew. Every drop is a real little lens: it bends the picture of the leaf beneath it, mirrors the window, darkens toward the
// light and throws a bright pool on the far side.
//
// How a frame goes (Beads.draw):
//   1  "seats": each drop asks the leaf or petal program where the living, moving surface is, once, into a small float texture.
//   2  the picture just drawn is copied, so drops can look through at it. Nothing here needs to know how a leaf is coloured.
//   3  films, then contact shadows and caustics, then the drops, are laid over the picture. Edges are smooth by their own maths,
//      so no multisampling is needed, and depth goes into the blur pass's channel like everything else.
//   4  Beads.glints, after tone and blur: a small soft star on each drop that happens to flash at the eye.
//
// The "host" says how to talk to the rest of the stage (see beadhost.js).
import * as THREE from 'three';
import { Glue } from './glue.js';
import { POT_ROW } from './beadhost.js';
import { MAX, STRIDE, FINE, FINE_STRIDE, TRAIL, TRAIL_STRIDE, DRYING, POT, organOf } from '../water.js';

const COLS = 128;                                    // seats per row
const ROWS = Math.ceil((MAX + TRAIL) / COLS), FINE_ROWS = Math.ceil(FINE / COLS);
const BIG = 0.0036;                                  // no smaller drop ever falls
// rings and spokes for ever larger drops: about ten pixels to a triangle, smaller ones cost more and show nothing
const MESHES = [[2, 8], [4, 12], [7, 20], [12, 34], [24, 72]];
// a hanging drop has a neck and a foot: it gets the mesh of a drop this many times larger
const HANGING = 2.6;
const STEPS = 64, STEP = 0.00035;                    // drops are sorted by size in this many steps

const CROWD = 14, SCATTER = 0.0125;                   // specks to a grain of mist, and how far they lie from it

// ------------------------------------------------------------------------------------------------ shared GLSL

const HEAD = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
`;

/** A host that only knows the older, simpler depthOf(texel) still works, in the close view. */
export const withDistance = look => /distanceAt/.test(look) ? look
  : look + '\nfloat distanceAt(vec4 t, float a, vec2 uv) { return depthOf(t); }\nfloat depthSlack(float d) { return d * d * 3e-4; }\n';

/** Light as the water sees it. Usable by the spray too. */
export const WATER_LIGHT = /* glsl */`
uniform vec3 wKeyDir, wKeyCol, wSkyTop, wSkyHor, wGround;
uniform vec3 wEye, wFwd, wRight, wUp; uniform float wPixel, wNow; uniform vec2 wSize; uniform mat4 wVP;
#define sat(x) clamp(x, 0., 1.)
float pow2(float x) { return x * x; }
float hash1(float n) { return fract(sin(n * 127.1 + 11.7) * 43758.5453); }
vec2 hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }

// The room without its window: soft sky over a dim floor.
vec3 roomLight(vec3 r) {
  vec3 c = mix(wGround * .55, wSkyHor * .9, smoothstep(-.45, .12, r.y));
  return mix(c, wSkyTop, smoothstep(.05, .95, r.y));
}
#ifdef FRAGMENT
// The tall window the light comes through, with its bars and a brighter upper half. A small drop shows only its average.
float windowShape(vec3 r) {
  vec3 z = normalize(vec3(wKeyDir.x, wKeyDir.y * .80, wKeyDir.z)), x = normalize(cross(vec3(0, 1, 0), z)), y = cross(z, x);
  float f = dot(r, z);
  vec2 q = vec2(dot(r, x), dot(r, y)) / max(f, .05), w = clamp(fwidth(q) * .75, vec2(.022), vec2(.5));
  vec2 box = smoothstep(vec2(.25, .40) + w, vec2(.25, .40) - w, abs(q));
  float third = abs(abs(q.y) - .135);
  float bars = smoothstep(.0, w.x * 1.5, abs(q.x) - .008) * smoothstep(.0, w.y * 1.5, third - .007);
  bars = mix(bars, .80, smoothstep(.04, .13, max(w.x, w.y)));
  return box.x * box.y * bars * (.80 + .55 * clamp(q.y, -.5, .5)) * smoothstep(.10, .35, f);
}
#endif
// A drop throws a handful of narrow beams. When one sweeps across the eye the drop flashes, its colours a hair apart.
// The beams are fixed to the drop, so a flash belongs to one drop, and lasts as long as the leaf takes to swing past it.
vec3 flashOf(vec3 N, vec3 T, vec3 V, float rnd) {
  const float CELL = .27, WIDE = .024;
  vec3 H = normalize(V + wKeyDir);
  if (dot(N, H) < -.1) return vec3(0.);
  // the air makes every drop quiver a little, each in its own time, so one flashes here and one there even when the plant is still
  vec2 quiver = vec2(sin(wNow * (.75 + .5 * rnd) + rnd * 61.), sin(wNow * (.95 - .4 * rnd) + rnd * 97.)) * .085;
  vec2 h = (vec2(dot(H, cross(T, N)), dot(H, T)) + quiver) / CELL + vec2(rnd * 37., rnd * 91.7);
  vec2 cell = floor(h), k = hash2(cell + floor(rnd * 997.));
  vec2 d = (h - cell - .5 - (k - .5) * (1. - 5. * WIDE / CELL)) * CELL;
  float power = .25 + 2.2 * pow(fract(k.x * 7.3 + k.y * 3.1), 2.5), s = -.5 / (WIDE * WIDE);
  vec2 split = normalize(k - .5 + 1e-3) * mix(.006, .020, step(.72, fract(rnd * 91.3)));       // some drops stand where the colours have come apart
  vec2 a = d - split, b = d + split;
  return power * exp(vec3(dot(a, a), dot(d, d), dot(b, b)) * s);
}
`;

const SEATS = /* glsl */`
uniform sampler2D wSeat0, wSeat1, wSeat2, wSeat3;
struct Seat { vec3 P; float R; vec3 N; float stand; vec3 T; float half_; float rnd, hang, key, sky; };
Seat seatOf(int i) {
  ivec2 c = ivec2(i % ${COLS}, i / ${COLS});
  vec4 a = texelFetch(wSeat0, c, 0), b = texelFetch(wSeat1, c, 0), d = texelFetch(wSeat2, c, 0), e = texelFetch(wSeat3, c, 0);
  Seat s; s.P = a.xyz; s.R = a.w; s.N = b.xyz; s.stand = b.w; s.T = d.xyz; s.half_ = d.w; s.rnd = e.x; s.hang = e.y; s.key = e.z; s.sky = e.w;
  return s;
}
`;

// Shape of a drop from its volume and how steeply it meets the leaf (its contact angle).
const CAP = /* glsl */`
float ballOf(float stand) { float c = cos(stand); return pow(4. / (2. - 3. * c + c * c * c), 1. / 3.); }   // radius of the ball it is cut from
float footOf(float stand) { return ballOf(stand) * (stand < 1.5708 ? sin(stand) : 1.); }                  // how wide it looks from above
`;

const SCENE = /* glsl */`
uniform sampler2D wScene, wDepth;
float sceneDepth(vec2 uv) { return distanceAt(textureLod(wDepth, uv, 0.), textureLod(wScene, uv, 0.).a, uv); }             // distance from the eye; far away where nothing is
// The picture so far. At half covered pixels its colour is a guess, so it may not come out as a blinding light there.
vec4 scene(vec2 uv) {
  vec4 t = textureLod(wScene, uv, 0.);
  if (t.a < .01) return vec4(0.);
  return vec4(min(openColour(min(t.rgb / t.a, .985)), vec3(mix(1., 12., smoothstep(.6, 1., t.a)))), t.a);
}
`;

// ------------------------------------------------------------------------------------------------ 1. seats

const SEAT_VS = /* glsl */`
layout(location = 0) in vec4 aA;      // organ row (and a half: its underside), u, v, radius
layout(location = 1) in vec4 aB;      // birth, random (-1: a point of a film), stretch, hang
uniform vec2 wGrid; uniform float wNow, wFine;
flat out vec4 s0, s1, s2, s3;
${CAP}
void main() {
  // a seat is written even when its drop is gone (as nothing), because old seats are not wiped
  vec2 c = vec2(gl_VertexID % ${COLS}, gl_VertexID / ${COLS}) + .5;
  gl_Position = vec4(c / wGrid * 2. - 1., 0., 1.); gl_PointSize = 1.;
  s0 = s1 = s2 = s3 = vec4(0.);
  if (aA.x < 0. || aA.w <= 0.) return;
  int id = int(aA.x); float face = fract(aA.x) > .25 ? -1. : 1.;
  if (!seatMine(id)) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float age = wNow - aB.x, R = aA.w - wFine * age * ${DRYING.toFixed(9)}, u = aA.y, hang = aB.w;
  if (R <= 0.) return;
  float half_ = seatHalf(id, aA.z), stand = 1.2;
  bool film = aB.y < 0.;
  if (!film) {
    float born = min(age * 9., 1.);
    R *= born * (2. - born);
    stand = mix(.92, 1.74, clamp(seatCoat(id) + .24 * (aB.y - .5), 0., 1.));
    // The foot stays inside the outline. Specks shrink to fit a narrow place, fat drops wrap around it instead.
    float foot = footOf(stand), fat = smoothstep(.0045, .0085, R);
    hang = max(hang, .7 * fat * smoothstep(1., .5, half_ / (R * foot)));
    R = mix(min(R, half_ * .85 / foot), R, max(fat, hang));
    float room = max(half_ - R * foot * .96, 0.) / max(half_, 1e-5);
    u = mix(clamp(u, -room, room), u, aB.w * step(.9, abs(u)));
    stand *= 1. + .20 * exp(-6. * age) * sin(age * 34.);            // it quivers as it lands
  }
  vec3 P, N, T;
  seatAt(id, face, u, aA.z, P, N, T);
  N = normalize(N); T = normalize(T - N * dot(T, N));
  vec2 li = seatLight(P + N * R, N);
  s0 = vec4(P, R); s1 = vec4(N, stand); s2 = vec4(T, half_);
  s3 = vec4(film ? age : aB.y, hang - aB.z * (1. - hang), li);
}`;
const SEAT_FS = /* glsl */`
flat in vec4 s0, s1, s2, s3;
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2; layout(location = 3) out vec4 o3;
void main() { o0 = s0; o1 = s1; o2 = s2; o3 = s3; }`;

// ------------------------------------------------------------------------------------------------ 3a. film left by a running drop

const FILM_VS = /* glsl */`
layout(location = 0) in vec2 aQ;      // along 0..1, across -1..1
layout(location = 1) in vec4 aI;      // seats: before, from, to, after
uniform float wLife;
out vec3 vP, vN, vS; out vec3 vF; flat out vec2 vL;
void main() {
  gl_Position = vec4(2., 2., 2., 1.);
  Seat a = seatOf(int(aI.y)), b = seatOf(int(aI.z));
  if (a.R <= 0. || b.R <= 0.) return;
  vec3 p0 = aI.x < 0. ? a.P : seatOf(int(aI.x)).P, p3 = aI.w < 0. ? b.P : seatOf(int(aI.w)).P;
  if (aI.x >= 0. && seatOf(int(aI.x)).R <= 0.) p0 = a.P;
  if (aI.w >= 0. && seatOf(int(aI.w)).R <= 0.) p3 = b.P;
  Seat s; vec3 dir;
  if (aQ.x < .5) { s = a; dir = b.P - p0; } else { s = b; dir = p3 - a.P; }
  float dry = sat(1. - s.rnd / wLife), w = s.R * sqrt(dry) * (.80 + .20 * sin(float(int(aQ.x < .5 ? aI.y : aI.z)) * 2.4));
  if (aQ.x < .5 && aI.x < 0.) w *= .12;                        // it starts as a point
  if (aQ.x > .5 && aI.w < 0.) w *= .75;
  vS = normalize(cross(dir + 1e-7, s.N)) * w; vN = s.N;
  vP = s.P + vS * aQ.y + s.N * .0004; vF = vec3(aQ.y, dry, w); vL = vec2(s.key, s.sky);
  gl_Position = wVP * vec4(vP, 1.);
}`;
const FILM_FS = /* glsl */`
in vec3 vP, vN, vS; in vec3 vF; flat in vec2 vL;
void main() {
  vec2 uv = gl_FragCoord.xy / wSize;
  float dist = length(vP - wEye), x = vF.x, near = abs(sceneDepth(uv) - dist);
  // it ends in a thin round bead of water, not in a cut
  float edge = smoothstep(1., .72, abs(x)) * clamp((1. - abs(x)) / max(fwidth(x), 1e-4) * .8, 0., 1.);
  float a = edge * smoothstep(0., .35, vF.y) * smoothstep(vF.z * 1.6 + .004, vF.z * .8 + .001, near);
  if (a < .003 || dot(vN, wEye - vP) < 0.) discard;                    // from behind, the leaf covers it
  vec3 V = normalize(wEye - vP), N = normalize(normalize(vN) + normalize(vS) * x * x * x * 1.1);
  vec4 h = wVP * vec4(vP - vS * x * .65, 1.);                       // the veins jump sideways under it
  vec4 under = scene(h.xy / h.w * .5 + .5);
  if (under.a < .5) under = scene(uv);
  vec3 r = reflect(-V, N);
  float F = .02 + .98 * pow(1. - sat(dot(N, V)), 5.);
  // wet leaf is deeper in colour, and the edge of the film is a tiny lens: dark toward the light, bright on the far side
  float rim = smoothstep(.45, .85, abs(x)), side = sign(x) * dot(normalize(vS), wKeyDir) * smoothstep(0., .4, length(wKeyDir - V * dot(wKeyDir, V)));
  vec3 c = under.rgb * mix(.74, .84, sat(max(under.r, under.g))) * (1. + rim * (side > 0. ? -.45 : .75) * mix(.35, 1., abs(side)) * max(vL.x, .5 * vL.y)) + roomLight(r) * F * vL.y;
  stain(c, a, a);
}`;

// ------------------------------------------------------------------------------------------------ 3b. contact shadow and caustic

const FOOT_VS = /* glsl */`
layout(location = 0) in vec2 aQ;
uniform int wFirst; uniform vec2 wBand;
out vec3 vP; out vec2 vQ; flat out vec4 vL; flat out vec4 vM;
void main() {
  gl_Position = vec4(2., 2., 2., 1.);
  Seat s = seatOf(gl_InstanceID + wFirst);
  if (s.R <= 0. || s.hang > .55) return;
  float dist = length(s.P - wEye), foot = s.R * footOf(s.stand), px = foot / (dist * wPixel);
  if (px < wBand.x || dist < .01 || dot(wEye - s.P, s.N) <= 0.) return;
  vec3 B = cross(s.T, s.N);
  vec3 L = vec3(dot(wKeyDir, B), dot(wKeyDir, s.T), dot(wKeyDir, s.N));
  // a box round the drop, its shadow and its caustic, laid along the light
  vec2 d2 = -L.xy / max(L.z, .38); float away = min(length(d2), 1.5); d2 = normalize(d2 + 1e-5);
  vQ = d2 * (aQ.x * 1.5 + (aQ.x > 0. ? .85 * away * step(.001, s.key) : 0.)) + vec2(-d2.y, d2.x) * aQ.y * 1.5;
  float run = max(-s.hang, 0.);
  vP = s.P + (B * vQ.x + s.T * vQ.y) * foot + s.N * .0002;
  vL = vec4(L, s.key * smoothstep(.02, .30, L.z)); vM = vec4(foot, smoothstep(wBand.x, wBand.x * 2.2, px) * (1. - s.hang * 1.6 * step(0., s.hang)), s.stand, run);
  gl_Position = wVP * vec4(vP, 1.);
}`;
const FOOT_FS = /* glsl */`
in vec3 vP; in vec2 vQ; flat in vec4 vL; flat in vec4 vM;
void main() {
  vec2 uv = gl_FragCoord.xy / wSize;
  float dist = length(vP - wEye), off = sceneDepth(uv) - dist, lax = .0012 + depthSlack(dist);
  float on = vM.y * smoothstep(vM.x * 1.5, vM.x * .6, abs(off)) * smoothstep(-lax * 2., -lax, off);        // only on this leaf, not on what lies far below it
  if (on < .004) discard;
  vec2 s = -vL.xy / max(vL.z, .38); float sl = length(s); vec2 d = s / max(sl, 1e-3); sl = min(sl, 1.5); s = d * sl; vec2 side = vec2(-d.y, d.x);
  float tall = .35 + .45 * smoothstep(1., 2., vM.z);
  // shadow: the round foot, dragged away from the light
  vec2 q = vQ - s * tall * .55; vec2 e = vec2(dot(q, d) / (1. + sl * tall * .5), dot(q, side));
  float shade = .62 * smoothstep(1.22, .52, length(e)) * vL.w;
  float touch = mix(.16, .34, vL.w) * smoothstep(1.42, .92, length(vQ));
  // the drop gathers the light it took and lays it down beyond its far edge
  vec2 c = vQ - d * (1.02 + .42 * sl * tall); vec2 g = vec2(dot(c, d) / (.30 + .28 * sl), dot(c, side) / .52);
  float pool = exp(-dot(g, g) * 1.6) * vL.w;
  vec3 under = scene(uv).rgb;
  // how much brighter or darker the leaf becomes, laid on only as strongly as it differs, so neighbours keep theirs
  float gain = 2.1 - 1.2 * min(max(under.r, max(under.g, under.b)), 1.);
  float f1 = (1. - shade * (1. - pool * .6)) * (1. - touch) * (1. + gain * pool) - 1., m = sat(abs(f1) * 2.2);
  if (m < .004) discard;
  stain(under * (1. + f1 / m), m * on, m * on);
}`;

// ------------------------------------------------------------------------------------------------ 3c. the drops

const DROP_VS = /* glsl */`
layout(location = 0) in vec2 aQ;      // a point of the unit disc: the middle is the crown, the rim is where it meets the leaf
uniform int wFirst; uniform vec2 wBand;
out vec3 vP, vN; out vec2 vQ;
flat out vec4 vA, vB, vC, vD, vE;
${CAP}
struct Form { float ball, stand, squash, lean, run, hang, pull, grip, rough, rnd; } F;
// Local place on the skin of the drop: x downhill, y across, z away from the leaf. In radii.
vec3 skinAt(vec2 q) {
  float k = length(q); vec2 d = k > 1e-4 ? q / k : vec2(1., 0.);
  float a = k * F.stand;
  // drops on wettable leaves have an uneven edge
  float c2 = d.x * d.x - d.y * d.y, s3 = d.y * (3. - 4. * d.y * d.y);
  float uneven = 1. + F.rough * k * (c2 * sin(F.rnd * 40.) + .7 * s3 * cos(F.rnd * 71.) + .8 * d.x * d.y * cos(F.rnd * 23.));
  // hanging, it narrows to a neck: the heavier it is, the longer the teardrop
  float neck = mix(1., pow(max(cos(a * .5), 0.), mix(.8, 1.7, F.pull)) * mix(1.12, 1.30, F.pull), F.hang);
  float k3 = k * k * k, width = sin(a) * uneven * neck + F.hang * F.grip * k3 * k3;      // and spreads again where it holds on to the leaf
  vec3 p = vec3(d * width, (cos(a) - cos(F.stand)) * F.squash * mix(1., mix(1.12, 1.42, F.pull), F.hang)) * F.ball;
  // a running drop: round nose, long thinning tail
  float tail = max(-p.x, 0.) / F.ball;
  p.x -= 1.15 * F.run * tail * tail * F.ball;
  p.y *= 1. - .42 * F.run * smoothstep(0., 1.1, tail);
  p.z *= 1. - .50 * F.run * smoothstep(0., 1.1, tail);
  p.x += F.lean * p.z;
  return p;
}
void main() {
  gl_Position = vec4(2., 2., 2., 1.);
  ivec2 at = ivec2((gl_InstanceID + wFirst) % ${COLS}, (gl_InstanceID + wFirst) / ${COLS});
  vec4 PR = texelFetch(wSeat0, at, 0);
  float dist = length(PR.xyz - wEye), most = PR.w * 1.75 / (dist * wPixel);
  if (PR.w <= 0. || dist < .01 || most * ${HANGING.toFixed(1)} < wBand.x || most > wBand.y * 1.9) return;               // most of the list ends here, cheaply
  Seat s = seatOf(gl_InstanceID + wFirst);
  float px = s.R * footOf(s.stand) / (dist * wPixel);
  float fine = px * (s.hang > 0. ? ${HANGING.toFixed(1)} : 1.);
  if (px < 2.4 || fine < wBand.x || fine >= wBand.y) return;
  vec4 c = wVP * vec4(s.P, 1.);
  if (max(abs(c.x), abs(c.y)) > c.w * 1.05 + s.R * 6.) return;

  const vec3 DOWN = vec3(0., -1., 0.);
  float hang = smoothstep(0., 1., max(s.hang, 0.)), big = smoothstep(.0035, .015, s.R), steep = length(DOWN - s.N * dot(DOWN, s.N));
  float heavy = smoothstep(.0058, .0080, s.R) * hang;
  // sitting, it points away from the leaf; hanging, it points at the ground, and trembles before it lets go
  vec3 tip = s.T * (dot(s.T, DOWN) > 0. ? 1. : -1.);
  vec3 axis = normalize(mix(s.N, DOWN, hang) + tip * hang * (1. - hang) * 1.4);
  axis = normalize(axis + heavy * .055 * (s.T * sin(wNow * 23. + s.rnd * 9.) + cross(s.T, s.N) * sin(wNow * 31. + s.rnd * 5.)));
  vec3 X = DOWN + tip * .06; X = normalize(X - axis * dot(X, axis) + tip * 1e-4); X = normalize(X - axis * dot(X, axis));
  vec3 Y = cross(axis, X);
  F.stand = mix(s.stand, 3.02, smoothstep(.02, .45, hang));     // it closes to a ball early, so no cut shows past a narrow tip
  F.ball = ballOf(F.stand);
  F.squash = mix(1., .76, big * (1. - hang)); F.lean = .42 * steep * big * (1. - hang);
  F.run = max(-s.hang, 0.); F.rnd = s.rnd; F.hang = hang; F.pull = smoothstep(.0035, .0080, s.R) * hang;
  F.rough = .17 * smoothstep(1.6, 1.1, s.stand) * smoothstep(.0025, .006, s.R) * (1. - hang) * (1. - F.run);
  F.grip = min(mix(.62, .40, F.pull), .06 + 1.1 * s.half_ / (s.R * F.ball));                      // no wider than the tip it hangs from
  float R = s.R / sqrt(F.squash) / (1. + .22 * F.run);
  vec3 base = s.P - DOWN * R * .42 * hang * F.ball - s.N * R * .02;

  vec3 p = skinAt(aQ); const float E = .02;
  vec3 dx = skinAt(aQ + vec2(E, 0.)) - skinAt(aQ - vec2(E, 0.)), dy = skinAt(aQ + vec2(0., E)) - skinAt(aQ - vec2(0., E));
  vec3 n = cross(dx, dy); n = length(n) > 1e-9 ? normalize(n) : vec3(0., 0., 1.);
  vP = base + (X * p.x + Y * p.y + axis * p.z) * R; vN = X * n.x + Y * n.y + axis * n.z; vQ = aQ;
  vA = vec4(s.P, s.R * footOf(s.stand)); vB = vec4(s.N, hang); vC = vec4(s.T, s.rnd); vD = vec4(s.key, s.sky, px, F.run);
  vec4 m = wVP * vec4(base + axis * R * F.ball * (1. - cos(F.stand)) * .5, 1.); vE = vec4(m.xy / m.w * .5 + .5, R * F.ball / (dist * wPixel), s.stand);
  gl_Position = wVP * vec4(vP, 1.);
}`;
const DROP_FS = /* glsl */`
in vec3 vP, vN; in vec2 vQ;
flat in vec4 vA, vB, vC, vD, vE;

// The picture beneath, at a point in space. When something stands in front of that point, looks straight through instead.
vec4 through(vec3 P, vec2 uv, float slack) {
  vec4 h = wVP * vec4(P, 1.); vec2 at = h.xy / h.w * .5 + .5;
  float d = length(P - wEye), there = sceneDepth(at);
  vec4 a = scene(at), b = scene(uv);
  return mix(b, a, smoothstep(-slack * 2., -slack, there - d) * smoothstep(slack * 5., slack * 2.5, there - d));
}
void main() {
  vec3 V = normalize(wEye - vP), N = normalize(vN), N0 = vB.xyz, T0 = vC.xyz, B0 = cross(T0, N0);
  float nv = dot(N, V), k = length(vQ), dist = length(vP - wEye), foot = vA.w, hang = vB.w;
  vec2 uv = gl_FragCoord.xy / wSize;
  // smooth edges: where the skin turns away from the eye, and where it meets the leaf
  float cover = sat(min(nv / max(fwidth(nv), 1e-4), (1. - k) / max(fwidth(k), 1e-4) + hang * 9.));
  float off = sceneDepth(uv) - dist, away = (1. - smoothstep(0., .3, hang)) * step(dot(wEye - vA.xyz, N0), 0.), lax = .0006 + depthSlack(dist);
  cover *= mix(smoothstep(-foot * .5, -foot * .12, off), smoothstep(lax, lax * 2.5, off), away);      // seen from behind, the leaf covers the drop on its front
  float over = smoothstep(.1, .7, scene(uv).a);                                                     // is there leaf behind it here
  cover *= mix(1., smoothstep(1., .82, k), smoothstep(.75, 1., hang) * over);                        // its foot runs out into the wet leaf
  if (cover < .01) discard;

  float key = vD.x, sky = vD.y;
  vec3 L = vec3(dot(wKeyDir, B0), dot(wKeyDir, T0), dot(wKeyDir, N0));
  vec3 rf = refract(-V, N, .752);
  vec3 c; float solid = 1.;

  // ---- sitting: a lens lying on the leaf
  {
    float high = max(dot(vP - vA.xyz, N0), 0.), fall = max(-dot(rf, N0), .22);
    vec3 at = vP + rf * (high / fall) - vA.xyz;
    vec2 q = vec2(dot(at, B0), dot(at, T0)) / foot;
    float r = length(q), miss = smoothstep(.95, 1.5, r);
    q *= min(1., 1.12 / max(r, 1e-3));
    vec4 leaf = through(vA.xyz + (B0 * q.x + T0 * q.y) * foot, uv, foot);
    if (leaf.a < .6) { vec4 h = wVP * vec4(vA.xyz, 1.); leaf = mix(scene(h.xy / h.w * .5 + .5), leaf, smoothstep(.2, .6, leaf.a)); }   // over the edge: the colour it stands on
    // where the light comes from, along the leaf: the window, or for a drop in the shade the sky above
    vec2 from = mix(vec2(B0.y, T0.y) * .75, L.xy, key); float lean = length(from), slant = smoothstep(.12, .75, lean);
    vec2 far = -from / max(lean, .12);
    float along = dot(q, far), soft = max(key, .45 + .40 * sky), rq = min(length(q), 1.);
    // it enters on the near side, which stays dark, and is gathered into a crescent against the far rim
    float dim = mix(.34, .86, smoothstep(-1.05, .40, along));
    float crescent = exp(-pow2((rq - .80) / .17)) * pow(sat(along / max(rq, .05)), 2.5) * slant;
    vec2 pq = q - far * .48 * slant;
    float pool = crescent * 1.05 + mix(.55, .42, slant) * exp(-dot(pq, pq) / mix(.30, .15, slant));
    vec3 lit = leaf.rgb * (mix(.90, dim, soft) + 1.9 * pool * max(key * smoothstep(-.05, .35, L.z), .16 + .30 * sky)) + wKeyCol * .05 * pool * key;
    // past the critical angle the rim shows the dark of the leaf's own shade
    c = mix(lit, leaf.rgb * .34 + roomLight(rf) * .05, miss * mix(.45, .75, key));
    solid = max(leaf.a, .2);
  }
  // A drop that stands up round is a strong lens: the rim toward the light goes dark, the far one lights up, and a thin line closes it.
  {
    vec3 Np = normalize(N - V * nv + 1e-5), Lp = normalize(wKeyDir - V * dot(wKeyDir, V) + 1e-5);
    float t = 1. - sat(nv), side = dot(Np, Lp), tall = smoothstep(1.05, 1.5, vE.w), lamp = max(key, .40 + .20 * sky);          // even in deep shade most of the light comes from one side
    c *= 1. - .62 * tall * smoothstep(.22, .92, t) * smoothstep(-.45, .75, side) * lamp;
    c *= 1. - .45 * smoothstep(.70, 1., t) * mix(.5, 1., tall);
    c += c * 1.15 * tall * exp(-pow2((t - .52) / .19)) * pow(sat(-side * 1.05), 3.) * lamp;
  }
  // ---- hanging: a ball that turns the room upside down
  float ball = max(hang, 1. - over);                               // also where a sitting drop bulges out over the edge
  if (ball > .01) {
    vec3 n2 = normalize(N - rf * 2. * dot(N, rf)), out_ = refract(rf, -n2, 1.33);
    if (dot(out_, out_) < .1) out_ = rf;
    vec2 p = (uv - vE.xy) * wSize / vE.z; float pr = length(p);
    vec4 behind = scene(vE.xy - p * (.45 + 1.25 * pr * pr) * vE.z / wSize);
    vec3 room = roomLight(out_) * 1.05 + wKeyCol * .30 * windowShape(-reflect(-out_, vec3(0., 1., 0.)) * vec3(1., -1., 1.));
    float ring = smoothstep(.62, .18, nv);
    vec3 b = mix(room * .85, behind.rgb, behind.a * .80) * mix(1.12, .34, ring);
    // the window's light focused low on the side away from it
    vec3 focus = normalize(-wKeyDir + V * .75);
    b += wKeyCol * 1.3 * key * pow(sat(dot(N, focus)), 14.) + wKeyCol * .25 * key * pow(sat(dot(N, focus)), 3.);
    c = mix(c, b, ball);
    solid = mix(solid, max(behind.a, mix(.18, .88, ring)), ball);
  }

  // ---- the skin itself
  vec3 r = reflect(-V, N);
  float F = .02 + .98 * pow(1. - sat(nv), 4.2);
  c = mix(c, roomLight(r) * mix(.16, 1., sky), F * mix(.55, .85, sky));
  float glass = windowShape(r) * mix(.12 + .30 * sky, 1., key);
  c += wKeyCol * glass * 1.55;
  vec3 flash = flashOf(N0, T0, V, vC.w) * key;
  vec3 h = normalize(V + wKeyDir);
  c += wKeyCol * flash * 6. * pow(sat(dot(N, h)), 1.4 / pow2(max(1.3 / vD.z, .05)));            // one point of light, a pixel or so wide. A drop never lights up all over
  solid = max(solid, sat(glass + F));
  put(c, cover * solid, dist);
}`;

// ------------------------------------------------------------------------------------------------ 3d. drops too small for a mesh

const SPECK_VS = /* glsl */`
uniform int wFirst; uniform vec2 wBand;
uniform float wMany, wScatter;        // a grain of mist stands for this many specks, scattered this far
flat out vec4 vA, vB, vC, vD, vE, vF;
${CAP}
void main() {
  gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 1.; vF = vec4(0.);
  Seat s = seatOf(gl_VertexID + wFirst);
  if (s.R <= 0.) return;
  vec3 V = normalize(wEye - s.P); float face = dot(s.N, V);
  if (face < .02 && s.hang < .3) return;
  float R = s.R, dist = length(s.P - wEye), foot = footOf(s.stand), rnd = s.rnd, crowd = 1.;
  vec3 P = s.P + s.N * R * .6;
  if (wMany > 1.5) {
    int j = gl_InstanceID;
    float one = smoothstep(.7, 1.6, wScatter / (dist * wPixel) * .12);     // near enough to tell the specks apart
    if (one <= 0.) { if (j > 0) return; crowd = wMany * .16; }
    else if (j > 0) {
      vec2 h = hash2(vec2(rnd * 811., float(j) * 7.7)), g = hash2(vec2(float(j) * 3.1, rnd * 577.));
      float a = float(j) * 2.39996 + rnd * 6.2832, far = sqrt((float(j) + h.x - .5) / wMany) * wScatter;
      R *= mix(.34, .95, h.y * h.y * h.y); rnd = fract(rnd + g.x * 5.7);
      P = s.P + (cross(s.T, s.N) * cos(a) + s.T * sin(a)) * far * (.8 + .4 * g.y);
      // it lies on the leaf that was drawn there, or it does not exist
      vec4 c = wVP * vec4(P, 1.); float d = length(P - wEye), there = sceneDepth(c.xy / c.w * .5 + .5), off = there - d;
      if (off > wScatter * .55 || off < -.0014 - depthSlack(d)) return;             // what stands even a little before the leaf is not this leaf: a pot, or a neighbour
      P = wEye + (P - wEye) * (there / d); dist = there;
    }
  }
  float px = R * foot / (dist * wPixel);
  if (px >= wBand.y || dist < .01) return;
  // smaller than a pixel it stays a pixel wide and gives up strength instead, so nothing crawls
  float size = max(px, .72), weight = min(1., crowd * px * px / (.72 * .72)) * smoothstep(.02, .25, max(face, s.hang));
  vec2 lean = vec2(dot(s.N, wRight), dot(s.N, wUp)); float tilt = length(lean);
  vA = vec4(size, weight, lean / max(tilt, 1e-3)); vB = vec4(s.key, s.sky, smoothstep(.9, 2.4, px), mix(1., mix(.62, .9, sat(s.stand - .9)), sat(tilt * 1.1)));
  vC = vec4(flashOf(s.N, s.T, V, rnd) * s.key, 0.); vD = vec4(V, dist - R); vE = vec4(s.N, rnd);
  // large enough to stand on its leaf: its shadow and the light it gathers lie beside it, in its own radii
  float stands = smoothstep(2.4, 4.5, px);
  if (stands > 0.) {
    float lz = dot(wKeyDir, s.N); vec3 L = (s.N * lz - wKeyDir) / max(lz, .45) * (.35 + .35 * smoothstep(1., 1.7, s.stand)); vec2 l = vec2(dot(L, wRight), dot(L, wUp));
    l += vA.zw * dot(l, vA.zw) * (1. / vB.w - 1.); vF = vec4(l * min(1., 1. / max(length(l), 1e-3)), stands, s.key * smoothstep(.05, .35, lz)); vC.w = 1.;
  }
  gl_PointSize = (size * 2. + 2.) * (stands > 0. ? 1.9 : 1.);
  gl_Position = wVP * vec4(P, 1.);
}`;
const SPECK_FS = /* glsl */`
flat in vec4 vA, vB, vC, vD, vE, vF;
void main() {
  vec2 uv = gl_FragCoord.xy / wSize, d = (gl_PointCoord - .5) * vec2(1., -1.) * (vA.x * 2. + 2.) * (vF.z > 0. ? 1.9 : 1.);
  // seen from the side it is a low mound: narrower along the way the leaf leans
  float along = dot(d, vA.zw); d += vA.zw * along * (1. / vB.w - 1.);
  float r = length(d), cover = sat(vA.x + .5 - r) * vA.y, reach = vF.z > 0. ? 1. : cover;
  if (reach < .004) discard;
  float away = sceneDepth(uv) - vD.w;
  float lax = .0008 + depthSlack(vD.w) * .5, bare = smoothstep(-lax * 2.4, -lax, away); cover *= bare;          // nothing stands before it here
  float key = vB.x, sky = vB.y; vec2 q = d / vA.x;
  vec4 here = scene(uv);
  // on average a drop is a little darker than its leaf, and carries a pinch of sky and window. No two carry the same, or dew looks like dust
  vec3 c = here.rgb * .78 + (wSkyTop * .20 * sky + wKeyCol * (.15 * key + .01)) * (.30 + 1.6 * vE.w * vE.w);
  if (vB.z > .01 && cover > 0.) {
    // large enough to have a face: the same lens as the big ones, on a round mound turned to the eye
    vec3 n = normalize(wRight * q.x + wUp * q.y + vD.xyz * sqrt(max(1. - dot(q, q), .02)));
    n = normalize(mix(n, vE.xyz, .22));
    vec2 ld = vec2(dot(wKeyDir, wRight), dot(wKeyDir, wUp)); ld /= max(length(ld), .2);
    vec4 leaf = scene(uv - q * vA.x * .30 / wSize); if (leaf.a < .5) leaf = here;
    float k = length(q), rim = smoothstep(.50, 1., k), side = dot(q, ld), lamp = max(key, .5 * sky);
    // the light enters on the near side, which stays dark, and is gathered into a crescent against the far rim
    float far = pow(sat(-side / max(k, .05)), 2.) * exp(-pow2((k - .70) / .22)), pool = exp(-dot(q + ld * .45, q + ld * .45) * 5.);
    vec3 face = leaf.rgb * (mix(1., .50, smoothstep(-.35, .95, side) * lamp) * (1. - .50 * rim * mix(1., .35, far)) + (.85 * pool + 1.25 * far) * lamp);
    vec3 refl = reflect(-vD.xyz, n), h = normalize(vD.xyz + wKeyDir); float F = pow(1. - sat(dot(n, vD.xyz)), 5.);
    face += roomLight(refl) * (.03 + .55 * F) * sky + wKeyCol * windowShape(refl) * mix(.2, 1.5, key);
    vec2 to = d - vec2(dot(h, wRight), dot(h, wUp)) * vA.x * .85;                          // a flash is one point of light on it, where the window would be
    face += wKeyCol * vC.rgb * 5. * exp(-dot(to, to) / pow2(max(1., vA.x * .10)));
    c = mix(c, face, vB.z);
  }
  c += wKeyCol * vC.rgb * (1.2 + 3. * exp(-r * r * .9)) * (1. - vB.z);
  float a = cover * mix(.80, 1., vB.z) * smoothstep(.2, .8, here.a);
  if (vF.z > 0.) {
    // what lies round it on the leaf
    float on = vF.z * vA.y * bare * smoothstep(.02, .006, away) * smoothstep(.5, .9, here.a), k = r / vA.x, slant = length(vF.xy);
    vec2 e = q - vF.xy * .9, f = q - vF.xy * 1.15 - vF.xy / max(slant, .2) * .72;
    float shade = .50 * vF.w * smoothstep(1.25, .45, length(e)) + mix(.12, .26, vF.w) * smoothstep(1.45, .95, k), pool = vF.w * exp(-dot(f, f) * 3.2);
    float gain = (1. - shade * (1. - .7 * pool)) * (1. + (1.5 - .8 * min(max(here.r, max(here.g, here.b)), 1.)) * pool) - 1., m = sat(abs(gain) * 2.2) * on * (1. - a);
    if (m + a < .004) discard;
    c = (c * a + here.rgb * (1. + gain / max(sat(abs(gain) * 2.2), .01)) * m) / (a + m); a += m;
  } else if (a < .004) discard;
  put(c, a, vD.w);
}`;

// ------------------------------------------------------------------------------------------------ 4. glints

const GLINT_VS = /* glsl */`
uniform int wFirst; uniform float wBlur, wGain;
flat out vec4 vA; flat out vec3 vC;
${CAP}
void main() {
  gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 1.;
  Seat s = seatOf(gl_VertexID + wFirst);
  if (s.R <= 0. || s.key < .05) return;
  vec3 V = normalize(wEye - s.P);
  if (dot(s.N, V) < .05 && s.hang < .3) return;
  vec3 f = flashOf(s.N, s.T, V, s.rnd) * s.key;
  float m = max(f.r, max(f.g, f.b));
  if (m < .10) return;
  float dist = length(s.P - wEye), px = s.R * footOf(s.stand) / (dist * wPixel);
  vec4 c = wVP * vec4(s.P + s.N * s.R * .9, 1.);
  // hidden behind another leaf: a few looks around the spot, so it fades instead of blinking
  float seen = 0.; vec2 at = c.xy / c.w * .5 + .5;
  for (int i = 0; i < 4; i++) { vec2 o = vec2(i & 1, i >> 1) * 2. - 1.; seen += .25 * smoothstep(-.02, -.006, sceneDepth(at + o * 1.5 / wSize) - (dist - s.R)); }
  float soft = blurOf(dist);                                     // out of focus it is a disc already, no star
  m *= seen / (1. + soft * soft * .5) * smoothstep(90., 22., px);   // a drop this large shows the window itself, a star on top would drown it
  if (m < .06) return;
  float tiny = smoothstep(.15, .9, px), reach = (2.8 + 4.2 * sqrt(min(px, 24.))) * (.55 + .75 * min(m, 1.6));
  reach = min(reach, 26.);
  vA = vec4(reach, min(m, 1.8) * mix(.35, 1., tiny) * wGain, cos(.35 + s.rnd * .5), sin(.35 + s.rnd * .5));
  vC = mix(vec3(1.), f / max(max(f.r, f.g), max(f.b, 1e-4)), .55);
  gl_PointSize = reach * 2. + 2.;
  gl_Position = c;
}`;
const GLINT_FS = /* glsl */`
flat in vec4 vA; flat in vec3 vC;
out vec4 oC;
void main() {
  vec2 d = (gl_PointCoord - .5) * 2.; float r = length(d) * (1. + 1. / vA.x);
  if (r >= 1.) discard;
  vec2 q = abs(vec2(d.x * vA.z - d.y * vA.w, d.x * vA.w + d.y * vA.z)) * vA.x;     // in pixels
  float px = length(d) * vA.x, fade = (1. - r) * (1. - r);
  float core = exp(-px * px * .75), halo = exp(-px * 7. / vA.x) * .16;
  float rays = exp(-q.x * 1.25) * exp(-q.y * 4.2 / vA.x) + exp(-q.y * 1.25) * exp(-q.x * 4.2 / vA.x);
  vec3 tint = mix(vec3(1.), vC, smoothstep(.0, .5, r));
  vec3 c = mix(vec3(1.), min(wKeyCol / max(wKeyCol.r, max(wKeyCol.g, wKeyCol.b)), 1.), .55) * tint * (core * .9 + (halo + rays * .60) * fade) * vA.y;
  oC = vec4(c, 0.);                                             // pure added light: works over glass, on any wallpaper
}`;

// ------------------------------------------------------------------------------------------------ the class

/** A disc of rings, finer toward the rim where the skin curves away. */
function disc(rings, around) {
  const q = [0, 0], idx = [];
  for (let j = 1; j <= rings; j++) {
    const k = Math.pow(j / rings, 0.86);
    for (let i = 0; i < around; i++) { const a = (i + (j % 2) * 0.5) / around * Math.PI * 2; q.push(Math.cos(a) * k, Math.sin(a) * k); }
  }
  const at = (j, i) => j === 0 ? 0 : 1 + (j - 1) * around + ((i % around) + around) % around;
  for (let i = 0; i < around; i++) idx.push(0, at(1, i), at(1, i + 1));
  for (let j = 1; j < rings; j++) for (let i = 0; i < around; i++) {
    const s = j % 2;                                       // rows are staggered by half a step
    const a = at(j, i), b = at(j, i + 1), c = at(j + 1, i + s), d = at(j + 1, i + 1 + s);
    idx.push(a, c, b);
    idx.push(...(s ? [c, d, b] : [b, c, d]));
  }
  return { q: new Float32Array(q), idx: new Uint16Array(idx) };
}

/** The programs, shared by every plant. kind: 'desk' for a finished 8 bit picture, 'close' for light and depth. */
function programsOf(g, host, kind) {
  const shared = host.shared ||= {};
  if (shared[kind]) return shared[kind];
  const def = kind === 'desk' ? '#define DESK\n' : '', lit = WATER_LIGHT + SCENE + SEATS;
  const read = def + HEAD + WATER_LIGHT, look = def + HEAD + withDistance(host.look) + lit;
  const out = def + '#define FRAGMENT\n' + HEAD + withDistance(host.picture) + lit;
  shared.seat ||= host.surfaces.map((s, i) => g.program('seat' + i, HEAD + s + host.light + SEAT_VS, HEAD + SEAT_FS));
  return shared[kind] = {
    seat: shared.seat,
    film: g.program('film', read + SEATS + FILM_VS, out + FILM_FS),
    foot: g.program('foot', read + SEATS + CAP + FOOT_VS, out + FOOT_FS),
    drop: g.program('drop', read + SEATS + DROP_VS, out + DROP_FS),
    speck: g.program('speck', look + SPECK_VS, out + SPECK_FS),
    glint: g.program('glint', look + GLINT_VS, '#define FRAGMENT\n' + HEAD + WATER_LIGHT + GLINT_FS),
  };
}
/** Call once when the stage starts, so the first spray does not have to wait for the compiler (it works beside us, about 3 s). */
export function prepareWater(renderer, host) { const g = new Glue(renderer); programsOf(g, host, 'desk'); programsOf(g, host, 'close'); }

export class Beads {
  /**
   * renderer: THREE.WebGLRenderer. host: how to talk to the rest of the stage, see stageHost().
   */
  constructor(renderer, host) {
    const g = this.g = new Glue(renderer), gl = this.gl = g.gl;
    this.host = host;
    this.shared = host.shared ||= {};
    // seats, for drops with the points of films after them, and for the mist
    this.seats = this._seatTarget(ROWS); this.fineSeats = this._seatTarget(FINE_ROWS);
    this.data = new Float32Array((MAX + TRAIL) * 8); this.fineData = new Float32Array(FINE * 8);
    this.buf = g.buffer(this.data.byteLength, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);
    this.fineBuf = g.buffer(this.fineData.byteLength, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);
    this.vSeat = g.vao([[0, this.buf, 4, 8, 0], [1, this.buf, 4, 8, 4]]);
    this.vFine = g.vao([[0, this.fineBuf, 4, 8, 0], [1, this.fineBuf, 4, 8, 4]]);
    this.vNone = gl.createVertexArray();
    // meshes
    this.mesh = this.shared.mesh ||= MESHES.map(([a, b]) => {
      const d = disc(a, b);
      return { vao: g.vao([[0, g.buffer(d.q), 2]], g.buffer(d.idx, gl.ELEMENT_ARRAY_BUFFER)), count: d.idx.length };
    });
    this.quad = this.shared.quad ||= g.vao([[0, g.buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])), 2]]);
    this.filmData = new Float32Array(TRAIL * 4);
    this.filmBuf = g.buffer(this.filmData.byteLength, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);
    this.vFilm = g.vao([[0, g.buffer(new Float32Array([0, -1, 1, -1, 0, 1, 1, 1])), 2], [1, this.filmBuf, 4, 4, 0, 1]]);
    // wetness of each organ row, for the leaf and petal programs: 64 a row like the organ texture
    this.wet = new THREE.DataTexture(new Uint8Array(64), 64, 1, THREE.RedFormat, THREE.UnsignedByteType);
    this.wet.needsUpdate = true;
    this.n = this.nBig = this.nFine = this.nFilm = 0; this.now = 0;
    this.first = new Int32Array(STEPS);                    // how many drops there are down to each step of size
    this.keys = new Float32Array(MAX * 2); this.places = null; this.pending = null;
  }

  /** The wall of its pot (Wall in spray.js). */
  setWall(wall) {
    if (!wall || wall === this.wall) return;
    this.wall = wall; this.wallMap?.dispose();
    const t = this.wallMap = new THREE.DataTexture(Uint16Array.from(wall.map, THREE.DataUtils.toHalfFloat), wall.constructor.W, wall.constructor.H, THREE.RedFormat, THREE.HalfFloatType);
    t.wrapS = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; this.wallAt = [wall.top, wall.tall, wall.shine, 1];
  }

  _seatTarget(rows) {
    const g = this.g, gl = this.gl;
    const tex = [0, 1, 2, 3].map(() => g.texture(COLS, rows, gl.RGBA32F, false));
    return { rows, tex, fb: g.framebuffer(tex), uniforms: Object.fromEntries(tex.map((t, i) => ['wSeat' + i, t])) };
  }

  /**
   * Takes the water of one plant to the card. slotOf(organ) gives that organ's row in the organ texture, or -1 when it is not drawn.
   * Call when water.dirty, or when the plant was rebuilt (then pass moved = true). rows: how many organ rows there are.
   */
  update(water, slotOf, rows = 0, moved = false) {
    const gl = this.gl, a = water.a, d = this.data, K = this.keys;
    let n = 0;
    this.now = water.t;
    const rowOf = face => { if (face === POT) return this.wall ? POT_ROW : -1; const s = slotOf(organOf(face)); return s >= 0 ? s + face % 1 : -1; };
    const put = i => {
      const o = i * STRIDE, s = rowOf(a[o]), k = n * 8;
      if (s < 0) return;
      d[k] = s; d[k + 1] = a[o + 1]; d[k + 2] = a[o + 2]; d[k + 3] = a[o + 3]; d[k + 4] = a[o + 4]; d[k + 5] = a[o + 5]; d[k + 6] = a[o + 6]; d[k + 7] = a[o + 7];
      K[n * 2] = a[o]; K[n * 2 + 1] = a[o + 5]; n++;
    };
    // the fattest first, in steps of size, so each mesh is only asked for the drops that can be large enough for it
    const first = this.first.fill(0), binOf = i => STEPS - 1 - Math.min(STEPS - 1, Math.floor(a[i * STRIDE + 3] * (a[i * STRIDE + 7] > 0 ? HANGING : 1) / STEP));
    const start = this._start ||= new Int32Array(STEPS), order = this._order ||= new Int32Array(MAX);
    start.fill(0);
    for (let i = 0; i < water.n; i++) if (rowOf(a[i * STRIDE]) >= 0) first[binOf(i)]++;
    for (let b = 0, sum = 0; b < STEPS; b++) { start[b] = sum; sum += first[b]; first[b] = sum; }
    for (let i = 0; i < water.n; i++) if (rowOf(a[i * STRIDE]) >= 0) order[start[binOf(i)]++] = i;
    for (let k = 0; k < first[STEPS - 1]; k++) put(order[k]);
    this.n = n; this.nBig = this._above(BIG); this.ripe = water.ripe;
    this._films(water, rowOf);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, (this.nFilm ? MAX + TRAIL : n) * 8);
    this._mist(water, rowOf, moved);
    this._wetness(water, slotOf, rows);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    water.dirty = false;
    this._fetchPlaces();
  }

  /** How many of the drops, from the first, may have a radius above r. */
  _above(r) { return this.first[STEPS - 1 - Math.max(0, Math.min(STEPS - 1, Math.floor(r / STEP)))]; }

  _films(water, rowOf) {
    const t = water.trail, d = this.data, f = this.filmData;
    const next = this._next ||= new Int32Array(TRAIL);
    let live = 0, m = 0;
    next.fill(-1);
    for (let k = 0; k < TRAIL; k++) {
      const o = k * TRAIL_STRIDE, q = (MAX + k) * 8, s = t[o + 3] > 0 ? rowOf(t[o]) : -1;
      d[q] = s; d[q + 1] = t[o + 1]; d[q + 2] = t[o + 2]; d[q + 3] = s >= 0 ? t[o + 3] : 0; d[q + 4] = t[o + 4]; d[q + 5] = -1; d[q + 6] = 0; d[q + 7] = 0;
      if (s >= 0) { live++; if (t[o + 5] >= 0) next[t[o + 5]] = k; }
    }
    if (live) for (let k = 0; k < TRAIL; k++) {
      const p = t[k * TRAIL_STRIDE + 5];
      if (p < 0 || !(d[(MAX + k) * 8 + 3] > 0) || !(d[(MAX + p) * 8 + 3] > 0)) continue;
      const before = t[p * TRAIL_STRIDE + 5];
      f[m * 4] = before < 0 ? -1 : MAX + before; f[m * 4 + 1] = MAX + p; f[m * 4 + 2] = MAX + k; f[m * 4 + 3] = next[k] < 0 ? -1 : MAX + next[k]; m++;
    }
    this.nFilm = m;
    if (m) { const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.filmBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, f, 0, m * 4); }
  }

  _mist(water, rowOf, moved) {
    const gl = this.gl, f = water.fine, d = this.fineData;
    let from = moved ? 0 : water.fineFrom, to = moved ? water.nFine : Math.min(water.fineTo, water.nFine);
    for (let k = from; k < to; k++) {
      const o = k * FINE_STRIDE, q = k * 8, s = rowOf(f[o]);
      d[q] = s; d[q + 1] = f[o + 1]; d[q + 2] = f[o + 2]; d[q + 3] = f[o + 3]; d[q + 4] = f[o + 4]; d[q + 5] = f[o + 5]; d[q + 6] = d[q + 7] = 0;
    }
    if (to > from) this.fresh = true;                      // new or renumbered grains: all of them must be placed at once
    if (to > from) { gl.bindBuffer(gl.ARRAY_BUFFER, this.fineBuf); gl.bufferSubData(gl.ARRAY_BUFFER, from * 32, d, from * 8, (to - from) * 8); }
    water.fineFrom = water.fineTo = 0;
    this.nFine = water.nFine;
  }

  _wetness(water, slotOf, rows) {
    const h = Math.max(1, Math.ceil(rows / 64)), img = this.wet.image;
    if (img.height < h) { this.wet.dispose(); this.wet.image = { data: new Uint8Array(64 * h), width: 64, height: h }; this.wet.needsUpdate = true; }
    if (!water.wet.size && !this._anyWet) return;
    const w = this.wet.image.data;
    w.fill(0);
    for (const [face, x] of water.wet) { const s = slotOf(organOf(face)); if (s >= 0 && s < w.length) w[s] = Math.max(w[s], Math.round(x * 255)); }
    this._anyWet = water.wet.size > 0; this.wet.needsUpdate = true;
  }

  /** Where drop (face, random) really is on the moving plant, as of a frame or two ago: { x, y, z } or null. Known for hanging drops. */
  placeOf(organ, random) {
    const p = this.places;
    if (!p) return null;
    for (let i = 0; i < p.n; i++) if (p.keys[i * 2] === organ && p.keys[i * 2 + 1] === random) return { x: p.xyz[i * 4], y: p.xyz[i * 4 + 1], z: p.xyz[i * 4 + 2] };
    return null;
  }
  _askPlaces() {
    const gl = this.gl;
    if (this.pending || !this.ripe || !this.nBig) return;
    const rows = Math.ceil(this.nBig / COLS), size = rows * COLS * 16;
    this.pbo ||= gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, size, gl.STREAM_READ);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, COLS, rows, gl.RGBA, gl.FLOAT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.pending = { sync: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), keys: this.keys.slice(0, this.nBig * 2), n: this.nBig, size };
  }
  _fetchPlaces() {
    const gl = this.gl, p = this.pending;
    if (!p) return;
    const s = gl.clientWaitSync(p.sync, 0, 0);
    if (s === gl.TIMEOUT_EXPIRED) return;
    gl.deleteSync(p.sync); this.pending = null;
    const xyz = new Float32Array(p.size / 4);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, xyz);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.places = { keys: p.keys, n: p.n, xyz };
  }

  _dropPicture() {
    const p = this.pic, gl = this.gl; if (!p) return;
    p.copies.forEach(t => gl.deleteTexture(t)); gl.deleteRenderbuffer(p.depth);
    for (const f of [...p.mine, ...p.each, p.all]) if (f) gl.deleteFramebuffer(f);
    this.pic = null;
  }
  /** Give everything back to the card. The programs stay, other plants use them. */
  free() {
    const gl = this.gl;
    this._dropPicture(); this.wet.dispose(); this.wallMap?.dispose(); this.last = null;
    for (const s of [this.seats, this.fineSeats]) { s.tex.forEach(t => gl.deleteTexture(t)); gl.deleteFramebuffer(s.fb); }
    for (const b of [this.buf, this.fineBuf, this.filmBuf, this.pbo]) if (b) gl.deleteBuffer(b);
    for (const v of [this.vSeat, this.vFine, this.vNone, this.vFilm]) gl.deleteVertexArray(v);
  }

  /** Our copy of the finished picture, and a way to draw into its smooth (resolved) textures. */
  _picture(target) {
    const g = this.g, gl = this.gl, { width: w, height: h } = target;
    const own = target.textures.map(t => g.raw(t));
    let p = this.pic;
    if (!p || p.w !== w || p.h !== h || p.copies.length !== own.length) {
      this._dropPicture();
      const depth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      const copies = target.textures.map(t => g.texture(w, h, t.type === THREE.UnsignedByteType ? gl.RGBA8 : t.format === THREE.RedFormat ? gl.R16F : gl.RGBA16F));
      p = this.pic = { w, h, depth, copies, own: [], each: [], all: null, mine: copies.map(t => g.framebuffer([t])) };
    }
    if (own.some((t, i) => t !== p.own[i])) {
      for (const f of [...p.each, p.all]) if (f) gl.deleteFramebuffer(f);
      p.own = own; p.each = own.map(t => g.framebuffer([t])); p.all = g.framebuffer(own, p.depth);
    }
    own.forEach((_, i) => {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, p.each[i]);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, p.mine[i]);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    });
    return p;
  }

  /**
   * Lays the water over a picture that was just drawn.
   * target: the THREE.WebGLRenderTarget (its resolved textures are read and written).
   * view: { vp, eye, fwd, right, up, pixel (size of a pixel at distance 1), light: { keyDir, keyCol, skyTop, skyHor, ground }, near (closest distance to the plant) }
   */
  draw(target, view) {
    if (!this.n && !this.nFine && !this.nFilm) return;
    const g = this.g, gl = this.gl, h = this.host, P = this.P = programsOf(g, h, target.textures.length > 1 ? 'close' : 'desk');
    if (!h.patient && !g.ready(Object.values(P).flat())) return;            // still compiling: the water shows a moment later
    const W = this.waterUniforms(view, target.width, target.height), px = 1 / (Math.max(view.near || 0.05, 0.05) * view.pixel);
    g.begin(); g.replace();
    this._seat(this.seats, this.vSeat, 0, this.nFilm ? MAX + TRAIL : this.n, 0, W);
    // on the desk a speck is a pixel wide: half of the mist finds its place in one frame, half in the next
    const half = this.nFine >> 1, all = target.textures.length > 1 || this.fresh || this.nFine < 1000;
    this.turn = !this.turn; this.fresh = false;
    if (this.nFine) this._seat(this.fineSeats, this.vFine, all || this.turn ? 0 : half, all ? this.nFine : this.turn ? half : this.nFine - half, 1, W);

    const pic = this._picture(target), S = { wScene: pic.copies[h.colour], wDepth: view.depth || pic.copies[h.depth] || target.depthTexture };
    gl.bindFramebuffer(gl.FRAMEBUFFER, pic.all);
    gl.viewport(0, 0, pic.w, pic.h);
    gl.clearDepth(1); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
    const D = [h.uniforms, W, S, this.seats.uniforms], M = [h.uniforms, W, S, this.fineSeats.uniforms];

    // films, shadows and caustics colour the leaf but leave its outline alone: only as much of them as there is leaf in the pixel
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.DST_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    if (this.nFilm) { g.use(P.film, { wLife: 26 }, ...D); gl.bindVertexArray(this.vFilm); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.nFilm); }
    const atLeast = size => this._above(size / (1.75 * px));                   // drops that can look this large, in pixels
    if (atLeast(2.6)) { g.use(P.foot, { wFirst: 0, wBand: [2.6, 1e9] }, ...D); gl.bindVertexArray(this.quad); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, atLeast(2.6)); }

    // the drops
    g.over(); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
    gl.bindVertexArray(this.vNone);
    if (this.nFine) {
      const near = SCATTER * 0.12 * px > 0.7 ? CROWD : 1;           // far away one grain stands for its whole crowd
      g.use(P.speck, { wFirst: 0, wBand: [0, 1e9], wMany: CROWD, wScatter: SCATTER }, ...M);
      gl.drawArraysInstanced(gl.POINTS, 0, this.nFine, near);
    }
    if (this.n) { g.use(P.speck, { wFirst: 0, wBand: [0, 2.4], wMany: 1, wScatter: 0 }, ...D); gl.drawArrays(gl.POINTS, 0, this.n); }
    gl.depthMask(true);
    if (this.n) {
      const bands = [2.4, 6, 16, 45, 110, 1e9];
      this.mesh.forEach((m, k) => this._drops(m, [bands[k], bands[k + 1]], atLeast(bands[k]), D, !k));
    }
    gl.disable(gl.DEPTH_TEST);
    target.textures.forEach((t, i) => { if (t.generateMipmaps) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pic.own[i]); gl.generateMipmap(gl.TEXTURE_2D); } });
    this.last = { D, M };
    g.end();
  }

  _drops(mesh, band, count, dicts, first) {
    const gl = this.gl;
    if (!count) return;
    if (first) this.g.use(this.P.drop, { wFirst: 0, wBand: band }, ...dicts); else this.g.set(this.P.drop, 'wBand', band);
    gl.bindVertexArray(mesh.vao);
    gl.drawElementsInstanced(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0, count);
  }

  _seat(target, vao, first, count, fine, W) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
    gl.viewport(0, 0, COLS, target.rows);
    for (const p of this.wall ? this.P.seat : this.P.seat.slice(0, 2)) {
      this.g.use(p, { wGrid: [COLS, target.rows], wFine: fine, wNow: this.now, wWall: this.wallMap, wWallAt: this.wallAt }, this.host.uniforms, W);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.POINTS, first, count);
    }
    if (!fine) this._askPlaces();
  }

  /**
   * Small soft stars on the drops that flash just now, as pure added light. Call after tone and blur, with the finished picture as
   * output: a THREE render target, or null for the canvas. rect: [x, y, w, h] in it. Uses the seats and depth of the last draw().
   */
  glints(output, view, rect, gain = 1) {
    if (!this.last || (!this.n && !this.nFine)) return;
    const g = this.g, gl = this.gl;
    g.r.setRenderTarget(output);
    g.begin(); g.add();
    gl.viewport(...rect);
    gl.bindVertexArray(this.vNone);
    if (this.n) { g.use(this.P.glint, { wFirst: 0, wBlur: 0, wGain: gain }, ...this.last.D); gl.drawArrays(gl.POINTS, 0, this.n); }
    if (this.nFine) { g.use(this.P.glint, { wFirst: 0, wBlur: 0, wGain: gain * 0.55 }, ...this.last.M); gl.drawArrays(gl.POINTS, 0, this.nFine); }
    g.end();
  }

  waterUniforms(v, w, h) {
    const l = v.light, k = this._unit ||= new THREE.Vector3(), inv = this._inv ||= new THREE.Matrix4();
    if (Array.isArray(l.keyDir)) k.set(...l.keyDir).normalize(); else k.copy(l.keyDir).normalize();
    inv.copy(v.vp).invert();
    return { wInv: inv, wEyeAt: v.eye, wKeyDir: k, wKeyCol: l.keyCol, wSkyTop: l.skyTop, wSkyHor: l.skyHor, wGround: l.ground, wEye: v.eye, wFwd: v.fwd, wRight: v.right, wUp: v.up,
      wPixel: v.pixel, wNow: this.now, wSize: [w, h], wVP: v.vp };
  }
}
