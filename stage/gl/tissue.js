// What leaves and petals have in common: how an organ is read from the texture, soft noise, veins, pigment chemistry.
// Leaf and petal are separate programs, but anything between them is allowed (fate .3 to .7), so both carry both kinds of vein.

import { MOTION, WHEN } from './motion.js';
import { SAP, HUE } from './sap.js';

// ---------------------------------------------------------------- one organ
export const ORGAN = /* glsl */`
uniform highp sampler2D uOrg;                 // 16 texels per organ, 64 organs per row
uniform float uDay;
// about a third of a pixel, in metres: nothing gets thinner than this, so fine tips never break into dots
uniform float uSlim;
// always 5 and 9. A loop whose length only the card knows is compiled once instead of written out: seconds saved at the start
uniform ivec2 uLoop;
struct Organ {
  vec3 pos; float born; vec4 q; float len, wid, died, slow;
  float widest, tip, base, stalk; float curl, cup, twist, ruffle; float lobes, lobeD, teeth, thick;
  vec4 pig; float acid, trans, gloss, wax; vec4 pat; float spots, stripes, sector, hairs;
  float fate, rnd, irid, veins; float closed, sag, nest, gen; vec4 ride, lean; float id;
  vec4 mark, turn;                            // its marking (see markAt), colour that changes with age. All 0 on plants that have neither
};
vec4 otex(int id, int k) { return texelFetch(uOrg, ivec2((id & 63) * 16 + k, id >> 6), 0); }
Organ organOf(int id) {
  Organ o; vec4 a; o.id = float(id);
  a = otex(id, 0); o.pos = a.xyz; o.born = a.w;
  o.q = otex(id, 1);
  a = otex(id, 2); o.len = a.x; o.wid = max(a.y, 1e-5); o.died = a.z; o.slow = max(a.w, .01);
  a = otex(id, 3); o.widest = a.x; o.tip = a.y; o.base = a.z; o.stalk = clamp(a.w, 0., .97);
  a = otex(id, 4); o.curl = a.x; o.cup = a.y; o.twist = a.z; o.ruffle = a.w;
  a = otex(id, 5); o.lobes = a.x; o.lobeD = a.y; o.teeth = a.z; o.thick = a.w;
  o.pig = otex(id, 6);
  a = otex(id, 7); o.acid = a.x; o.trans = a.y; o.gloss = a.z; o.wax = a.w;
  o.pat = otex(id, 8);
  a = otex(id, 9); o.spots = a.x; o.stripes = a.y; o.sector = a.z; o.hairs = a.w;
  a = otex(id, 10); o.fate = a.x; o.rnd = a.y; o.irid = a.z; o.veins = a.w;
  a = otex(id, 11); o.closed = a.x; o.sag = a.y; o.nest = a.z; o.gen = a.w;
  o.ride = otex(id, 12); o.lean = otex(id, 13);
  // most plants have neither: their programs know it, and compile a second sooner. See _dress() in draw.js
#ifdef DYED
  o.mark = otex(id, 14); o.turn = otex(id, 15);
#else
  o.mark = o.turn = vec4(0.);
#endif
  return o;
}
vec3 qrot(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
float hash1(float n) { return fract(sin(n * 127.1 + 11.7) * 43758.5453); }
float petalness(float fate) { return smoothstep(.3, .7, fate); }
// Life of an organ, for the look. x: young tissue 1..0, y: turning colour before it falls 0..1, z: dry 0..1
vec3 ageOf(Organ o) {
  float a = uDay - o.born, live = max(o.died - o.born, 1.);
  float told = min(7. * (.7 + .6 * o.rnd), .5 * live), turn = o.died > 1e8 ? 0. : smoothstep(o.died - told, o.died - .65 * told, uDay);      // it turns in the first days after it is told, and stays gold until it falls
  float dry = o.died > 1e8 ? 0. : smoothstep(o.died - min(7. * (.7 + .6 * o.rnd), .22 * live), o.died, uDay);
  return vec3(1. - smoothstep(.1, .9, a / o.slow), turn, dry);
}
`;

// ---------------------------------------------------------------- how it moves
/** For everything that is drawn: motion.js, and how an organ asks it */
export const MOVES = MOTION + /* glsl */`
Move moveOf(inout Organ o) {
  Move m = organMove(o.pos, o.ride, o.lean, o.fate, o.rnd, o.gen, o.nest);
  if (uWild.x > 0.) { vec4 a = genOf(o.gen, 0); float k = uWild.x * swing(a.x * .34, climb(o.ride.x, a.w) + after(o.ride, o.lean.w, o.nest)).x * (1. + .4 * uWild.w); o.len *= 1. + .060 * k; o.wid *= 1. + .075 * k; }      // the whole blade swells with the beat
  return m;
}
`;
/** For the pixels of leaves and petals: light that runs out along the veins, each part of the blade lit by its own part of the sound */
/**
 * The light a leaf or petal sends out when it dances (Strong and Full bloom), in the colours of the plant's sap. Everything in it is sound: a beat runs out along the veins from the heart of the plant and
 * flares up along the edge, each part of the blade shines with its own part of the sound, and fine glints travel along the margin for as long as music plays. Needs ORGAN.
 * along: 0 base .. 1 tip, x: across -1 .. 1, edge and px: how far from the margin and how large a pixel is, in half widths of the blade
 */
export const DANCE_LIGHT = /* glsl */`
uniform highp sampler2D uEar, uSway, uGen; uniform float uHead; uniform vec4 uWild, uFace;
${SAP}${HUE}
vec4 heard(highp sampler2D t, float band, float late) { return texture(t, vec2((clamp(band, 0., 1.) * 23. + .5) / 24., (uHead + .5 - clamp(late * 60., 1., 92.)) / 96.)); }
${WHEN}
vec3 danceLight(Organ o, float along, float x, float edge, float px, float main, float fine, float fat) {
  if (uWild.x <= 0.) return vec3(0.); vec4 a = texelFetch(uGen, ivec2(0, int(o.gen + .5)), 0); float fl = step(.5, o.ride.w), low = a.x * .34, ax = abs(x), t = climb(o.ride.x, a.w) + after(o.ride, o.lean.w, o.nest), far = uWild.w;
  float run = heard(uSway, low, t + .20 * along).z, rim = heard(uSway, low, t + .05 + .16 * along).z; vec4 own = heard(uSway, o.ride.z, t + .03);
  // the sound of the last moments drawn into the blade: high and low along it, what was just heard at the midrib and what was before that further out, so it flows outward
  float w = heard(uEar, .05 + .9 * fract(along * (.55 + .5 * o.rnd) + .37 * o.rnd), .02 + (.16 + .22 * far) * ax).x; w *= w;
  float hat = heard(uSway, .84, .02 + .06 * o.rnd).z, veins = main * (.05 + (2.4 + .8 * far) * run * run + .25 * run + .8 * own.z * own.z) + fine * (.02 + .7 * run * run + (.8 + .7 * far) * w) + (1. - .75 * fl) * ((.15 + .09 * far) * run * run * (1. - .7 * along) + far * .13 * w);      // a petal is thin and pale: light all over it would only make it milky
  float line = 1. - smoothstep(0., max(px * 1.7, .06), edge), soft = exp(-max(edge, 0.) * 6.5);
  // glints on the margin: each has its own pace and lights up when its turn comes, more brightly while high notes play
  float q = along * clamp(1. / (px * 5.), 3., 26.) + step(0., x) * 41., h = hash1(floor(q) * .37 + o.id * .173 + 3.1), turn = uFace.w * floor(70. + 150. * h) * .01 + h * 37.7, glint = pow(.5 + .5 * sin(turn), 9.) * smoothstep(.5, .15, abs(fract(q) - .5));
  float glints = (line + .25 * soft) * glint * (1.1 + 2.4 * hat + 1.2 * rim), rimlight = line * (.13 + (2.3 + .8 * far) * rim * rim + .35 * rim + .7 * own.z + .22 * own.y) + soft * ((.75 + .4 * far) * rim * rim + .10 * own.y);
  float k = .5 + .5 * sin(along * 2.6 + o.ride.x * 4. + o.rnd * 1.9 - uFace.w * .55); vec3 one = sapTint(o.gen), two = sapDeep(o.gen), in_ = pure(hueOf(mix(one, two, smoothstep(.1, .9, k)), far * 1.1 * sin(uFace.w * .37 + along * 2.2 + o.ride.x * 5.)));
  vec3 out_ = pure(hueOf(mix(two, one, smoothstep(.1, .9, k)), far * 1.1 * sin(uFace.w * .37 + 1.2 + along * 2.2 + o.ride.x * 5.))); float all = uWild.x * (1. + .7 * uWild.z), pulse = .40 + 1.25 * heard(uSway, low, t).z + .30 * own.y;
  veins *= pulse; rimlight = rimlight * pulse + glints;      // between two beats it goes dark, only the glints stay
  return all * mix(1., .6, fat) * veins * mix(in_, vec3(1., .95, .88), clamp(.22 * veins, 0., .5)) + all * rimlight * mix(out_, vec3(1., .96, .90), clamp(.10 * rimlight + .5 * glint * line, 0., .75));
}
`;
/** For passes that want the plant at rest, and for fragment shaders that only need the shape */
export const STILL = /* glsl */`
struct Move { vec3 shift; vec4 turn; float bend, twist, open, glow, blush; };
Move stillMove() { Move m; m.shift = vec3(0.); m.turn = vec4(0., 0., 0., 1.);
  m.bend = m.twist = m.open = m.glow = m.blush = 0.; return m; }
Move moveOf(Organ o) { return stillMove(); }
`;

// ---------------------------------------------------------------- pigment
export const PIGMENT = /* glsl */`
// Optical depth in red, green, blue for one part of each
const vec3 K_CHL = vec3(2.45, 1.46, 3.10), K_CAR = vec3(.02, .46, 2.7), K_BET = vec3(.12, 2.00, .82);
vec3 kAnt(float acid) {                       // the same pigment runs from red to violet to blue as the sap turns less sour
  acid = clamp(acid, 0., 1.);
  vec3 a = vec3(.10, 2.20, 1.45), b = vec3(.58, 1.95, .52), c = vec3(1.80, 1.05, .20);
  return acid < .5 ? mix(a, b, smoothstep(0., .5, acid)) : mix(b, c, smoothstep(.5, 1., acid));
}
`;

// ---------------------------------------------------------------- skin
export const TISSUE = /* glsl */`
uniform sampler2D uNet, uNetN, uCell;         // see NET_FS below. Mipmaps carry every fine pattern to its average when it is small
// how the place on the blade changes from pixel to pixel (x step, y step), in half widths
vec4 gFoot;

vec4 weave(vec2 uv, mat2 J) { return textureGrad(uNet, uv, J * gFoot.xy, J * gFoot.zw); }
vec4 weaveN(vec2 uv, mat2 J) { return textureGrad(uNetN, uv, J * gFoot.xy, J * gFoot.zw) * 2. - 1.; }
// the small field between its veins that a place belongs to: the way to its middle, and two numbers of its own
vec4 field(vec2 uv, mat2 J) { vec4 c = textureGrad(uCell, uv, J * gFoot.xy, J * gFoot.zw); return vec4((c.xy - .5) * 2. / 48., c.zw - .5); }
float cloud(vec2 uv) { return textureLod(uNet, uv, 0.).b; }        // slow noise, about .5
float footAlong(vec2 n) { return length(vec2(dot(gFoot.xy, n), dot(gFoot.zw, n))); }
// A soft line that keeps its average darkness however small it gets
float hair(float d, float w, float px) { float s = w + px * .6, q = d / s; return exp(-q * q * 1.4) * w / s; }

// strong veins, net between them, height (half widths), 0 on a rib .. 1 between, which gap
struct Vein { float main, fine, h, gap, row; };

// Feathered leaf: a midrib, ribs that leave it left and right, taper, and fork before the margin
void feather(inout Vein v, Organ o, vec2 m, float x, float asp, float k) {
  float X = abs(m.x), ax = abs(x), side = m.x > 0. ? 1. : 0., r = hash1(o.rnd * 3.1);
  float n = o.lobeD > .05 && o.lobes > .5 ? o.lobes * max(1., floor(6.5 / o.lobes)) : 5. + floor(4. * r) + .9 * asp, sp = asp / n;
  float bend = .58 + .30 * hash1(o.rnd * 7.7);
  float s = (m.y - X * bend - X * X * .26 - pow(ax, 5.) * sp * .35) / sp + side * .47 + .3;
  s += .34 * (cloud(vec2(s * .13 + side * .37 + o.rnd, o.rnd * 5.)) - .5);
  float id = floor(s + .5), f = s - id, h = hash1(id * 1.7 + side * 41. + o.rnd * 17.);
  float slope = bend + .52 * X, flat_ = 1. / sqrt(1. + slope * slope);
  float px = footAlong(vec2(slope * (m.x > 0. ? -1. : 1.), 1.) * flat_);
  float at = .48 + .34 * h, fork = .19 * smoothstep(at, 1.10, ax);
  float d = abs(abs(f + .05 * (h - .5)) - fork) * sp * flat_;
  float w = .021 * (.55 + .8 * h) * (1.05 - .80 * ax) * (1. - .35 * smoothstep(at, at + .1, ax));
  float born = smoothstep(.0, .05, m.y);
  float rib = hair(d, w, px) * born * (1. - .75 * smoothstep(.90, 1., ax));
  // thin ones in between that give up half way
  float h2 = hash1(floor(s) * 2.3 + side * 13. + o.rnd * 29.), g = abs(fract(s) - .5 + .2 * (h2 - .5)) * sp * flat_;
  float mid2 = hair(g, .0085 * (1. - .6 * ax), px) * smoothstep(.35 + .5 * h2, .12, ax) * step(.35, h2);
  v.main = max(v.main, max(rib, mid2 * .6) * k);
  v.gap = mix(v.gap, min(abs(f) * 2., 1.), k); v.row = floor(s) + side * 37.;
  float q = 1. - v.gap; q *= q;
  v.h += k * (.0165 * (1. - q) * (1. - .55 * ax) - .010 * rib - .003 * mid2);
}
// Parallel leaf: long lines, some strong, some hair-thin
void strap(inout Vein v, Organ o, vec2 m, float x, float hw, float k) {
  float ax = abs(x), n = 6. + floor(5. * hash1(o.rnd * 5.)), g = ax * n + .10 * sin(m.y * 2. + o.rnd * 40.);
  float id = floor(g + .5), h = hash1(id * 3.3 + o.rnd * 9.), px = footAlong(vec2(1., 0.));
  float l = hair(abs(g - id) / n * hw, .012 * (.35 + h), px) * step(.5, id);
  float g2 = ax * n * 4., f2 = abs(g2 - floor(g2 + .5)) / (n * 4.) * hw;
  float l2 = hair(f2, .0034, px) * (.5 + .5 * hash1(floor(g2 + .5) + 3.));
  v.main = max(v.main, l * .7 * k); v.fine = max(v.fine, l2 * .5 * k);
  v.gap = mix(v.gap, min(abs(g - id) * 2., 1.), k); if (k > .5) v.row = id;
  v.h -= k * (.008 * l + .003 * l2);
}
// Petal: veins leave the claw together and fork again and again as it widens
float fan(float u, float t, Organ o, float hw, float w0, float n, int levels) {
  float acc = 0., st = 0., px = footAlong(vec2(1., 0.));
  for (int l = 0; l < levels; l++) {
    float c = u * n, j = l == 0 ? floor(c + .5) : floor(c * .5) * 2. + 1.;
    float h = hash1(j * 3.1 + float(l) * 31. + o.rnd * 97.), s0 = l == 0 ? -1. : st + .13 * h;
    float own = j / n, par = (j + (h > .5 ? 1. : -1.)) / n;
    float p = l == 0 ? own : mix(par, own, smoothstep(s0, s0 + .30, t));
    p += (.10 * sin(t * 11. + h * 40.) + .05 * sin(t * 27. + h * 90.)) / n * t;
    float strength = .55 + .75 * hash1(h * 71.);
    float w = w0 * pow(.76, float(l)) * (1. - .66 * t) * (.6 + .4 * strength);
    float edge = smoothstep(1.02, .86, abs(p)) * (1. - .55 * smoothstep(.72, 1., t) * h);
    acc = max(acc, hair(abs(u - p) * hw, w, px) * smoothstep(s0, s0 + .08, t) * edge * strength * (1. - .10 * float(l)));
    n *= 2.; st += .17;
  }
  return min(acc, 1.);
}

// All veins at one place. leaf and petal say how much of each kind there is
Vein veinsAt(Organ o, vec2 m, float x, float b, float hw, float asp, float leaf, float petal, bool near) {
  Vein v; v.main = 0.; v.fine = 0.; v.h = 0.; v.gap = 1.; v.row = 0.;
  float thin = 1. - smoothstep(.16, .42, o.thick);
  if (leaf * thin > .02) {
    float par = smoothstep(.3, .7, o.veins), k = leaf * thin;
    if (par < .98) feather(v, o, m, x, asp, k * (1. - par));
    if (par > .02) strap(v, o, m, x, hw, k * par);
    // the midrib swells at the base and runs out before the tip
    float w = mix(.050, .009, sqrt(clamp(b, 0., 1.))) * (1. - .5 * par), px = footAlong(vec2(1., 0.));
    float mid = hair(abs(m.x), w, px) * smoothstep(1., .88, b);
    v.main = max(v.main, mid * k); v.h -= .020 * mid * k;
  }
  if (petal > .02 && o.thick < .45) {
    // past the widest place the veins run on to the margin instead of gathering at the tip
    float wide = b > o.widest ? mix(1. + .35 * (b - o.widest), hw, clamp(o.tip * .75, 0., .8)) : hw; wide = max(wide, hw);
    float l = fan(x * hw / wide, clamp(b, 0., 1.), o, wide, .0165, 3., near ? 5 : 3) * petal;
    v.main = max(v.main, l); v.h -= .0060 * l;
  }
  return v;
}

// Spots scattered over the blade. Below a pixel they become their average
float freckles(Organ o, vec2 m, float density, float grow, vec2 scale, float px) {
  float sum = 0.; vec2 p = m * scale + o.rnd * 41., i = floor(p), f = fract(p); float aa = px * scale.x;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 q = vec2(x, y), c = i + q; float h1_ = hash1(c.x * 1.3 + c.y * 57.1 + o.rnd * 7.), h2_ = hash1(h1_ * 91.7),
        h3_ = hash1(h2_ * 53.3);
    // they shrink away, never cut
    float r = (.09 + .26 * h2_ * h2_ + .08 * h3_) * grow * smoothstep(h3_ * .9 - .02, h3_ * .9 + .22, density);
    if (r < .02) continue;
    float d = length((q + .22 + .56 * vec2(h1_, h2_) - f) * vec2(1., .8));
    sum = max(sum, (1. - smoothstep(r * .72 - aa * .5, r + aa * .7 + .03, d)) * min(1., r / (aa * .55 + 1e-4)));
  }
  return sum;
}
// Smooth between texels however close it is looked at: four reads that together make a cubic
float shoreAt(vec3 p) {
  const vec2 S = vec2(128., 256.); vec2 q = p.xy * S - .5, i = floor(q), f = q - i, g = 1. - f;
  vec2 a = g * g * g / 6., c = (4. - 3. * g * g * (2. - g)) / 6., d = f * f * f / 6.; c = 1. - a - d - (4. - 6. * f * f + 3. * f * f * f) / 6.;
  vec2 b = 1. - a - c - d, u = a + b, v = c + d, s = (i - .5 + b / u) / S, t = (i + 1.5 + d / v) / S;
  return (textureLod(uMarks, vec3(s, p.z), 0.).r * u.x + textureLod(uMarks, vec3(t.x, s.y, p.z), 0.).r * v.x) * u.y
      + (textureLod(uMarks, vec3(s.x, t.y, p.z), 0.).r * u.x + textureLod(uMarks, vec3(t, p.z), 0.).r * v.x) * v.y;
}
// How far from the shore: here (x), and in three places around, e away, if near is asked for. One loop, so that the long read above is compiled only once
vec4 shoreOf(Spot s, vec2 e, bool near) {
  vec4 d = vec4(0.); int n = near ? uLoop.y - 1 : 2;
  for (int i = 0; i < n; i++) {
    bool one = (i & 1) == 0; float w = one ? 1. - s.t : s.t; if (w <= 0.) continue; ivec4 at = ivec4(equal(ivec4(i >> 1), ivec4(0, 1, 2, 3))); vec2 q = e * vec2(at.z - at.y, float(at.w) - .5 * float(at.y + at.z));
    vec3 l = one ? s.a : s.b; l.xy += q * vec2(one ? s.way.x : s.way.y, 1.); d += vec4(at) * shoreAt(l) * w;
  }
  return d;
}
vec2 pixelOn(float size, vec3 N, vec3 V) { float c = max(dot(N, V), .12); return size / vec2(sqrt(c), c); }
// on: how much of the marking is here, seam: the line along its shore, slope: it can stand up from the skin
struct Mark { float on, seam; vec2 slope; };
// x, b: the place on the blade as marks.js knows it, foot: how it changes from pixel to pixel. thin: 1 where there are ribs, par: 1 where they run
// side by side. petal: 1 where pigment creeps along the veins. pix: how wide a pixel is here, and how long where the skin turns away, in half widths:
// not from foot, which jumps where two triangles meet. at: which small field between the veins this is. fth: the noise that frays every edge in this tissue
Mark markAt(Organ o, vec2 m, float x, float b, vec4 foot, float hwr, float asp, Vein v, vec4 at, float fth, float thin, float par, float petal, vec2 pix) {
  Mark k; float px = pix.x, texel = pix.y * 64.; uint how = uint(o.mark.w + .5); float lean = float(how & 31u) / 15.5 - 1., rib = lean * thin, soft = float((how >> 5) & 7u) / 7., fine = .034 + .112 * float((how >> 8) & 7u) / 7.,
      line = float((how >> 11) & 31u) / 15.5 - 1., raise = float((how >> 16) & 7u) / 7., sweep = float((how >> 19) & 3u) / 3., heart = float(how >> 21) / 3.5 - 1.;
  // it does not follow every notch of a cut leaf: it was there before the notches were
  if (o.lobeD > .02 && o.lobes > .5) { float c = abs(fract(b * o.lobes) - .5) * 2., f = max(1. - o.lobeD * .96 * smoothstep(.3, 1., c) * smoothstep(1.02, .8, b), .08); hwr /= f; x *= f; foot.xz *= f; }
  // laid down along the ribs, and every leaf leans its ribs a little differently
  b -= (.30 * hash1(o.rnd * 7.7) - .15) * abs(m.x) * sweep * thin / asp;
  // The shore is never a clean cut. Where cells lie in long files, in a succulent or a strap, each file runs a little further or less far than the next;
  // between ribs a whole small field turns or does not; on a petal pigment creeps along the veins
  float files = max(1. - thin, par) * (1. - petal), room = smoothstep(.0, .35, hwr), fray, own = 0.; vec2 slip = vec2(0.);
  if (petal > .5) { vec2 q = vec2(m.x * .62 / (.35 + .65 * b), m.y * .075) + o.rnd * 7.1; fray = ((weave(q, mat2(.62, 0., 0., .075)).g - .5) * .125 + fth * .05) * room + .035 * v.main; }
  else {
    float f = weave(vec2(m.x * .46, m.y * .050) + o.rnd * 7.1, mat2(.46, 0., 0., .050)).g - .5;
    slip = at.xy * (1. - files) * smoothstep(.034, .066, fine); slip.y += f * 2.4 * fine * files; own = at.z * (1. - files);
    fray = (own * .45 + at.w * .30 * (1. - files) + fth * .35 * (1. - .5 * files)) * fine * room;
  }
  slip *= room; Spot s = markPlace(o, x + slip.x / hwr, b + slip.y / asp); vec2 X = foot.xz, B = foot.yw;
  // over most of the blade only one of the two ways shows, and from close by the mipmaps have nothing to say
  vec2 far = vec2(0.);
#ifndef DESK
  if (texel > .6)
#endif
  { if (s.t < 1.) far += (1. - s.t) * textureGrad(uMarks, s.a, vec2(X.x * s.way.x, B.x), vec2(X.y * s.way.x, B.y)).rg;
    if (s.t > 0.) far += s.t * textureGrad(uMarks, s.b, vec2(X.x * s.way.y, B.x), vec2(X.y * s.way.y, B.y)).rg; }
  float r = far.r;
#ifndef DESK
  // it can lie on the skin like drops of wax, see below
  bool wax = raise > .05 && px < .03; vec4 near = vec4(0.); if (texel < 1. || wax) { near = shoreOf(s, vec2(.5 / hwr, 1. / asp) * .016, wax); r = mix(near.x, r, smoothstep(.6, 1., texel)); }
#endif
  // half widths from the shore
  float melt = smoothstep(.7, 1.8, texel), d = (r - .5) * .6 + fray * (1. - melt) - .02 * v.fine, w = .007 + .085 * soft * soft + px * .6;
  // kept between the ribs, or to them: a second shore along each rib, broad at the midrib, running out toward the margin, no two alike
  float ax = abs(x), mine = .55 + .9 * hash1(v.row * .531 + o.rnd * 13.), cut = 1.;
  if (abs(rib) > .04) { float e = rib > 0. ? v.gap - rib * .62 * mine * (1.25 - .85 * ax) : (1.12 + rib * .85 * mine) * (1.1 - .4 * ax) - v.gap;
    float c = e * .20 + fray * 1.3, far_ = w + .02 + px * .8; cut = mix(1., smoothstep(-far_, far_, c), smoothstep(.04, .2, abs(rib))); d = min(d, mix(.3, c, smoothstep(.04, .2, abs(rib)))); }
  // a full tone inside, a half tone along the shore where only some of the layers of cells carry it, and one side of it stronger than the other
  float full = smoothstep(-w, w, d), half_ = smoothstep(-.75 * fine, .45 * fine, d), deep = smoothstep(0., 1.5 * fine, d);
  k.on = mix(mix(full, half_, .26 * (1. - petal)), far.g * cut, melt);
  k.on *= mix(mix(1., heart > 0. ? .62 + .42 * deep : 1.02 - .45 * deep, min(1., .35 + abs(heart))) + .22 * own - .10 * v.fine * thin, .84, melt);
  // and it comes and goes over the blade, as if the bud had had a warm and a cool side
  k.on *= mix(.56, 1.06, smoothstep(.30, .62, cloud(m * .034 + o.rnd * 31.) + .10 * (1. - ax * ax)));
  if (petal > .5) k.on *= 1. - .80 * max(lean, 0.) * smoothstep(.25, .95, b) - .80 * max(-lean, 0.) * (1. - smoothstep(.05, .7, max(b, ax * .8)));
  k.seam = line * exp(-d * d / (d < 0. ? .0030 : .0008)) * (1. - melt); k.slope = vec2(0.);
#ifndef DESK
  // a low dome over each piece, steepest just inside the shore. Measured from three places around, so that it is level along the middle and no line carries a crease
  if (wax) { float t = clamp((d + .3 * fine) / (1.4 * fine), 0., 1.);
    k.slope = clamp(vec2((near.z - near.y) * .5, (near.w - .5 * (near.y + near.z)) / 1.5) * .6 / .016, -1.2, 1.2) * raise * 2.2 * t * (1. - t) * smoothstep(.03, .012, px) * room; }
#endif
  return k;
}
`;

// ---------------------------------------------------------------- living markings, grown by marks.js
/** Where on its tile a place on the blade is, and what the marking does there. For skin and for shadow */
export const MARKED = /* glsl */`
// one layer for each way each marking has grown: r how far from its shore, .5 on it, more inside, g marked or not
uniform highp sampler2DArray uMarks;
// four numbers of six bits, as packMark() left them
vec4 sixes(float v) { uint u = uint(v + .5); return vec4(u & 63u, (u >> 6) & 63u, (u >> 12) & 63u, u >> 18) / 63.; }
struct Dye { float green, red, air, gold; };  // what it does to the tissue: green taken (below 0) or added, red added, air under the skin, yellow added
Dye dyeOf(Organ o) { vec4 a = sixes(o.mark.y); return Dye(a.x * 2.2 - 1., a.y * 1.4, a.z, a.w * .8); }
// Every organ wears two of the ways its marking can grow, a and b, each its own way round and drawn a little out of shape, and somewhere on the blade
// the one passes into the other (t). So pieces join, part and end differently on every leaf, and no two are prints of one stamp
struct Spot { vec3 a, b; vec2 way; float t; };
/** x: -1..1 from margin to margin, b: 0..1 from base to tip */
Spot markPlace(Organ o, float x, float b) {
  Spot s; float r = o.rnd * 40., l = floor(o.mark.z / 256. + .002), fat = smoothstep(.25, .4, o.thick);
  vec2 w = vec2((1. - x * x) * x * (.20 * sin(b * 5.3 + r) + .10 * sin(b * 11. + r * 2.3)), (.036 * sin(b * 6.3 + r * 1.7) + .016 * sin(x * 4. + r * 3.1)) * 4. * b * (1. - b));
  s.way = vec2(fract(r * 1.37) > .5 ? -1. : 1., fract(r * 3.19) > .5 ? -1. : 1.);
  s.a = vec3((x + w.x) * s.way.x * .5 + .5, b + w.y, o.mark.z - 256. * l); s.b = vec3((x - w.x) * s.way.y * .5 + .5, b - w.y, l);
  // where ribs lead it, both halves of a leaf change together
  float y = mix(abs(x), x, fat); s.t = smoothstep(-.42, .42, sin(b * 4.1 + r * 1.9 + 1.6 * y) + .8 * sin(y * 2.4 + r * 3.7 - b * 2.2)); return s;
}
float markedAt(Organ o, float x, float b, float lod) { Spot s = markPlace(o, x, b); return mix(textureLod(uMarks, s.a, lod).g, textureLod(uMarks, s.b, lod).g, s.t); }
`;

// ---------------------------------------------------------------- the woven texture, drawn once at the start. It repeats, and has mipmaps.
// uNet:  r net of small veins, g feathering noise, b slow clouds, a pebbly grain        uNetN: slopes of the net (rg) and of the grain (ba)
// uCell: which small field of the net a place lies in: the way to its middle (rg), a number of its own (b), one for the larger field round it (a)
export const NET_FS = /* glsl */`
precision highp float; precision highp int;
in vec2 vUv; layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2;
vec3 gField; float gLarge;
uint mixBits(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
vec3 rnd(ivec2 p, int per, int s) {
  p = ((p % per) + per) % per; uint a = mixBits(uint(p.x) * 0x9E3779B1u ^ mixBits(uint(p.y) * 0x85EBCA77u + uint(s) * 0xC2B2AE3Du));
  return vec3(a & 1023u, (a >> 10) & 1023u, (a >> 20) & 1023u) / 1023.;
}
float value(vec2 p, int per, int s) {
  ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(rnd(i, per, s).x, rnd(i + ivec2(1, 0), per, s).x, f.x), mix(rnd(i + ivec2(0, 1), per, s).x,
      rnd(i + ivec2(1, 1), per, s).x, f.x), f.y);
}
float cloudy(vec2 uv, int per, int s) {
  float a = 0., k = .5, n = 0.; for (int i = 0; i < 4; i++) { a += k * value(uv * float(per), per, s + i); n += k; k *= .55;
    per *= 2; } return a / n;
}
// x distance to the nearest border between cells, y a number for that border
vec2 border(vec2 p, int per, int s) {
  ivec2 i = ivec2(floor(p)); vec2 f = fract(p), a = vec2(9.), b = vec2(9.); float da = 99., db = 99.;
  vec3 ra = vec3(0.), rb = vec3(0.);
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    ivec2 g = ivec2(x, y); vec3 h = rnd(i + g, per, s); vec2 r = vec2(g) + .5 + (h.xy - .5) * .82 - f; float d = dot(r, r);
    if (d < da) { db = da; b = a; rb = ra; da = d; a = r; ra = h; } else if (d < db) { db = d; b = r; rb = h; }
  }
  gField = vec3(a, ra.z); return vec2((db - da) / (2. * length(b - a)), fract((ra.z + rb.z) * 7.31));
}
vec2 warp(vec2 uv) { return vec2(value(uv * 24., 24, 71), value(uv * 24., 24, 72)) - .5; }
// height and strength of the net of small veins, two sizes of mesh
vec2 net(vec2 uv) {
  vec2 p = uv * 16. + warp(uv) * .42, a = border(p, 16, 3);
  gLarge = gField.z; float w = .030 + .040 * a.y, l1 = (1. - smoothstep(w * .3, w * 1.8, a.x)) * (.45 + .55 * a.y);
  vec2 b = border(uv * 48. + warp(uv) * .7, 48, 5);
  float l2 = (1. - smoothstep(.02, .13, b.x)) * .42 * step(.25, b.y);
  float line = max(l1, l2 * (1. - l1));
  return vec2(.55 * smoothstep(0., .42, a.x) + .16 * smoothstep(0., .3, b.x) - .34 * l1 - .10 * l2, line);
}
// plump cells side by side with soft creases: round everywhere, a facet would glitter
float pebbles(vec2 uv) {
  const int per = 96; vec2 p = uv * float(per) + warp(uv) * .8, f = fract(p); ivec2 i = ivec2(floor(p)); float sum = 0.;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { ivec2 g = ivec2(x, y); vec3 h = rnd(i + g, per, 9);
    vec2 r = vec2(g) + .5 + (h.xy - .5) * .82 - f; sum += exp(-9. * dot(r, r) + .8 * h.z); }
  return log(sum) / 9.;
}
float grain(vec2 uv) { vec2 b = border(uv * 96. + warp(uv) * .8, 96, 9);
  return smoothstep(0., .45, b.x) + .35 * value(uv * 128., 128, 11); }
void main() {
  vec2 n = net(vUv); o2 = vec4(gField.xy * .5 + .5, gField.z, gLarge); float g = grain(vUv);
  o0 = vec4(n.y, cloudy(vUv + .37, 12, 31), cloudy(vUv, 4, 21), g * .7);
  const float e = 1. / 1536.;
  vec2 dn = vec2(net(vUv + vec2(e, 0.)).x - net(vUv - vec2(e, 0.)).x, net(vUv + vec2(0., e)).x - net(vUv - vec2(0.,
      e)).x) / (2. * e * 16.);
  vec2 dg = vec2(pebbles(vUv + vec2(e, 0.)) - pebbles(vUv - vec2(e, 0.)), pebbles(vUv + vec2(0.,
      e)) - pebbles(vUv - vec2(0., e))) / (2. * e * 96.);
  o1 = vec4(clamp(dn * .33, -.5, .5) + .5, clamp(dg * .42, -.5, .5) + .5);
}`;
