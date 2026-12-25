// How the pot looks: clay and glaze, soil, stones, moss, and the shadow on the ground.
//
// POT, SOIL, MOSS, GROUND each { vs, fs }, whole shaders. GROUND is see-through: draw it last, blending ONE,
// ONE_MINUS_SRC_ALPHA, no depth write
//   SOLID_SHADOW_VS            shadow and sky passes of pot and soil (they do not move)
// potUniforms(THREE, renderer) uniforms to merge into the shared object; draws the clay, soil and moss patterns
// once
//   setPot(U, shape, { moisture, day, low, top, wide })      per plant, before drawing it
//   potGeometry(THREE, mesh) -> { pot, soil, moss|null, ground }
import { HEAD, LIGHT_VS, LIGHT_FS } from './light.js';
import { bakeTile, PIGMENT } from './stem.js';

// ---------------------------------------------------------------- patterns
// r: sandy grain, g: streaks that run down, b: how near a crackle line, a: slow clouds
const CLAY = /* glsl */`
void main() {
  float sand = tfbm(uv, ivec2(64, 64), 1, 4);
  float grog = 1. - smoothstep(.05, .22, tcells(uv * 90., ivec2(90), vec2(1.), 1., 4).y);
  vec2 w = vec2(tfbm(uv, ivec2(5, 5), 7, 3), tfbm(uv, ivec2(5, 5), 8, 3)) - .5;
  float run = tfbm(uv + w * vec2(.03, 0.), ivec2(26, 2), 11, 4) * .6 + tfbm(uv, ivec2(70, 5), 15, 3) * .4;
  vec3 a = tcells((uv + w * .05) * 24., ivec2(24), vec2(1.), 1., 21);
  vec3 b = tcells((uv + w * .03) * 58., ivec2(58), vec2(1.), 1., 27);
  float line = max(1. - smoothstep(.006, .034, a.x), (1. - smoothstep(.010, .055, b.x)) * .5 * step(.30, a.z));
  o = vec4(clamp(sand + (grog - .3) * .16, 0., 1.), run, line, tfbm(uv, ivec2(4, 4), 40, 5));
}`;
// r: height of crumbs, g: tone of each crumb, b: fine dust, a: which crumbs are pale grit
const DIRT = /* glsl */`
// loose round lumps of many sizes lying over each other: the highest one wins, so there are no lines between them
void lumps(vec2 uv, int n, int s, float share, float size, float lift, inout float h, inout float tone,
    inout float grit) {
  ivec2 per = ivec2(n); vec2 p = uv * float(n); ivec2 i = ivec2(floor(p)); vec2 f = fract(p);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 g = i + ivec2(x, y); vec2 r = rnd2(g, per, s), z = rnd2(g, per, s + 3); if (z.y > share) continue;
    vec2 d = f - vec2(x, y) - r;
    float a = atan(d.y, d.x);
    float R = size * (.45 + .55 * z.x) * (1. + .14 * sin(a * 2. + z.x * 40.) + .10 * sin(a * 3. + z.y * 60.));
    float q = length(d) / R;
    if (q < 1.) {
      float e = lift * (.55 + .45 * z.x) * sqrt(1. - q * q) + lift * .25 * r.x;
      if (e > h) { h = e; tone = fract(z.x * 7.3 + r.y); grit = step(.93, fract(z.y * 13.7)); }
    }
  }
}
void main() {
  vec2 w = vec2(tfbm(uv, ivec2(60, 60), 1, 3), tfbm(uv, ivec2(60, 60), 2, 3)) - .5, q = uv + w * .020;
  float h = .04, tone = .3, grit = 0., none = 0.;
  lumps(q, 16, 3, .35, .62, 1., h, tone, none);
  lumps(q, 30, 11, .75, .74, .74, h, tone, none);
  lumps(q, 56, 21, .95, .82, .50, h, tone, grit);
  lumps(q, 110, 31, 1., .85, .32, h, tone, none);
  float fine = tfbm(uv, ivec2(150, 150), 30, 3), coarse = tfbm(uv, ivec2(48, 48), 34, 4);
  o = vec4(clamp(h * (.62 + .76 * coarse) + (fine - .5) * .30, 0., 1.), tone, fine, grit);
}`;
// r: height, g: tone, b: clouds. Little shoots, each a star of leaves
const SPRIG = /* glsl */`
void main() {
  float h = 0., t = 0.;
  for (int k = 0; k < 2; k++) {
    ivec2 per = ivec2(k == 0 ? 15 : 22);
    vec2 p = uv * vec2(per) + float(k) * .37;
    ivec2 i = ivec2(floor(p));
    vec2 f = fract(p);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      ivec2 g = i + ivec2(x, y);
      vec2 r = rnd2(g, per, k * 9 + 2), z = rnd2(g, per, k * 9 + 5), d = f - vec2(x, y) - .15 - .7 * r;
      float l = length(d) / (.62 + .3 * z.x), a = atan(d.y, d.x) + z.y * 6.28;
      float arms = .62 + .38 * cos(a * (5. + floor(z.x * 3.)) + l * 2.2);
      float e = (1. - smoothstep(.12, 1., l / (.45 + .55 * arms))) * (.6 + .4 * z.x) - float(k) * .16;
      if (e > h) { h = e; t = z.y; }
    }
  }
  o = vec4(clamp(h + (tfbm(uv, ivec2(90, 90), 20, 2) - .5) * .12, 0., 1.), t, tfbm(uv, ivec2(5, 5), 30, 4), 1.);
}`;

// ---------------------------------------------------------------- vertex sides
const POT_VS = /* glsl */`${HEAD}${LIGHT_VS}
in vec3 position, normal; in vec4 aS, aT; out vec3 vP, vN; out vec4 vS, vT;
void main() {
  skyAt(position, normal, .02);
  vP = position;
  vN = normal;
  vS = aS;
  vT = aT;
  gl_Position = uVP * vec4(position, 1.);
}
`;
const SOIL_VS = /* glsl */`${HEAD}${LIGHT_VS}
in vec3 position, normal; in vec4 aS, aC; out vec3 vP, vN; out vec4 vS, vC;
void main() {
  skyAt(position, normal, .02);
  vP = position;
  vN = normal;
  vS = aS;
  vC = aC;
  gl_Position = uVP * vec4(position, 1.);
}
`;
// moss spreads over the first months: young cushions are small and lie low
const MOSS_VS = /* glsl */`${HEAD}${LIGHT_VS}
uniform vec4 uSoil; in vec3 position, normal; in vec4 aS; out vec3 vP, vN; out vec4 vS;
void main() {
  float g = clamp(uSoil.y * 1.6 - 1. + aS.x + .25 * aS.z, 0., 1.);
  vec3 p = position;
  p.y -= aS.y * (1. - g) + .006 * (1. - smoothstep(0., .25, g));
  skyAt(p, normal, .01);
  vP = p;
  vN = normalize(mix(vec3(0., 1., 0.), normal, g));
  vS = vec4(min(aS.x, g), aS.yzw);
  gl_Position = uVP * vec4(p, 1.);
}
`;
export const SOLID_SHADOW_VS = /* glsl */`${HEAD}
uniform mat4 uVP;
in vec3 position;
out vec3 vPass;
void main() { vPass = vec3(0.); gl_Position = uVP * vec4(position, 1.); }
`;

// ---------------------------------------------------------------- the pot
// all of it but the last line, because a mended pot (gl/potskin.js) goes on from here
export const POT_BODY = /* glsl */`${HEAD}${LIGHT_FS}${PIGMENT}
uniform sampler2D uClayT;
uniform vec3 uPotC[5];                 // clay, thin glaze, glaze, pooled glaze, second glaze
// gloss, crackle, specks, runny | raw, height, seed, repeats of the pattern round the pot | moisture, metres round,
// how thin the glaze is on the rim
uniform vec4 uPotA, uPotB, uPotD;
// vS: round 0..1, height, region (0 wall 1 lip 2 inside 3 foot), bend. vT: glaze edge, second edge, run, openness
in vec3 vP, vN; in vec4 vS, vT;
#define sat(x) clamp(x, 0., 1.)
uint mixB(uint x) {
  x ^= x >> 16;
  x *= 0x7feb352du;
  x ^= x >> 15;
  x *= 0x846ca68bu;
  x ^= x >> 16;
  return x;
}
vec4 rnd4(ivec2 p, int s) {
  uint a = mixB(uint(p.x) * 0x9E3779B1u ^ mixB(uint(p.y) * 0x85EBCA77u + uint(s) * 0xC2B2AE3Du)), b = mixB(a + 77u);
  return vec4(a & 0xffffu, a >> 16, b & 0xffffu, b >> 16) / 65535.;
}

// Iron in the clay that burns through the glaze: soft edged, never quite round, rare large ones and many small.
float specks(vec2 q, float n, float mpp, float amount, int s) {
  float v = 0.;
  for (int k = 0; k < 3; k++) {
    float f = k == 0 ? 1. : k == 1 ? 2. : 4.;
    vec2 u = q * n * f;
    ivec2 i = ivec2(floor(u));
    i.x = i.x - int(n * f) * int(floor(float(i.x) / (n * f)));
    vec4 h = rnd4(i, s + k * 5);
    float on = step(1. - amount * (k == 0 ? .13 : k == 1 ? .20 : .24), h.x);
    float r = (k == 0 ? .07 : .09) + .15 * h.y * h.y;
    vec2 c = fract(u) - .32 - .36 * h.zw;
    float a = atan(c.y, c.x), aa = mpp / uPotD.y * n * f;
    r *= 1. + .09 * sin(a * 2. + h.y * 9.) + .06 * sin(a * 3. + h.z * 20.);
    float d = length(c) / (r + aa * .6);
    v = max(v, on * (.72 * (1. - smoothstep(.45, .95, d)) + .28 * exp(-d * d * .9)) * (.55 + .45 * h.w)
        * sat(r / (r + aa * .6) * 1.1));
  }
  return v;
}

void main() {
  vec3 V = uEye - vP;
  float z = length(V);
  V /= z;
  float mpp = metresPerPixel(vP), y = vP.y, reg = vS.z, up = sat((y + uPotB.y) / uPotB.y);
  vec3 N = normalize(vN), Ng = N; float round = uPotD.y, rep = uPotB.w;           // round: metres round the pot
  vec2 q = vec2(vS.x, y / round), uv = q * rep;
  vec4 t = texture(uClayT, uv + uPotB.z), t2 = texture(uClayT, uv * 2. + uPotB.z * 1.7);
  float cloud = t.a, grain = t2.r, inside = smoothstep(1.4, 1.9, reg) * (1. - smoothstep(2.1, 2.6, reg));
  float foot = smoothstep(2.1, 2.6, reg), raw = uPotB.x;

  // bare clay: warm, sandy, a little toasted where the glaze ends
  vec3 clay = uPotC[0] * (.80 + .22 * cloud + .34 * (grain - .5)) * mix(vec3(1.), vec3(1.04, .97, .92), t2.a);
  float bend = vS.w, sp = specks(q, 30., mpp, uPotA.z, int(uPotB.z * 9.));

  // glaze, thought of as a thickness: nothing below its edge, a fat roll at the edge, thin over ridges, deep in
  // hollows
  float edge = vT.x + (t2.g - .5) * .0016, over = y - edge, wet = uPotA.w;
  float glz = smoothstep(-.0007 - mpp * .5, .0007 + mpp * .5, over) * (1. - foot) * (1. - raw);
  // how the glaze ran: broad soft tongues on the wall, none on the lip or inside, where it had nowhere to go
  float wall = (1. - smoothstep(.70, .96, up)) * (1. - inside) * (1. - smoothstep(.2, .8, reg));
  float ran = texture(uClayT, uv * vec2(.5, 1.) + uPotB.z, 2.5).g;
  float roll = exp(-pow((over - .0035) / .0042, 2.));
  float thick = 1. + .75 * roll + .30 * exp(-max(over, 0.) / .03) * (wet + .3)
      - 1.05 * sat(bend) * mix(1., uPotD.z, sat(reg)) + 1.15 * sat(-bend);
  thick += (ran - .5) * wet * 1.6 * wall * smoothstep(0., .04, over) + (cloud - .5) * .55
      + .35 * vT.z * wet * exp(-max(over, 0.) / .05) - (.22 * smoothstep(.86, 1., up)
      + .25 * smoothstep(.6, 1.2, reg) * (1. - inside)) * uPotD.z;
  // where a second glaze was dipped over the first they melt together: a soft edge in slow waves, no grain
  float over2 = y - vT.y - (texture(uClayT, uv + uPotB.z * 1.7, 4.).g - .5) * .010 * (1. + 1.5 * wet);
  float melt = .0014 + .0022 * wet + mpp * .5, two = smoothstep(-melt, melt, over2);
  thick += two * .25 + .5 * exp(-pow((over2 - .002) / .003, 2.)) * step(vT.y, 8.);
  vec3 body = mix(uPotC[2], uPotC[4], max(two * .92,
      wet * .42 * wall * smoothstep(.50, .78, ran + .30 * (up - .5))));
  vec3 g = mix(uPotC[1], body, smoothstep(.10, .78, thick));
  g = mix(g, uPotC[3], .85 * smoothstep(1.12, 1.95, thick) * (1. - .8 * two));
  g *= .965 + .07 * cloud + .05 * (grain - .5) * (1. - uPotA.x);
  float line = t.b * uPotA.y;
  g = mix(g, g * vec3(.55, .47, .40), line * .5 * smoothstep(.0009, .0002, mpp) * (1. - inside));
  g = mix(g, mix(g * vec3(.30, .23, .18), uPotC[0] * vec3(.32, .24, .18), .4), sp * .82);
  clay = mix(clay, uPotC[3], raw * .55 * smoothstep(.45, .75, cloud));
  clay = mix(clay, uPotC[1], raw * sat(bend) * .6);
  clay = mix(clay, uPotC[4], raw * two * .75);
  clay = mix(clay, clay * vec3(.42, .34, .30), sp * mix(.45, .75, raw));
  clay *= mix(1., .80, (1. - raw) * exp(-max(-over, 0.) / .006))
      * mix(vec3(1.), vec3(1.05, .90, .78), (1. - raw) * exp(-max(-over, 0.) / .022));

  vec3 R = mix(clay, g, glz); float gl = uPotA.x * glz;
  // damp clay is darker and a little shiny near the soil line; the inside is always a touch stained
  float damp = inside * uPotD.x; R *= 1. - .30 * damp; R = mix(R, R * vec3(.88, .82, .74), inside * .5);
  // relief: sand in bare clay, the step at the glaze edge, slow waves in thick glaze
  float d = 1.2 / 1024.;
  vec2 dg = vec2(texture(uClayT, (uv + vec2(d, 0.)) * 2. + uPotB.z * 1.7).r,
      texture(uClayT, (uv + vec2(0., d)) * 2. + uPotB.z * 1.7).r) - grain;
  // metres of height per turn
  vec2 slope = dg / d * rep * .00030 * mix(1., mix(.05, .008, uPotA.x), glz) * smoothstep(.0020, .0004, mpp);
  float sy = (exp(-pow(over / .0011, 2.)) * .55 - (over - .0035) / .0042 * roll * .16) * (1. - raw) * (1. - foot)
      * smoothstep(.003, .0006, mpp);
  N = relief(N, vP, q, slope);
  N = normalize(N - vec3(0., 1., 0.) * sy * (1. - inside));
  N = normalize(N + (texture(uClayT, uv + uPotB.z, 3.).aaa * vec3(1., 0., -1.) + vec3(-.5, 0., .5)) * .06 * gl);
  N = mix(N, normalize(N - vec3(0., 1., 0.) * line * .02), glz);
  Surf s;
  s.R = R;
  s.T = vec3(0.);
  s.rough = mix(mix(.88, .74, glz), .09 + .03 * (grain - .3), gl);
  s.rough = clamp(s.rough + sp * .15, .06, .95);
  s.spec = mix(.45, 1.15, gl);
  s.sheen = 0.;
  s.sheenC = vec3(1.);
  s.ao = 1.;
  s.irid = 0.;
  sLift = .004; sWrap = .06; `;
const POT_FS = POT_BODY + `emit(shade(vP, N, V, s), z);
}`;

// ---------------------------------------------------------------- soil and stones
const SOIL_FS = /* glsl */`${HEAD}${LIGHT_FS}${PIGMENT}
uniform sampler2D uDirtT, uClayT; uniform vec4 uSoil;      // moisture, how far the moss has spread, seed, height
// vS: kind 0 soil 1 stone 2 crumb, openness, moss near by, random
in vec3 vP, vN; in vec4 vS, vC;
#define sat(x) clamp(x, 0., 1.)
void main() {
  vec3 V = uEye - vP;
  float z = length(V);
  V /= z;
  float mpp = metresPerPixel(vP), wet = uSoil.x;
  vec3 N = normalize(vN);
  Surf s;
  s.T = vec3(0.);
  s.sheen = 0.;
  s.sheenC = vec3(1.);
  s.irid = 0.;
  float d = 1.2 / 1024.;
  vec3 R;
  if (vS.x < .5) {
    vec2 uv = vP.xz / .096 + uSoil.z;
    vec4 t = texture(uDirtT, uv);
    vec2 dh = vec2(texture(uDirtT, uv + vec2(d, 0.)).r, texture(uDirtT, uv + vec2(0., d)).r) - t.r;
    float slow = texture(uDirtT, vP.zx / .43 + .3).b, seen = smoothstep(.0030, .0006, mpp);
    R = mix(vec3(.026, .017, .012), vec3(.058, .038, .026), t.g * .6 + .4 * t.b);
    R *= mix(1., .20 + 1.35 * t.r, seen);
    R *= .82 + .36 * smoothstep(.35, .65, slow);
    R = mix(R, vec3(.27, .23, .185) * (.6 + .6 * t.r), t.a * .8);
    s.ao = vS.y * mix(1., .35 + .8 * t.r, seen);
    N = relief(N, vP, vP.xz, dh / d * .0042 / .096);
    s.rough = .9;
    s.spec = .3;
    R *= mix(1.25, .62, wet); s.rough = mix(.92, .52, wet * smoothstep(.2, .7, t.r)); s.spec = mix(.25, .8, wet);
  } else {
    // the grain of a stone comes from three sides at once, so it has no seam
    vec3 w = pow(abs(N), vec3(4.));
    w /= w.x + w.y + w.z;
    vec3 p = vP / .085 + vS.w * 7.;
    vec4 t = vec4(0.);
    vec3 lean = vec3(0.);
    for (int k = 0; k < 3; k++) {
      vec2 uv = k == 0 ? p.zy : k == 1 ? p.xz : p.xy;
      float m = k == 0 ? w.x : k == 1 ? w.y : w.z;
      if (m < .02) continue;
      vec4 c = textureGrad(uClayT, uv, dFdx(uv), dFdy(uv));
      vec2 g = (vec2(textureGrad(uClayT, uv + vec2(d, 0.), dFdx(uv), dFdy(uv)).r,
          textureGrad(uClayT, uv + vec2(0., d), dFdx(uv), dFdy(uv)).r) - c.r) / d;
      t += c * m; lean -= m * (k == 0 ? vec3(0., g.y, g.x) : k == 1 ? vec3(g.x, 0., g.y) : vec3(g.x, g.y, 0.));
    }
    bool stone = vS.x < 1.5; float pit = stone ? mix(.0018, .0075, vC.a) : .022;
    R = stone ? vC.rgb : mix(vec3(.022, .015, .011), vec3(.070, .046, .031), vS.w);
    R *= mix(1., .55 + .9 * t.r, stone ? .35 + .5 * vC.a : 1.);
    R = mix(R, R * vec3(1.12, .98, .84), t.a - .4);
    N = normalize(N + lean * pit * smoothstep(.0014, .0003, mpp)); N = normalize(N + V * max(0., .16 - dot(N, V)));
    s.ao = vS.y;
    R *= mix(stone ? 1.08 : 1.25, stone ? .70 : .62, wet);
    s.rough = mix(stone ? mix(.55, .85, vC.a) : .92, stone ? .30 : .55, wet);
    s.spec = mix(.5, .95, wet);
  }
  s.R = R; sWrap = .10; sLift = .002; emit(shade(vP, N, V, s), z);
}`;

const MOSS_FS = /* glsl */`${HEAD}${LIGHT_FS}${PIGMENT}
uniform sampler2D uSprigT; uniform vec4 uSoil; in vec3 vP, vN; in vec4 vS;      // cover, height, random, openness
#define sat(x) clamp(x, 0., 1.)
void main() {
  vec3 V = uEye - vP;
  float z = length(V);
  V /= z;
  float mpp = metresPerPixel(vP), wet = uSoil.x;
  vec3 N = normalize(vN);
  vec2 uv = vP.xz / .062 + uSoil.z;
  float d = 1.2 / 512.;
  vec4 t = texture(uSprigT, uv);
  vec2 dh = vec2(texture(uSprigT, uv + vec2(d, 0.)).r, texture(uSprigT, uv + vec2(0., d)).r) - t.r;
  // ragged edge
  float seen = smoothstep(.0011, .0003, mpp), h = mix(.5, t.r, seen); if (vS.x < .10 + .35 * (1. - h)) discard;
  float slow = texture(uSprigT, vP.zx / .31 + .4).b;
  vec3 low = vec3(.010, .019, .005), mid = mix(vec3(.024, .050, .010), vec3(.056, .070, .014), vS.z);
  vec3 tip = mix(vec3(.066, .110, .022), vec3(.150, .155, .036), clamp(vS.z * .8 + slow * .6 - .2, 0., 1.));
  vec3 R = mix(low, mid, smoothstep(.02, .45, h));
  R = mix(R, tip, smoothstep(.45, .95, h) * (.55 + .45 * t.g));
  R = mix(R, vec3(.10, .075, .028), .5 * smoothstep(.62, .80, slow + .15 * t.g));
  R *= mix(1.12, .88, wet);
  // older and browner where a cushion ends
  float rim = smoothstep(.55, .08, vS.x); R = mix(R, mix(vec3(.060, .046, .018), R, .45), rim * .8);
  N = relief(N, vP, vP.xz, dh / d * .0042 / .062 * seen);
  Surf s;
  s.R = R;
  s.T = R * vec3(.55, .60, .30) * sat(vS.w);
  s.rough = mix(.9, .62, wet);
  s.spec = mix(.25, .6, wet);
  s.sheen = .22;
  s.sheenC = vec3(.26, .32, .10) * (.6 + .8 * h);
  s.ao = vS.w * mix(1., .50 + .62 * h, seen);
  s.irid = 0.;
  sWrap = .30; sLift = .002; emit(shade(vP, N, V, s), z);
}`;

// ---------------------------------------------------------------- shadow on the ground
// Worked out from the form of the pot, so it has no grain and no edge.
const GROUND_VS = /* glsl */`${HEAD}${LIGHT_VS}
in vec3 position;
out vec3 vP;
void main() {
  vSkyF = vSkyB = vec4(0.);
  vSkyN = vec3(0., 1., 0.);
  vP = position;
  gl_Position = uVP * vec4(position, 1.);
}
`;
const GROUND_FS = /* glsl */`${HEAD}${LIGHT_FS}
// foot, rim, height, belly radius | middle x z, height, width of the plant | picture width, height, strength, -
uniform vec4 uGround, uCrown, uGroundB; in vec3 vP;
#define sat(x) clamp(x, 0., 1.)
void main() {
  vec2 p = vP.xz;
  float foot = uGround.x, rim = uGround.y, H = uGround.z, r = length(p);
  vec2 l = uKeyD.xz / max(uKeyD.y, .35);
  float ll = length(l);
  l *= min(1., .85 / max(ll, 1e-3));
  // the pot is a stack of disks, each throws a soft disk further out the higher it is
  float fall = 0.;
  for (int i = 0; i < 7; i++) {
    float k = (float(i) + .5) / 7., y = H * k, R = mix(foot, rim, pow(k, .75)) + uGround.w * sin(3.1416 * k);
    float pen = .020 + y * .42, q = length(p + l * y) - R;
    float c = (1. - smoothstep(-pen, pen * 1.35, q)) * mix(1., .74, k);
    c *= c;
    c *= c;
    fall += c * c;
  }
  fall = min(1., pow(fall / 1.6, .125));             // a soft maximum, so no disk shows its outline
  // where foot and table meet
  float away = max(r - foot, 0.), side = dot(p, l) / max(r * length(l), 1e-4);
  float touch = exp(-away / .008) * mix(.50, .26, .5 + .5 * side)
      + exp(-away / .040) * mix(.24, .06, .5 + .5 * side);
  float crown = exp(-pow(length(p + l * min(uCrown.z, .5) * .8 - uCrown.xy) / (uCrown.w * .8 + rim * .6), 2.) * 1.6)
      * .10;
  // gone well before the picture ends
  float a = 1. - (1. - touch) * (1. - fall * .36) * (1. - crown); a *= 1. - smoothstep(rim * 1.15, rim * 2.55, r);
  vec2 e = min(gl_FragCoord.xy, uGroundB.xy - gl_FragCoord.xy) / max(uGroundB.y, 1.); 
  a *= uGroundB.z;
  #ifdef DESK
  // a small window never shows a cut
  if (uGroundB.x > 1.) a *= smoothstep(0., .11, e.x) * smoothstep(0., .05, e.y);
  if (a < .002) discard;
  // less than one step of the screen: breaks up bands, cannot be seen
  a += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255.;
  oC = vec4(vec3(.022, .024, .036) * a, a); oG = vec4(0., 0., 0., a);
  #else
  if (a < .002) discard;
  oC = vec4(vec3(.004, .005, .009) * a, a); oD = vec4(a / length(uEye - vP), 0., 0., a);
  #endif
}`;

export const POT = { vs: POT_VS, fs: POT_FS }, SOIL = { vs: SOIL_VS, fs: SOIL_FS },
    MOSS = { vs: MOSS_VS, fs: MOSS_FS }, GROUND = { vs: GROUND_VS, fs: GROUND_FS };

// ---------------------------------------------------------------- JS side
export function potUniforms(THREE, renderer) {
  const u = v => ({ value: v }), v4 = () => new THREE.Vector4();
  return {
    uClayT: u(bakeTile(THREE, renderer, CLAY, 1024)), uDirtT: u(bakeTile(THREE, renderer, DIRT, 1024)),
        uSprigT: u(bakeTile(THREE, renderer, SPRIG, 512)),
    uPotC: u([0, 1, 2, 3, 4].map(() => new THREE.Vector3())), uPotA: u(v4()), uPotB: u(v4()), uPotD: u(v4()),
        uSoil: u(v4()), uGround: u(v4()), uCrown: u(v4()), uGroundB: u(new THREE.Vector4(0, 0, 1, 0)),
  };
}

/**
 * Per plant. o: moisture 0..1, day, low, top, wide (the bounds of the plant, as build.js gives them),
 * width and height of the picture, so the shadow never meets its edge.
 */
export function setPot(U, p, o = {}) {
  const k = p.look, wet = o.moisture ?? .4, day = o.day ?? 200;
  [k.clay, k.thin, k.main, k.pool, k.secondC].forEach((c, i) => U.uPotC.value[i].set(...c));
  const round = Math.PI * 2 * (p.rim + p.foot) / 2;
  U.uPotA.value.set(k.gloss, k.crackle, k.speck, k.runny);
  U.uPotB.value.set(k.raw ? 1 : 0, p.H, k.turn, Math.max(3, Math.round(round / .30)));
  U.uPotD.value.set(wet, round, k.rimThin ?? 1, 0);
  U.uSoil.value.set(wet, Math.min(1, Math.max(0, (day - 4) / 90)), k.turn, p.soil);
  U.uGround.value.set(p.outer(-p.H), p.outer(-.03), p.H, p.rim * p.belly);
  U.uCrown.value.set(0, 0, p.H + (o.top ?? .4), Math.min(.6, (o.wide ?? .5) / 2));
  U.uGroundB.value.set(o.width || 0, o.height || 0, o.shadow ?? 1, 0);
}

export function potGeometry(THREE, mesh) {
  const size = { position: 3, normal: 3, aS: 4, aT: 4, aC: 4 };
  const make = m => {
    if (!m) return null;
    const g = new THREE.BufferGeometry();
    for (const k in size) if (m[k]) g.setAttribute(k, new THREE.BufferAttribute(m[k], size[k]));
    g.setIndex(new THREE.BufferAttribute(m.index, 1));
    return g;
  };
  return { pot: make(mesh.pot), soil: make(mesh.soil), moss: make(mesh.moss), ground: make(mesh.ground) };
}
