// The pots there is only one of. They are not painted: each has a shader of its own, and two of them answer music.
//
//   ferro      white porcelain, and a ring of ferrofluid that lives on its rim. In silence a row of soft black beads with oil colours running over them.
//              With music it stands up in spikes: every place on the ring listens to its own pitch, and the beat runs round it
//   aurora     dark glass with northern lights inside, that hang in folds and climb with the music
//   earthrise  the moon in unglazed relief, black sky above it, and one small Earth
//   agate      a bowl cut from one stone, polished, with crystals where it was hollow
//
//   ONE[kind] -> { vs, fs }          RING -> { vs, fs }            ringMesh(dress) -> arrays for potGeometry
import { HEAD, LIGHT_VS, LIGHT_FS } from './light.js';
import { MOTION } from './motion.js';
import { POT } from './pot.js';

const NOISE = /* glsl */`
#ifndef sat
#define sat(x) clamp(x, 0., 1.)
#endif
float h31(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
vec3 h33(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); vec2 e = vec2(0., 1.);
  return mix(mix(mix(h31(i), h31(i + e.yxx), f.x), mix(h31(i + e.xyx), h31(i + e.yyx), f.x), f.y), mix(mix(h31(i + e.xxy), h31(i + e.yxy), f.x), mix(h31(i + e.xyy), h31(i + e.yyy), f.x), f.y), f.z); }
float fbm(vec3 p) { return .5 * noise(p) + .25 * noise(p * 2.03 + 7.1) + .125 * noise(p * 4.1 + 3.7) + .0625 * noise(p * 8.3 + 1.3); }
`;
// One surface under one glaze, lit like the other fancy pots. R colour, Ng normal of the body, Nc of the glaze, coat how much of it, rough of the glaze
const BODY = room => /* glsl */`${HEAD}#define PLAIN_WALL
${LIGHT_FS}${MOTION}${room}${NOISE}
uniform vec4 uOne[4];           // 0: metres round, metres up the wall, height of the pot, moisture | 1: top of the foot, neck, soil (y), - | 2: colour inside
in vec3 vP, vN; in vec4 vS, vT;
vec3 g, T, B, V; float vis, open_, z; vec3 sh, seen, key;
void begin() { V = uEye - vP; z = length(V); V /= z; g = normalize(vN); T = normalize(vec3(-vP.z, 0., vP.x)); B = cross(T, g); sh = keyShadow(vP, g, .004, vis); key = uKeyC * sh; open_ = sat(vSkyB.z); }
vec3 skyOn(vec3 N) { vec4 lean = clamp((vec4(N.y, -N.x, N.x, -N.y) + 1.15) / (vec4(g.y, -g.x, g.x, -g.y) + 1.15), .55, 1.6); return skyFrom(vSkyF * lean); }
vec3 matt(vec3 R, vec3 N) { float nl = dot(N, uKeyD), toward = smoothstep(-.7, .9, dot(g, normalize(vec3(uKeyD.x, 0., uKeyD.z)))); seen = skyOn(N); seen += uKeyC * vec3(dot(uGnd, vec3(.33))) * open_ * max(.10 - g.y * .62, 0.) * toward * 1.5;
  return R * (key * max((nl + .06) / 1.06, 0.) + seen + skyOpen(N) * (1. - open_) * R * .55 + uRimC * vSkyB.w * max(dot(N, uRimD), 0.) * .30); }
vec3 gloss(vec3 c, vec3 Nc, float coat, float rough) { float cv = sat(dot(Nc, V)), F = .04 + (.96 - .6 * rough) * pow(1. - max(cv, .06), 5.) * (1. - .8 * rough); vec3 r = reflect(-V, Nc);
  vec3 m = windowIn(r, rough) * vis * smoothstep(-.1, .2, dot(Nc, uKeyD)) + mirror(r, rough) * open_ * open_ * (1. - .5 * rough) + uRimC * vSkyB.w * smoothstep(.75 - .5 * rough, 1., dot(r, uRimD)) * (1. - .6 * rough); return c * (1. - F * coat) + m * F * coat * 1.15; }
vec3 metal(vec3 F0, vec3 N, float rough) { vec3 r = reflect(-V, N); float nl = dot(N, uKeyD); vec3 m = windowIn(r, rough) * vis * smoothstep(-.1, .2, nl) + mirror(r, rough) * mix(.35, 1., open_ * open_) + uRimC * vSkyB.w * smoothstep(.75 - .5 * rough, 1., dot(r, uRimD)) * .8;
  m += (skyOn(N) + key * max(nl, 0.)) * .16 * (.4 + rough * 2.); return tint(m, F0, sat(dot(N, V))); }
#define INSIDE (smoothstep(1.4, 1.9, vS.z) * (1. - smoothstep(2.1, 2.6, vS.z)))
#define UNDER smoothstep(2.1, 2.6, vS.z)
// where the wall turns out into its foot, and a little where it draws in under the rim: there a sharp window would be bent into a torn scrap of light, so the glaze lies softer
#define FLARE (smoothstep(.02, .30, g.y) * mix(.6, 1., smoothstep(.55, .35, vT.x)))
// metres up the wall, 0 on the ground
#define UP (vT.x * uOne[0].y)
const vec3 GOLD = vec3(1., .69, .245);
`;
// What every place on the ring listens to: low notes in front, high ones behind, the same on both sides, so that it stands balanced
const PITCH = /* glsl */`
float pitchAt(float u) { return .04 + .90 * abs(fract(u + .25) * 2. - 1.); }      // the front of the pot lies at u = .25
float loud(float x) { return x / (1. + .55 * x); }
// oil on dark water: teal, violet, rose, gold, and dark between
vec3 oil(float x) { vec3 c = .5 + .5 * cos(6.2832 * (x + vec3(.02, .36, .62))); return c * c * (3. - 2. * c); }
`;

// ---------------------------------------------------------------- ferrofluid
const FLUID = /* glsl */`
#ifndef sat
#define sat(x) clamp(x, 0., 1.)
#endif
uniform vec4 uRing[2];          // 0: radius of the rim's middle line, its height, half the wall, spikes round | 1: size of a spike in metres, highest spike, -, -
${PITCH}
const float LOW = -1.02, HIGH = 2.62;                       // how far the bead reaches down outside and over to the inside, as an angle round the lip
float bead(float f) { return uRing[0].z * (1.16 + .46 * smoothstep(2.3, .1, abs(f - .45))); }
/** Height of the fluid above its bead at u round and row q across. Spikes stand in a net of triangles, four rows of them */
float fluid(float u, float f) {
  float n = uRing[0].w, s = uRing[1].x, across = bead(.6) + .004, k = min(uReact, 1.25), rest = 0., high = 0.; float q = (f + .42) * across / (s * .86), row0 = floor(q + .5);
  // a slow swell goes round it even when all is quiet
  float swell = .5 + .5 * sin(6.2832 * (3. * u) - uClock * .43) * sin(6.2832 * (2. * u) + uClock * .29 + 1.);
  for (int r = -1; r <= 1; r++) {
    float row = row0 + float(r); if (row < -.5 || row > 3.5) continue; float x = u * n - .5 * mod(row, 2.), c0 = floor(x + .5), out_ = row < .5 ? .62 : row > 2.5 ? .55 : 1.;
    for (int c = -1; c <= 1; c++) {
      float id = mod(c0 + float(c), n), at = (id + .5 * mod(row, 2.)) / n, rnd = fract(sin(id * 12.9898 + row * 78.233) * 43758.5453), d = length(vec2((x - c0 - float(c)), (q - row) * .86));
      if (d > 1.) continue;
      float h = 0.; if (k > 0.) { vec4 e = hear(pitchAt(at), .012 * row + .02 * rnd); vec4 lo = hear(.05, abs(fract(at + .25) - .5) * .9); h = k * loud(1.15 * e.x * (.35 + .65 * e.x) + 1.5 * e.z + 1.5 * lo.z * lo.z) * (.72 + .56 * rnd) * out_; h = 1.15 * h / (1. + .35 * h); }
      float sharp = sat(h * 2.2), e = mix(.42, .05, sharp), w = sqrt(d * d + e * e) - e; high += uRing[1].y * h * exp(-w * mix(4.2, 5.4, sharp)) * smoothstep(1., .72, d);
      rest += s * (.055 + .16 * swell * swell) * out_ * exp(-d * d * 7.5) * (1. - .7 * sharp);
    }
  }
  return high + rest;
}
vec3 place(float u, float f) { float a = u * 6.2831853; vec3 o = vec3(cos(a), 0., sin(a)), n = cos(f) * o + sin(f) * vec3(0., 1., 0.); float end = smoothstep(LOW, LOW + .30, f) * smoothstep(HIGH, HIGH - .30, f);
  return o * uRing[0].x + vec3(0., uRing[0].y, 0.) + n * (mix(uRing[0].z * .98, bead(f), sqrt(end)) + fluid(u, f) * end); }
`;
const RING_VS = /* glsl */`${HEAD}${LIGHT_VS}${MOTION}${FLUID}
in vec3 position, normal; in vec4 aS; out vec3 vP; out vec4 vS;
void main() { skyAt(position, normal, .02); float f = mix(LOW, HIGH, aS.y); vP = place(aS.x, f); vS = vec4(aS.x, f, 0., 0.); gl_Position = uVP * vec4(vP, 1.); }
`;
const RING_FS = room => /* glsl */`${HEAD}${LIGHT_FS}${MOTION}${room}${NOISE}${FLUID}
in vec3 vP; in vec4 vS;
void main() {
  vec3 V = uEye - vP; float z = length(V); V /= z; float u = vS.x, f = vS.y, a = u * 6.2831853, mpp = metresPerPixel(vP);
  float eu = max(.0006, mpp * .5) / (6.2832 * uRing[0].x), ef = max(.0006, mpp * .5) / (uRing[0].z * 1.5);
  vec3 N = normalize(cross(place(u, f + ef) - place(u, f - ef), place(u + eu, f) - place(u - eu, f))), o = vec3(cos(a), 0., sin(a)), n0 = cos(f) * o + sin(f) * vec3(0., 1., 0.); if (dot(N, n0) < 0.) N = -N;
  float h = fluid(u, f), tall = sat(h / uRing[1].y), nv = sat(dot(N, V)), vis; vec3 sh = keyShadow(vP + n0 * .004, n0, .006, vis), r = reflect(-V, N); float open = sat(vSkyB.z), crease = mix(.45, 1., smoothstep(0., .35 * uRing[1].x, h));
  // black as ink, and as smooth
  float F = .055 + .945 * pow(1. - max(nv, .04), 5.); float blur = mix(.23, .07, sat(tall * 3.));      // at rest it is a row of soft beads, and no bar of the window is drawn on them
  vec3 room = windowIn(r, blur) * vis * smoothstep(-.1, .2, dot(N, uKeyD)) + mirror(r, blur) * open * open + uRimC * vSkyB.w * smoothstep(.70, 1., dot(r, uRimD));
  vec3 c = vec3(.0035, .0035, .0045) * (uKeyC * sh * max(dot(N, uKeyD), 0.) + skyFrom(vSkyF)) + room * F * crease * 1.25;
  // the film on it: colours that lie in the turning edges and drift round the ring
  float t = uClock, flow = noise(vec3(cos(a), sin(a), 0.) * 2.6 + vec3(t * .06, -t * .05, t * .04)), x = nv * .95 + 2. * u + flow * 1.1 + .22 * sin(6.2832 * u * 2. - t * .21) - .035 * t * 0.;
  vec3 film = oil(x); float edge = pow(1. - nv, 2.4), broad = dot(skyFrom(vSkyF), vec3(.33)) * .9 + .30 * dot(uKeyC, vec3(.33)) * vis * sat(dot(N, uKeyD) * .6 + .5);
  c += film * (edge * broad * .85 + room * .42 * smoothstep(.98, .25, nv)) * crease;
  // music lights it from below: out of the hollows between the spikes, and at their points
  float k = min(uReact, 1.25); if (k > 0.) { vec4 e = hear(pitchAt(u), .02), lo = hear(.05, abs(fract(u + .25) - .5) * .9); float l = k * loud(1.4 * e.y + 1.8 * e.z + 1.5 * lo.z), foot = exp(-h / (uRing[1].y * .10 + .0008)) * smoothstep(LOW + .1, LOW + .6, f), tip = smoothstep(.35, .95, tall) * pow(nv, 2.);
    vec3 own = oil(u * 2. + flow * .8 + .08 * t); vec3 lit = own * l * (.95 * edge * (.5 + tall) + .42 * foot * foot + .55 * tip * tip * e.z) + own * pow(sat(dot(r, normalize(uKeyD + vec3(0., .4, 0.)))), 60.) * l * 1.1; lit /= 1. + .5 * max(lit.r, max(lit.g, lit.b)); c += lit; sEmit += lit * (.45 + 1.1 * uWild.x); }
  emit(c, z);
}`;
const FERRO_FS = room => /* glsl */`${BODY(room)}${PITCH}
uniform vec4 uRing[2];
void main() {
  begin(); float up = UP, S = uOne[0].y, u = vS.x, a = u * 6.2831853, under = UNDER, ins = INSIDE;
  // porcelain without a glaze outside, as smooth as an egg, and one thin line of dark metal where the wall meets the foot
  vec3 R = mix(vec3(.80, .785, .755), uOne[2].rgb, ins); R *= 1. - .3 * ins * uOne[0].w; float px = max(fwidth(up), 1e-6), wide = max(.0015, px * .6), line = min(1., .00225 / wide) * (1. - smoothstep(wide - .5 * px, wide + .5 * px, abs(up - uOne[1].x * 1.02))) * (1. - under) * (1. - ins);
  // the fluid lies on the lip: it darkens what is next to it
  float below = max(uRing[0].y - vP.y, 0.), near = exp(-below / (uRing[0].z * 1.9)); vec3 c = matt(R, g) * mix(1., .30, near * (1. - ins)); c = gloss(c, g, .35, .42); c = mix(c, metal(vec3(.46, .45, .47), g, .24), line);
  if (uReact > 0.) { float k = min(uReact, 1.25); vec4 e = hear(pitchAt(u), .03), lo = hear(.05, abs(fract(u + .25) - .5) * .9); float t = uClock, flow = noise(vec3(cos(a), sin(a), 0.) * 2.6 + vec3(t * .06, -t * .05, t * .04)), l = k * loud(1.4 * e.y + 1.8 * e.z + 1.5 * lo.z);
    // light spreads as it falls: close under the ring it has the colour of the place above it, further down that of a whole stretch
    vec3 wide = vec3(0.); for (int i = -2; i < 3; i++) wide += oil(u * 2. + flow * .8 + .08 * t + .1 * float(i)) * .2;
    vec3 lit = (oil(u * 2. + flow * .8 + .08 * t) * exp(-below / .026) * .55 + wide * exp(-below / .06) * .20) * l * (1. - ins) * R; c += lit; sEmit += lit * .5; }
  emit(c, z);
}`;

// ---------------------------------------------------------------- northern lights
const AURORA_FS = room => /* glsl */`${BODY(room)}${PITCH}
vec4 low;      // the low notes as the hem of every curtain hears them
/** One curtain at depth l behind the glass. a: where round the pot, v: how far up it 0..1. Returns its light */
vec3 curtain(float a, float v, float l, float t) {
  vec2 o = vec2(cos(a), sin(a)); float s = l * 2.37, u = a / 6.2831853;
  float fold = noise(vec3(o * 1.5 + s, t * .045 + s)), wave = noise(vec3(o * 3.4 - s, t * .10 + s * 3.));      // where it hangs
  float hp = pitchAt(fract(u + .13 * l)), k = min(uReact, 1.25); vec4 e = k > 0. ? hear(hp * .8, .03 * l + .04) : vec4(0.);
  // the hem moves as one piece: if it heard the beat later the higher it hangs, the beat would cut it in two on its way up
  float y0 = .10 + .085 * l + .30 * (fold - .30) + .13 * (wave - .5) - .05 * low.z * k, up_ = sat(k * (e.z * 1.5 + low.z)); y0 = .5 * (y0 + .15 + sqrt((y0 - .15) * (y0 - .15) + .0016)); float y = v - y0; if (y < -.10) return vec3(0.);      // none hangs down to the foot
  // but its light climbs with the beat
  vec4 lo = vec4(0.); if (k > 0.) { e = hear(hp * .8, .03 * l + .22 * v); lo = hear(.05, .02 + .5 * v); }
  float dense = pow(noise(vec3(o * (2.2 + l * .7) + 9. + s, t * .06)), 2. + 1.4 * uWild.x) * 2.6;
  // rays: fine upright lines that wander through it
  float w = fold * 7. + wave * 3.; float ray = .35 + .65 * pow(noise(vec3(o * 19. + s, w * .5 + t * .25)), 1.6) * 1.9 + .55 * pow(noise(vec3(o * 47. + s, w + t * .6)), 3.);
  float tall = (.12 + .13 * fold) * (1. + k * (1.1 * e.y + 1.3 * e.z + .8 * lo.z)), body = smoothstep(-.012 - .06 * up_, .012 + .02 * l + .03 * up_, y) * exp(-max(y, 0.) / tall), hem = exp(-pow((y - .012) / mix(.018, .032, up_), 2.));
  float q = sat(y / (tall * 3.)); vec3 c = mix(vec3(.05, .95, .42), vec3(.06, .62, .78), smoothstep(.02, .30, q)); c = mix(c, vec3(.46, .20, .98), smoothstep(.18, .62, q)); c = mix(c, vec3(.95, .16, .52), smoothstep(.55, 1., q) * .8);
  c = mix(c, mix(vec3(.55, 1., .62), vec3(1., .32, .62), up_), hem * mix(.65, .35, up_));
  return c * dense * ray * (body + .5 * hem * body) * (1. + k * (1.7 * e.y + 3.2 * e.z + 1.2 * lo.z));
}
void main() {
  begin(); float up = UP, S = uOne[0].y, u = vS.x, a = u * 6.2831853, under = UNDER, ins = INSIDE, v = up / S, t = uClock, nv = sat(dot(g, V));
  float rim = smoothstep(uOne[1].y + .0100, uOne[1].y + .0114, up) * (vT.x > 1. ? 1. - ins : 1.) * (1. - under), foot = (1. - smoothstep(uOne[1].x * .30, uOne[1].x * .30 + .0012, up)) * (1. - under);
  vec3 c = vec3(.004, .006, .012);
  if (ins < .99 && rim + foot < 1.) {
    // look through the glass, bent as glass bends it
    vec3 d = refract(-V, g, 1. / 1.46); vec3 q = vec3(dot(d, T), dot(d, B), -dot(d, g)); vec3 light = vec3(0.); low = uReact > 0. ? hear(.05, .04) : vec4(0.); vec2 lens = vec2(q.x, clamp(q.y / q.z, -.6, .6) * q.z * smoothstep(.10, .42, v)) / q.z;      // where the wall turns out into the foot it would show everything twice
    // a night sky at the back of it, with stars
    { vec2 at = vec2(a - lens.x * .075 / length(vP.xz), v + lens.y * .075 / S); float lift = sat(at.y); c += mix(vec3(.006, .014, .030), vec3(.004, .004, .014), lift) * 1.2;
      vec2 cell = vec2(at.x / 6.2831853 * 90., at.y * S / uOne[0].x * 90.), i = floor(cell), f = fract(cell); vec3 r = h33(vec3(mod(i.x, 90.), i.y, 3.)); float far_ = smoothstep(.93, .86, v); // a star is round on the screen, whatever the glass does to the sky
      vec2 o = f - .12 - .76 * r.xy, X = dFdx(cell), Y = dFdy(cell); float det = X.x * Y.y - X.y * Y.x, big = pow(sat((r.z - .80) / .2), 3.), px = metresPerPixel(vP), size = max((.00045 + .00095 * big) / px, .7); o = vec2(o.x * Y.y - o.y * Y.x, o.y * X.x - o.x * X.y) / (abs(det) < 1e-9 ? 1e-9 : det);
      float star = far_ * step(.80, r.z) * exp(-dot(o, o) / (size * size)) * min(1., (.0010 + .0060 * big) * pow(uOne[0].x / 90. / px, 2.) / (size * size)) * smoothstep(.12, .40, nv);
      float k = min(uReact, 1.); star *= .7 + .3 * sin(t * (1. + 2. * r.x) + r.y * 6.28) + (k > 0. ? 3. * k * hear(.7 + .3 * r.y, .02).z : 0.); light += mix(vec3(.8, .88, 1.), vec3(1., .86, .7), r.y) * star * .9; }
    for (int i = 4; i >= 0; i--) { float l = float(i), deep = .010 + .015 * l; vec2 at = vec2(a - lens.x * deep / length(vP.xz), v + lens.y * deep / S); light += curtain(at.x, at.y, l, t) * (1. - .13 * l) * .40; }
    // the glass darkens toward its edges, where one looks through more of it
    light *= mix(.55, 1., smoothstep(.05, .55, nv)) * smoothstep(1.02, .86, v) * smoothstep(-.02, .10, v); light *= 1. / (1. + (.28 + .28 * uWild.x) * max(light.r, max(light.g, light.b)));
    float hush = mix(.62, 1.35, sat(1. - dot(uSkyT, vec3(.4)))); c += light * hush; sEmit += light * (.30 + .30 * min(uReact, 1.) + .28 * uWild.x);
    c = gloss(c, g, 1., mix(.03, .42, FLARE)); }
  if (ins > 0.) c = mix(c, gloss(matt(uOne[2].rgb * (1. - .3 * uOne[0].w), g), g, .8, .08), ins);
  float m = max(rim, foot); if (m > 0.) c = mix(c, metal(vec3(.90, .90, .93), g, .17), m); if (under > 0.) c = mix(c, matt(vec3(.02), g), under);
  emit(c, z);
}`;

// ---------------------------------------------------------------- earthrise
const MOON_FS = room => /* glsl */`${BODY(room)}
/** The moon's ground at a place u round and up metres up, r0 from the middle: which way it leans, round and up, and in z how high it lies, in metres */
vec3 craters(float u, float up, float r0, float size, float have, float mpp) { float n = floor(6.2831853 * uOne[0].x * .159 / size + .5); vec2 at = vec2(u * n, up / size), i = floor(at); vec3 h = vec3(0.);
  for (int k = 0; k < 9; k++) { vec2 c = i + vec2(k % 3 - 1, k / 3 - 1); vec3 r = h33(vec3(mod(c.x, n) + 3., c.y + 7., size * 777.)); if (r.z > have) continue; float R = size * (.15 + .30 * fract(r.z * 91.7) * fract(r.x * 37.3)); vec2 o = (at - (c + .5 + (r.xy - .5) * .7)) * vec2(6.2831853 * r0 / n, size); float l = length(o), d = l / R; if (d > 1.9) continue;
    float e = (d - 1.) / .22, lip = .10 * exp(-e * e), t = sat((1.9 - d) / .9), d2 = d * d, w = max(.09, mpp / R), in_ = smoothstep(1. + w, 1. - w, d);      // age has rounded every rim
    h += vec3(o / max(l, 1e-5) * (mix(-.2333 * t * (1. - t), .24 * (2. * d2 * d + 1.5 * d), in_) - lip * 2. * e / .22), R * (mix(.035 * t * t * (3. - 2. * t), .24 * (d2 * d2 * .5 + d2 * .75 - 1.) + .06, in_) + lip)); }
  return h; }
float dust(vec3 p) { return .0034 * fbm(p * 22.) + .00022 * noise(p * 170.) + .00007 * noise(p * 800.); }
float ridgeAt(float a) { vec3 o = vec3(cos(a), 0., sin(a)); return .335 + .040 * (noise(o * 1.7 + 4.) - .5) * 2. + .022 * (noise(o * 5.3) - .5) + .0085 * (noise(o * 17.) - .5) + .004 * (noise(o * 46.) - .5); }
void main() {
  begin(); float up = UP, S = uOne[0].y, u = vS.x, a = u * 6.2831853, under = UNDER, ins = INSIDE, v = up / S, r0 = length(vP.xz), t = uClock, mpp = metresPerPixel(vP);
  float rim = smoothstep(uOne[1].y + .0100, uOne[1].y + .0114, up) * (1. - ins) * (1. - under), hz = (ridgeAt(a) - v) * S, land = smoothstep(-.0004, .0004, hz + mpp * .3) * (1. - ins) * (1. - under); vec3 c = vec3(0.);
  if (land < 1.) {
    // the sky is a black glaze with a breath of blue in it, and the ground stands a little proud of it
    vec3 R = mix(vec3(.0045, .0050, .0075), uOne[2].rgb, ins) * (1. - .3 * ins * uOne[0].w); float shade_ = 1. - .5 * exp(-max(-hz, 0.) / .004) * (1. - ins); vec3 N = g; 
    c = matt(R, N);
    // Earth. It hangs over the front of the pot, a little to the right, lit from above like that morning
    vec2 e = vec2((u - .205) * uOne[0].x, up - S * .690); float Re = min(.034, S * .088), d = length(e) / Re; vec3 earth = vec3(0.); float disc = 1. - smoothstep(1. - max(mpp / Re, .02), 1. + max(mpp / Re, .02), d);
    if (d < 1.7 && ins < .5) {
      vec3 n = vec3(e / Re, sqrt(max(0., 1. - d * d))), sun = normalize(vec3(.42, .80, -.10)); vec3 q = n; q.xy = mat2(.92, -.39, .39, .92) * q.xy; float day = smoothstep(-.10, .22, dot(n, sun)); q.xz = mat2(cos(t * .008), -sin(t * .008), sin(t * .008), cos(t * .008)) * q.xz;
      float ground_ = smoothstep(.50, .56, fbm(q * 2.1 + 11.)), cl = fbm(q * vec3(2.6, 5.2, 2.6) + 1.6 * vec3(fbm(q * 3. + 4.), fbm(q * 3. + 8.), 0.)), cloud = smoothstep(.44, .62, cl); cloud = max(cloud, smoothstep(.72, .92, abs(q.y)));
      earth = mix(vec3(.010, .075, .30), vec3(.030, .24, .52), pow(1. - n.z, 1.5)); earth = mix(earth, mix(vec3(.20, .16, .07), vec3(.09, .16, .06), noise(q * 5.)), ground_ * .75); earth = mix(earth, vec3(.86, .90, .95), cloud * .92); earth *= day; earth += vec3(.10, .30, .85) * pow(1. - n.z, 3.) * smoothstep(-.35, .5, dot(n, sun)) * .8;
      float air = exp(-max(d - 1., 0.) * 7.) * (1. - disc) * smoothstep(-.4, .7, dot(e / max(length(e), 1e-4), normalize(sun.xy))); vec3 bright = dot(uKeyC, vec3(.20)) * vec3(1.) + dot(uSkyT, vec3(.20)); c = mix(c, earth * (.9 + bright * .9), disc) + vec3(.10, .30, .80) * air * .09 * (.6 + bright); sEmit += earth * disc * .06; }
    c *= shade_; c = gloss(c, N, 1., .035); }
  if (land > 0.) {
    float e = max(.0008, mpp * .8); vec3 p = vec3(cos(a), 0., sin(a)) * r0 + vec3(0., vP.y, 0.); vec3 q = craters(u, up, r0, .078, .62, mpp) + craters(u, up, r0, .041, .62, mpp) + craters(u, up, r0, .0195, .60, mpp) + craters(u, up, r0, .0092, .52, mpp) * sat(1.5 - mpp * 500.); float d0 = dust(p), h = q.z + d0, hx = q.x + (dust(p + T * e) - d0) / e, hy = q.y + (dust(p + B * e) - d0) / e, brink = exp(-hz / .0045); 
    vec3 N = normalize(g - T * hx * .95 - B * hy * .95 + B * brink * .9); float hollow = sat(.5 + h * 90.), tone = fbm(p * 9. + 2.); vec3 R = mix(vec3(.20, .195, .19), vec3(.36, .35, .335), sat(tone * 1.15)) * mix(.72, 1.10, hollow); R *= mix(1., .82, smoothstep(.5, .62, fbm(p * 5.)));
    // light over the ground is low, so that every crater shows
    vec3 m = matt(R, N) + R * key * .25 * max(0., dot(N, normalize(uKeyD - g * .6))); c = mix(c, m, land); }
  if (rim > 0.) c = mix(c, metal(GOLD, g, .18), rim); if (under > 0.) c = mix(c, matt(vec3(.30, .27, .24), g), under);
  emit(c, z);
}`;

// ---------------------------------------------------------------- agate
const AGATE_FS = room => /* glsl */`${BODY(room)}
/** How deep inside a hollow this place lies: the bands follow it. Read from the stone itself, so the pattern runs through wall, foot and rim */
float depthOf(vec3 p) { vec3 w = p + .055 * (vec3(noise(p * 7.), noise(p * 7. + 31.), noise(p * 7. + 57.)) - .5); float d = noise(w * 4.3 + 2.7) * .62 + noise(w * 9.1 + 5.) * .24 + noise(w * 21.) * .055 + noise(w * 55.) * .014; return d; }
void main() {
  begin(); float under = UNDER, ins = INSIDE, up = UP, mpp = metresPerPixel(vP); vec3 p = vP; float d = depthOf(p), fw = max(fwidth(d), 1e-5);
  float rim = smoothstep(uOne[1].y + .0100, uOne[1].y + .0114, up) * (1. - ins) * (1. - under);
  // bands: broad moods of colour, and in them the thin layers that grew one by one
  float x = d * 74., i = floor(x), f = x - i, w = fw * 74.; vec3 r0 = h33(vec3(i, 7., 1.)), r1 = h33(vec3(i + 1., 7., 1.)); float step_ = smoothstep(1. - max(.30, w), 1., f), mood = noise(vec3(d * 13., 1.5, 4.)), t0 = mix(r0.x, r1.x, step_), t1 = mix(r0.y, r1.y, step_);
  vec3 deep = mix(vec3(.004, .040, .062), vec3(.018, .16, .19), t0), pale = mix(vec3(.16, .40, .43), vec3(.74, .80, .79), t0 * t0); vec3 R = mix(deep, pale, smoothstep(.40, .62, mood * .62 + t1 * .40)); R = mix(R, vec3(.40, .175, .060), smoothstep(.80, .97, t1) * smoothstep(.55, .35, mood)); float milk = dot(R, vec3(.4));
  float x2 = d * 330., i2 = floor(x2), w2 = fw * 330., f2 = x2 - i2, see = sat(1.5 - w2 * 1.4); float l0 = h31(vec3(i2, 3., 9.)), l1 = h31(vec3(i2 + 1., 3., 9.)), thin = mix(l0, l1, smoothstep(.35 - w2 * .5, 1., f2)); R *= mix(1., .62 + .76 * thin, see); R = mix(R, vec3(.80, .84, .82), see * smoothstep(.86, .97, thin) * .55); R = mix(R, vec3(.10, .27, .30), sat(w * .5 - .35));
  // the outer stone, brown and grainy, where the bands begin, and the heart: crystals
  float bark = smoothstep(.285, .265, d), heart = smoothstep(.594, .600, d); R = mix(R, mix(vec3(.16, .085, .045), vec3(.30, .19, .11), fbm(p * 40.)), bark); vec3 N = g, Nc = g; float coat = 1.; vec3 extra = vec3(0.);
  if (d > .578) {
    // the last layer before the hollow is clear quartz, and there the stone breaks off
    vec3 dx = dFdx(vP), dy = dFdy(vP), down = cross(dy, g) * dFdx(d) + cross(g, dx) * dFdy(d); float quartz = smoothstep(.579, .590, d) * (1. - heart); down *= sign(dot(cross(dx, dy), g)) / max(length(down), 1e-12); R = mix(R, vec3(.74, .72, .80), quartz * .85);
    N = Nc = normalize(g + down * .85 * smoothstep(.584, .596, d) * (1. - heart));
  }
  if (heart > 0.) {
    // Crystals: each is a point with six sides, and they have grown into one another, so at every place one sees the highest. p in cells of 6 mm
    vec3 q = p * 160., i0 = floor(q), M = g, at = i0; float best = -9., next = -9., face = 0.; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int k = -1; k <= 1; k++) {
      vec3 c = i0 + vec3(x, y, k), r = h33(c), o = q - c - r; vec2 w = vec2(dot(o, T), dot(o, B)); float l = dot(w, w); if (l > 2.6) continue; float s6 = floor((atan(w.y, w.x) + r.x * 6.28) * .95493 + .5), a = s6 * 1.0472 - r.x * 6.28; vec2 n = vec2(cos(a), sin(a)), tilt = (r.yz - .5) * .9;
      float h = r.y * .55 - abs(dot(o, g)) * .8 - 1.25 * dot(w, n) + dot(w, tilt); if (h > best) { next = best; best = h; at = c; face = s6; n = n * 1.25 - tilt; M = T * n.x + B * n.y; } else if (h > next) next = h; }
    float turned = dot(g, V), far = sat(1.5 - mpp / max(turned * turned, .03) * 420.), rough = mix(.6, .09, far), own = mix(.5, h31(at + face * 7.3), mix(.3, 1., far)), deep = smoothstep(.61, .74, d); N = normalize(g + M * heart * mix(.30, 1., far));
    // light goes in: pale at the points, almost black where they stand together and toward the middle of the hollow. Each side sends back another part of it
    vec3 q0 = mix(vec3(.075, .020, .19), mix(vec3(.30, .12, .60), vec3(.66, .50, .86), own * own), smoothstep(-.75, .25, best)) * mix(.55, 1.25, own) * mix(1., .38, deep) * mix(.35, 1., mix(.8, smoothstep(0., .20, best - next), far));
    R = mix(R, q0, heart); vec3 r = reflect(-V, N); extra = (windowIn(r, rough) * vis * .40 * mix(q0 * 1.6, vec3(1.), .5 * far) + mirror(r, rough) * .30 * q0) * heart * mix(1., .6, deep) * smoothstep(-.1, .75, turned); coat = 1. - heart; }
  R *= 1. - .28 * ins * uOne[0].w;
  vec3 c = matt(R, N) + extra;
  // light goes a little way into it, most through the milky layers
  float nl = dot(g, uKeyD); c += R * milk * (1. - heart) * (key * (.16 + .10 * max(nl, 0.)) + uKeyC * max(-nl, 0.) * .22 * smoothstep(-.09, .0, vP.y));
  c = gloss(c, Nc, coat * (1. - .55 * bark), mix(.035, .42, FLARE)); if (rim > 0.) c = mix(c, metal(GOLD, normalize(g + (T * (noise(p * 60.) - .5) + B * (noise(p * 60. + 9.) - .5)) * .30), .22), rim); if (under > 0.) c = mix(c, matt(R, g), under);
  emit(c, z);
}`;

export const FS = { ferro: FERRO_FS, aurora: AURORA_FS, earthrise: MOON_FS, agate: AGATE_FS };
export const isOne = kind => kind in FS;
/** room: the mirror of potskin.js */
export const one = (kind, room) => ({ vs: POT.vs, fs: FS[kind](room) });
export const ring = room => ({ vs: RING_VS, fs: RING_FS(room) });

/** The sheet that the card pulls into the ring of fluid. Position and normal are where it lies at rest: only the light of the room is read there. */
export function ringMesh(d, near = false) {
  const [rc, yc, hw, n] = ringOf(d)[0], A = Math.round(n * (near ? 10 : 6)), F = near ? 64 : 40, w = A + 1, N = w * (F + 1), position = new Float32Array(N * 3), normal = new Float32Array(N * 3), aS = new Float32Array(N * 4), index = new Uint32Array(A * F * 6); let t = 0;
  for (let i = 0; i <= F; i++) for (let j = 0; j <= A; j++) { const k = i * w + j, a = j / A * Math.PI * 2, f = -1.02 + 3.64 * i / F, c = Math.cos(a), s = Math.sin(a), r = rc + Math.cos(f) * hw * 1.6; position.set([c * r, yc + Math.sin(f) * hw * 1.6, s * r], k * 3); normal.set([c * Math.cos(f), Math.sin(f), s * Math.cos(f)], k * 3); aS.set([j / A, i / F, 0, 0], k * 4); }
  for (let i = 0; i < F; i++) for (let j = 0; j < A; j++) { const o = i * w + j, u = o + w; for (const q of [o, u + 1, o + 1, o, u, u + 1]) index[t++] = q; }
  return { position, normal, aS, index };
}
export function ringOf(d) { const p = d.shape, hw = p.wall / 2, rc = p.outer(-hw) - hw, size = .0190, n = Math.round(2 * Math.PI * (rc + hw * 1.6) / size); return [[rc, -hw, hw, n], [size, Math.min(.064, p.rim * .25), 0, 0]]; }
