// Leaves: every organ of kind 0.
// Also used by water: LEAF_SHAPE has organAt(), LEAF_SKIN has organSkin(). petal.js has the same two names, so one bead shader fits both.
import { HEAD, ROOM_SEEN, LIGHT_VS, LIGHT_FS } from './light.js';
import { ORGAN, PIGMENT, TISSUE, MARKED, MOVES, STILL, DANCE_LIGHT } from './tissue.js';
import { SAP, HUE } from './sap.js';

// ---------------------------------------------------------------- shape
export const LEAF_SHAPE = /* glsl */`
struct Now { float size, shut, sag, dry, pet, width; };     // how far the organ has got in its life
Now nowOf(Organ o) {
  Now n; float a = uDay - o.born, x = clamp(a / o.slow, 0., 1.);
  n.size = max(.015, 1. - pow(1. - x, 2.2) * (1. + 1.2 * x));
  n.pet = smoothstep(.25, .8, o.fate) * (1. - smoothstep(1.3, 1.7, o.fate));
  n.shut = mix(pow(1. - x, 1.55), 1. - x * x * (3. - 2. * x), smoothstep(.25, .8, o.fate));
  n.sag = 1. - exp(-max(0., a - o.slow * .35) / (o.slow * .9));
  n.dry = o.died < 1e8 ? smoothstep(o.died - (o.fate > .7 ? 2. : 7. * (.7 + .6 * o.rnd)), o.died, uDay) : 0.;
  n.width = o.wid * mix(.72, 1., n.size) * (1. - .45 * n.dry);
  n.size *= 1. - (o.fate > .7 ? .85 : .5) * n.dry * n.dry;
  return n;
}
// Half width 0..1 along the blade, b = 0 where it meets the stalk .. 1 tip
float tipSide(float q, float tp) { return pow(max(0., 1. - pow(q, mix(2.3, 1.02, tp))), mix(.5, 1.3, tp)); }
float tipBack(float f, float tp) { return pow(max(0., 1. - pow(f, 1. / mix(.5, 1.3, tp))), 1. / mix(2.3, 1.02, tp)); }
float bladeHalf(Organ o, float b) {
  float m = clamp(o.widest, .03, .95), f;
  if (b < m) f = mix(o.base * o.base * .8, 1., pow(sin(1.5708 * b / m), mix(1.35, .6, o.base)));
  else f = tipSide((b - m) / (1. - m), max(o.tip, 0.));
  if (o.lobeD > .02 && o.lobes > .5) {
    float c = abs(fract(b * o.lobes) - .5) * 2.;
    f *= 1. - o.lobeD * .96 * smoothstep(.3, 1., c) * smoothstep(1.02, .8, b);
  }
  return f;
}
// Half width in metres at s along the whole organ; the stalk runs into the blade
float halfWidth(Organ o, Now n, float s, out float b) {
  b = (s - o.stalk) / (1. - o.stalk);
  float stalk = min(n.width * .3, o.len * .006 + n.width * .032) * (1. - smoothstep(0., .4, b)) * step(.012, o.stalk);
  return max(max(.5 * n.width * (b > 0. ? bladeHalf(o, min(b, .9985)) : 0.), stalk), uSlim * smoothstep(1., .96, b));
}
// Rows of the grid run straight across, except near a round or notched tip, where they bend until the last one lies along the margin.
// So nothing gathers in a point there. x and b come in as grid places and leave as places on the blade
void bendRows(Organ o, inout float x, inout float b) {
  float last = .80 * (1. - smoothstep(.22, .55, o.tip)) * (1. - smoothstep(.25, .45, o.thick)) * step(o.lobeD,
      .02) * step(o.teeth, .05);
  if (last < .01 || b <= 0.) return;
  float tp = max(o.tip, 0.), m = clamp(o.widest, .03, .95), from = m * .8, k = clamp((b - from) / (1. - from), 0., 1.);
  if (k <= 0.) return;
  float rowEnd = m + (1. - m) * tipBack(last, tp), here = m + (1. - m) * tipBack(abs(x) * last, tp);
  float straight = from + k * (rowEnd - from), bent = from + k * (here - from);
  float hw = bladeHalf(o, straight);
  b = bent; x = clamp(x * hw / max(bladeHalf(o, min(bent, .9985)), 1e-3), -1., 1.);
}
// Heading of the midrib. 0 points along the organ, positive bends toward the axis of the plant
float heading(Organ o, Now n, Move mv, float s) {
  float c = o.closed * n.shut, c1 = min(c, 1.35), roll = c - c1;               // more than 1.35 rolls up like a crozier
  float knee = smoothstep(o.stalk - .1, o.stalk + .2, s);
  float k = mix(pow(s, 1.45), .1 * s + .62 * knee + .28 * s * s, smoothstep(.12, .3, o.stalk));
  float hug = n.shut * mix(.45, 1.5, n.pet) * min(1., o.closed * 1.4);
  float still = c1 - o.sag * n.sag * (1. + .4 * s) + roll * s * 1.6 + o.curl * k * (1. - .5 * n.shut) + hug * (s - .32);
  return still - n.dry * (.35 + 1.5 * s) * (1. - .6 * o.thick) + mv.open * (1. - .5 * n.shut) + mv.bend * s * (.45 + .75 * s);
}
// One point of the middle surface. C: the midrib there, th: its heading
vec3 midSurface(Organ o, Now n, Move mv, float x, float s, vec3 C, float th, out float hw, out float b) {
  hw = halfWidth(o, n, s, b); float bb = clamp(b, 0., 1.), W = n.width, ax = abs(x);
  float cup = o.cup + n.shut * n.pet * .7 + n.dry * (.5 + .9 * o.rnd) * (1. - .7 * o.thick);
  // a spoon, not a paper cone: the narrower, the flatter, or a round tip looks pinched
  cup *= mix(1., clamp(2. * hw / W, 0., 1.), .92);
  float a = cup * x, ox = x, oz = 0.;
  if (abs(cup) > .02) { ox = sin(a) / cup; oz = (1. - cos(a)) / cup; }
  ox *= hw; oz *= hw;
  float rx = x * hw / (.5 * W);
  // ruffle: waves that fan out from the base and grow toward the margin, with finer ones riding on the edge
  float ru = o.ruffle * (1. - .75 * smoothstep(.2, .55, o.thick)) + n.dry * .28 * (1. - o.thick);
  if (ru > .01 || o.thick < .3) {
    // where the blade runs out there is no room for a wave
    float edge = 1. - (1. - ax) * (1. - smoothstep(.35, 1., b) * (1. - .35 * x * x));
    edge *= smoothstep(0., .3, b) * smoothstep(0., .55, 2. * hw / W);
    float ang = atan(rx, bb * o.len * (1. - o.stalk) / W * 2. + .35) * 1.35 + (bb - .5) * .9 * sign(x) * smoothstep(0., .35, ax);
    float ph = o.rnd * 41., f = mix(4.2, 6.5, hash1(o.rnd * 7.)), e2 = edge * edge;
    float w = sin(ang * f + ph) + .55 * sin(ang * f * 1.73 + ph * 1.7 + 1.) * edge + .30 * sin(ang * f * 2.9 + ph * 2.3) * e2;
    oz += W * ru * .115 * w * e2;
    // no leaf is quite flat
    oz += W * .016 * (1. - smoothstep(.12, .35, o.thick)) * (sin(ang * 2.3 + ph * 1.3) + sin(bb * 5. + ph)) * edge;
    ox *= 1. + ru * .05 * sin(ang * f * 1.9 + ph) * e2;
  }
  float dy = 0.;
  float heart = clamp((o.base - .5) * 2., 0., 1.) * smoothstep(.02, .2, o.stalk);
  dy -= heart * x * x * .42 * W * (1. - smoothstep(0., .42, b));
  if (o.tip < 0.) dy += o.tip * W * .3 * (1. - smoothstep(0., .55, abs(rx))) * smoothstep(.55, 1., b);
  dy += ax * hw * .75 * o.lobeD * step(.5, o.lobes) * smoothstep(0., .1, b);
  if (o.teeth > .05 && b > 0.) {
    float t = abs(fract(b * 17. + .5) - .5) * 2.;
    ox += sign(x) * pow(clamp(1. - t * 1.7, 0., 1.), 1.4) * o.teeth * .075 * W * smoothstep(.93, 1., ax) * (1. - .6 * b);
  }
  oz += .10 * hw * ax * ax / (ax + .15) * (1. - clamp(o.thick * 2., 0., 1.));     // a soft fold along the midrib
  float tw = o.twist * bb * bb + mv.twist * s + n.dry * (o.rnd - .5) * 1.3 * s, ct = cos(tw), st = sin(tw);
  vec2 r = vec2(ox * ct - oz * st, ox * st + oz * ct);
  return C + vec3(r.x, 0., 0.) + vec3(0., -sin(th), cos(th)) * r.y + vec3(0., cos(th), sin(th)) * dy;
}
// Half the thickness in metres where the blade is hw wide: a thin blade, or a plump one that closes toward its tip
float thickAt(Organ o, Now n, float hw, float b) {
  float t = max(.0006, n.width * (.18 * o.thick + .27 * pow(o.thick, 6.)) * (1. - .6 * n.dry));
  return max(t * pow(clamp(2. * hw / n.width, 0., 1.), .75) * mix(1.18, .62, clamp(b, 0., 1.)), uSlim * smoothstep(1., .96, b));
}
// how far round the blade a corner lies: 0 in the middle of a face, -1 and 1 on the rim. A thick leaf has a broad rim, and markings run over it
float gRound = 0.;
// Round the organ 0..1: the first half is the upper face from left to right edge, the second half the lower face back again
void roundOf(float u, out float x, out float h, out float side) {
  side = u < .5 ? 1. : -1.; float a = u < .5 ? u * 4. - 1. : 3. - u * 4.; x = sin(a * 1.5708); h = cos(a * 1.5708);
}
/** The surface. uv.x round the organ, uv.y from base to tip. L: across in half widths of the whole blade, along the blade (below 0 on the stalk), face +1 or -1, half width here in metres */
void organPlace(Organ o, Move mv, vec2 uv, out vec3 P, out vec3 N, out vec3 T, out vec4 L) {
  // the last row closes the tip in one point
  Now n = nowOf(o); float x, h, side; roundOf(uv.x, x, h, side); gRound = uv.x < .5 ? uv.x * 4. - 1. : 3. - uv.x * 4.; bool cap = uv.y > .9999; if (cap) x = h = 0.;
  // a few rows for the stalk, the rest crowd a little toward a pointed tip
  float v = uv.y, kk = min(o.stalk, .16);
  // a round tip closes in a hurry
  if (o.lobes < .5 && o.teeth < .05) { float w = 1. - v;
    v = mix(v, 1. - w * w, (1. - kk * 1.5) * mix(.94, .6, smoothstep(.0, .6, o.tip))); }
  float s = kk > 0. && v < kk ? v / kk * o.stalk : o.stalk + (v - kk) / (1. - kk) * (1. - o.stalk);
  float b = (s - o.stalk) / (1. - o.stalk); bendRows(o, x, b); if (b > 0.) s = o.stalk + b * (1. - o.stalk);
  s = clamp(s, 0., .9992);
  vec3 C = vec3(0.); float ds = s / float(uLoop.y);
  for (int i = 0; i < uLoop.y; i++) { float t = heading(o, n, mv, (float(i) + .5) * ds); C += vec3(0., cos(t), sin(t)) * ds * o.len; }
  // the point itself, one a little across and one a little along: they give the slope
  float th = heading(o, n, mv, s), hw = 0., hw1 = 0., b2 = 0., e = s > .99 ? -.004 : .004, ex = x > 0. ? -.02 : .02;
  vec3 M = vec3(0.), Mx = M, Ms = M;
  for (int i = 0; i < uLoop.x - 2; i++) {
    bool on = i == 2; float h1, b1, s1 = on ? s + e : s;
    vec3 q = midSurface(o, n, mv, i == 1 ? x + ex : x, s1, on ? C + vec3(0., cos(th), sin(th)) * e * o.len : C,
        on ? heading(o, n, mv, s1) : th, h1, b1);
    if (i == 0) { M = q; hw = h1; b = b1; } else if (i == 1) Mx = (q - M) / ex; else { Ms = (q - M) / e; hw1 = h1; b2 = b1; }
  }
  vec3 xd = normalize(Mx + vec3(1e-7, 0., 0.)), nn = cross(xd, Ms); nn = nn / max(length(nn), 1e-9);
  // thickness: a thin blade with a rounded rim, a plump lens, or a round stalk
  float W = n.width, fat = smoothstep(.12, .45, o.thick), stalk = (1. - smoothstep(-.02, .12, b)) * step(.012,
      o.stalk) * (1. - n.pet);
  float thick = mix(thickAt(o, n, hw, b), hw * .95, stalk), dt = (mix(thickAt(o, n, hw1, b2), hw1 * .95,
      stalk) - thick) / (e * o.len), dw = (hw1 - hw) / (e * o.len);
  float up = side > 0. ? mix(1., .62, fat) : mix(1., 1.38, fat), round_ = max(fat, stalk);
  vec3 p = M + nn * side * h * thick * up;
  vec3 ns = normalize(mix(nn * side, normalize(nn * side * (h * hw + 1e-7) + (xd * x * thick - cross(nn,
      xd) * (dt * h * h * hw + dw * x * x * thick)) * up), round_) + vec3(0., 0., 1e-6));
  if (cap || hw < 1e-4) ns = normalize(nn * side * .6 + normalize(Ms + vec3(0., 1e-7, 0.)));
  vec4 q = mv.turn;
  P = o.pos + mv.shift + qrot(q, qrot(o.q, p * n.size));
  N = qrot(q, qrot(o.q, ns)); T = qrot(q, qrot(o.q, normalize(Ms + vec3(0., 1e-7, 0.))));
  L = vec4(x * hw / (.5 * W), b, side, hw * n.size);
}
/** Length of the blade in half widths */
float bladeAspect(Organ o) { return o.len * (1. - o.stalk) / (.5 * nowOf(o).width); }
/** Everything a drop of water needs: where the surface is now, with all motion in it */
void organAt(int id, vec2 uv, out vec3 P, out vec3 N, out vec3 T, out vec4 L) { Organ o = organOf(id);
  Move m = moveOf(o); organPlace(o, m, uv, P, N, T, L); }
`;

// ---------------------------------------------------------------- skin
export const LEAF_SKIN = /* glsl */`
float sGlow = 0.; vec3 sGlowC = vec3(0.), sDance = vec3(0.);
// How strongly pigment is laid down at each place. m: place in half widths, ed: distance from the margin in half widths
Surf organSkin(Organ o, vec4 L, vec2 live, float px, vec4 way, inout vec3 N, vec3 T, vec3 V) {
  Now n = nowOf(o); Surf s; vec3 age = ageOf(o);
  float side = L.z, b = L.y, bb = clamp(b, 0., 1.), blade = smoothstep(-.01, .03, b);
  float asp = o.len * (1. - o.stalk) / (.5 * n.width), hwr = max(halfWidth(o, n, o.stalk + bb * (1. - o.stalk),
      b) / (.5 * n.width), 1e-3);
  float x = clamp(L.x / hwr, -1., 1.), ax = abs(x); vec2 m = vec2(L.x, bb * asp);
  float petal = petalness(o.fate), leaf = 1. - petal, fat = smoothstep(.16, .40, o.thick), thin = 1. - fat;
  bool near = px < .05;

  Vein v = veinsAt(o, m, x, bb, hwr, asp, leaf * blade, petal * blade, near);
  // small net between the ribs, woven along them
  float par = smoothstep(.3, .7, o.veins), netK = leaf * blade * thin * (1. - .85 * par);
  mat2 J = mat2(.30, .11 * sign(m.x), -.05 * sign(m.x), .34); vec2 at = vec2(o.rnd * 7.3 + v.row * .37, o.rnd * 3.1 + v.row * .61);
  vec4 w1 = weave(J * m + at, J); float net = 0.; vec2 slope = vec2(0.);
  if (netK > .02) { net = w1.r * netK * (1. - v.main); v.fine = max(v.fine, net); }

#ifndef DESK
  // relief. The strong veins are measured beside this place, the small ones come with the weave
  if (px < .06 && blade > .5) {
    float e = max(px * .8, .006), fade = smoothstep(.06, .03, px);
    float hx = veinsAt(o, m + vec2(e, 0.), clamp(x + e / hwr, -1., 1.), bb, hwr, asp, leaf, petal, near).h;
    float hy = veinsAt(o, m + vec2(0., e), x, bb + e / asp, hwr, asp, leaf, petal, near).h;
    slope = clamp(vec2(hx, hy) - v.h, -e * .5, e * .5) / e * fade;
    vec4 wn = weaveN(J * m + at, J); slope += (transpose(J) * wn.rg) * .30 * netK * fade;
    // skin cells: pebbles on a leaf, plumper and softer on a succulent
    mat2 G = mat2(mix(.62, .30, fat)); vec4 g = weaveN(G * m + at.yx, G);
    slope += g.ba * mix(.075, .060, fat) * smoothstep(.03, .008, px);
    // slow unevenness, so long highlights are never ruled lines
    mat2 S = mat2(.055); vec2 c0 = S * m + o.rnd * 5.; float d = .01;
    float k0 = cloud(c0); slope += vec2(cloud(c0 + vec2(d, 0.)) - k0, cloud(c0 + vec2(0., d)) - k0) / d * .010 * (1. - .4 * thin);
  }
#endif
  // the marking this lineage carries. A leaf that dries or turns lets go of it, and a thin one shows it only faintly on its back
  Mark mk = Mark(0., 0., vec2(0.)); float under = side < 0. ? 1. : 0.;
  if (o.mark.x > 0. && blade > .01) {
    // on a thick leaf by the way round it, so that nothing is smeared over the rim
    float a = way.x * 1.5708, q = (.36 * o.thick + .54 * pow(o.thick, 6.)) * (side > 0. ? .62 : 1.38), full = smoothstep(.25, .45, o.thick), y = mix(x, sign(a) * (abs(sin(a)) + q * (1. - cos(a))) / (1. + q), full);
    vec4 foot = vec4(gFoot.x / hwr, gFoot.y / asp, gFoot.z / hwr, gFoot.w / asp); foot.xz = mix(foot.xz, way.yz * 1.5708 * (cos(a) + q * abs(sin(a))) / (1. + q), full);
    under *= mix(1., smoothstep(0., .7, 1. - abs(way.x)), full);
    vec4 cell = vec4(0.);
#ifndef DESK
    if (netK > .02) { cell = field(J * m + at, J); cell.xy = cell.xy * mat2(.34, .05 * sign(m.x), -.11 * sign(m.x), .30) / .1075; }
#endif
    mk = markAt(o, vec2(mix(m.x, y * hwr * (1. + q), full), m.y), y, bb, foot, hwr, asp, v, cell, w1.g - .5, leaf * thin, par, 0., pixelOn(way.w / (.5 * n.width * n.size), N, V));
    float k = smoothstep(0., .7, o.mark.x) * (1. - .55 * age.x) * (1. - smoothstep(.1, .8, age.y)) * (1. - age.z) * blade * (1. - .5 * under * thin) * mix(1., smoothstep(.0, .07, bb), full);
    mk.on *= k; mk.seam *= k; slope += mk.slope * k; }
  vec3 Tx = normalize(cross(T, N)) * side; float calm = 1. - .5 * smoothstep(.6, 1., ax);
  calm *= smoothstep(.04, .30, hwr);                                            // no pinched wrinkles where the blade runs out
  N = normalize(N - (slope.x * Tx + slope.y * T) * side * calm);

  // ---- where pigment gathers
  float fth = w1.g - .5, slow = cloud(m * .045 + o.rnd * 9.), slow2 = cloud(m * vec2(.10, .055) + o.rnd * 23. + .5);
  float ed = min((1. - ax) * hwr, (1. - bb) * asp * mix(.75, .42, smoothstep(.3, 1., o.tip)));
  float edB = ed + fth * .16 * (1. - .6 * fat) - (.13 * v.main + .03 * v.fine) * thin;           // colour runs in along the veins
  // and never keeps one width
  float wide = (mix(.26, .15, fat) + .16 * abs(o.pat.x)) * mix(.35 + 1.3 * slow2, .8 + .4 * slow2, fat);
  float mEdge = (1. - smoothstep(wide * .10, wide * 1.25 + px, edB)) * mix(smoothstep(.16, .42, slow2 + .25 * abs(o.pat.x)), 1., fat);
  float mTip = pow(smoothstep(.42, 1., bb + fth * .16 - ax * ax * .10 + .05 * v.main), 1.5);
  float mBase = 1. - smoothstep(.10, .55, bb + fth * .22 - .16 * v.main + .10 * ax);
  if (o.stalk > .02) mBase = max(mBase, 1. - blade);
  float near2 = 1. - v.gap; float mVein = max(max(v.main, v.fine * .40), .5 * near2 * near2 * near2 * leaf * thin * (1. - par));
  vec4 M = vec4(mEdge, mVein, mTip, mBase), pp = max(o.pat, 0.), pn = max(-o.pat, 0.);
  float total = pp.x + pp.y + pp.z + pp.w, share = min(total, .92), pale = clamp(max(max(pn.x * mEdge, pn.y * mVein),
      max(pn.z * mTip, pn.w * mBase)), 0., 1.);
  float gather = mix(1., dot(M, pp * vec4(1., 1.15, 1., 1.)) / max(total, 1e-3) * 2.3, share);

  // ---- markings. Each one widens its edge to the size of a pixel, so far away it is only its average
  float spot = 0.; if (o.spots > .02) spot = freckles(o, m, .30 + .75 * o.spots, smoothstep(1.02, .72, ax), vec2(3.4, 3.0),
      px) * min(1., .6 + o.spots);
  float band = 0.; if (o.stripes > .02) {
    float cross_ = 1. - smoothstep(.30, .62, v.gap + .35 * fth); cross_ *= smoothstep(.02, .14, ax) * (1. - smoothstep(.70,
        .98, ax + .25 * (hash1(v.row * .37) - .5)));
    float lines = weave(m * vec2(.17, .018) + o.rnd * 3., mat2(.17, 0., 0., .018)).b; float soft = .05 + px * .2;
    lines = smoothstep(.53 - soft, .53 + soft, lines + .22 * fth - .05 * ax);
    float across = .5 + .5 * sin(bb * 34. + sin(x * 3. + o.rnd * 9.) * .8 + slow * 4.); across = smoothstep(.45, .8, across);
    band = mix(mix(cross_, lines, max(par, petal)), across, fat) * o.stripes;
  }
  // whole gaps between ribs, or half the leaf, without green
  float bare = 0.; if (o.sector > .02) {
    float big = weave(m * vec2(.090, .045) + o.rnd * 11., mat2(.09, 0., 0., .045)).b,
        own = mix(hash1(v.row * .731 + o.rnd * 17.), slow2, max(par, fat));
    // it runs out in streaks that follow the ribs
    float streak = weave(vec2(L.x * .22, m.y * .5 - ax * .30) + o.rnd * 5., mat2(.22, -.30 * sign(m.x), 0., .5)).g - .5;
    float t = own * .24 * (1. - .6 * smoothstep(.5, 0., ax)) + big * 1.05 + o.sector * .46, soft = .05 + px * .25;
    float a = smoothstep(.74 - soft, .74 + soft, t + .16 * fth + .34 * streak - .05 * v.main),
        b2 = smoothstep(.66 - soft * 2., .66 + soft * 2., t + .30 * streak);
    // a half-pale border where the green layer is one cell thick
    bare = max(a, .42 * b2);
  }

  // ---- how much of each pigment
  float chl = o.pig.x, car = o.pig.y, ant = o.pig.z, bet = o.pig.w; bool red = bet <= ant;
  ant = ant * gather; bet = bet * gather;
  float extra = 1. + 1.1 * band * petal + 1.1 * spot * petal; ant *= extra; bet *= extra;
  chl *= (1. - .85 * pale) * (1. - .93 * bare) * mix(1. + .50 * band, 1. - .62 * band, step(.5,
      par + fat)) * (1. - .80 * spot * leaf); car *= 1. - .45 * bare;
  ant *= 1. - .55 * spot * fat;
  float lively = .90 + .20 * slow; chl *= lively; ant *= .88 + .24 * slow2; bet *= .9 + .2 * slow2;
  chl *= 1. - (.46 * v.main + .22 * v.fine) * leaf * (1. - .5 * pp.y);          // veins of a leaf are paler
  chl *= mix(1., .70 + .30 * smoothstep(0., .55, bb), leaf * (1. - .5 * fat));  // and so is its base
  chl *= mix(1., 1. - .85 * bb, petal); chl *= mix(.62, 1., blade);
  Dye dye = Dye(0., 0., 0., 0.);
  if (o.mark.x > 0.) { dye = dyeOf(o); float k = mk.on;
    // small veins hold on to their green longest, so a pale patch keeps its net. Deep tissue never goes black
    chl *= 1. + min(dye.green, 0.) * k * (1. - (.50 * v.fine + .25 * v.main) * leaf * thin); chl += max(dye.green, 0.) * k * (.5 + .5 * lively) * (1. - .5 * fat) + .55 * max(mk.seam, 0.);
    float r_ = dye.red * k * (.75 + .5 * slow2) * (1. - .3 * fat) + .10 * max(mk.seam, 0.); if (red) ant += r_; else bet += r_ * .7; car = car * (1. + .6 * min(dye.green, 0.) * k) + dye.gold * k;
    chl *= 1. - .7 * max(-mk.seam, 0.); }
  // new leaves come out coral or bronze and turn green from the base up
  float fresh = o.turn.w > 0. ? 1. - smoothstep(0., 1., (uDay - o.born) / (o.slow * o.turn.w) * 1.3 - .3 * bb + .12 * fth + .10 * v.main) : 0.;
  ant += o.turn.x * fresh; car += o.turn.y * fresh; chl *= 1. - o.turn.z * fresh;
  if (side < 0.) { vec2 back = vec2(.74, mix(1.35, .85, petal)); if (under < 1.) back = mix(vec2(1.), back, under); chl *= back.x; ant *= back.y; }
  // blush: pigment comes up along the veins and the margin on the beat
  float up = live.y * (1.5 * mVein + .75 * (1. - smoothstep(0., .5, edB)) + .16); if (red) ant += up; else bet += up;
  // the green gives way, or the red would only turn it brown
  chl *= 1. - .62 * clamp(up * 1.1, 0., 1.) * leaf;
  // age: young tissue is pale and often flushed; old tissue turns gold from the edge while the veins hold their green, then bronze, then dry
  chl *= 1. - .40 * age.x; ant *= 1. + .3 * age.x * leaf;
  float turn = smoothstep(0., .55, age.y * 1.75 - min(ed, 1.) * .8 + fth * .5 - .45 * v.main - .1) * smoothstep(0., .15, age.y);
  chl *= 1. - .93 * turn; car += turn * (.38 + .3 * o.rnd); ant += .34 * turn * smoothstep(.45, 1., age.y) * (.3 + slow2);
  car *= 1. - .3 * age.z;
  vec3 K = chl * K_CHL + car * K_CAR + ant * kAnt(o.acid) + bet * K_BET;
  float crisp = smoothstep(.15, .9, age.z + .5 * (age.z * (1. - smoothstep(0., .5, edB))));
  K = mix(K, K * .5 + vec3(.42, .86, 1.55) * (.75 + .6 * slow), crisp);

  // ---- colour thrown back and colour let through
  vec3 base = mix(vec3(.83, .85, .74), vec3(.93, .912, .885), petal);
  s.R = base * exp(-K * .92) + vec3(.012, .013, .010); if (side < 0.) s.R = mix(s.R, vec3(dot(s.R, vec3(.3, .5, .2))) + .05,
      .14 * leaf);
  float solid = 1. - .45 * v.main - .18 * v.fine;
  s.T = vec3(1., .97, .84) * exp(-K * 1.05) * o.trans * .80 * thin * solid * (1. - .55 * crisp);
  // air under the skin: light turns back before it reaches the green, cool and a little glossy
  float air = dye.air * mk.on;
  if (air > 0.) { s.R = mix(s.R, vec3(.60, .69, .67) * mix(vec3(1.), base * exp(-K * .30), .55 + .2 * fat), air * (.50 - .06 * fat + .14 * w1.a + .10 * v.fine)); s.T *= 1. - .35 * air; }
  float halfW = .5 * n.width * n.size;
  vec3 body = vec3(.97, .90, .74) * exp(-K * .62);                              // light that has wandered about inside a fat leaf
  if (fat > .01) {
    vec3 ext = vec3(26., 38., 66.) * (1.35 - o.thick); vec3 rimT = body * exp(-ext * (ed * halfW * .8 + .001));
    s.T += fat * rimT * (.28 + .5 * o.trans);
  }
  // powder: thick in the hollow, worn at the rim, the tip and where something has touched it
  float rub = weave(m * vec2(.12, .05) + o.rnd * 17., mat2(.12, 0., 0., .05)).g, dust = weave(m * 1.7 + at, mat2(1.7)).a;
  float wax = o.wax * smoothstep(-.02, .22, ed) * mix(1., .52, smoothstep(.50, .74, rub)) * mix(1., .80 + .40 * dust,
      smoothstep(.05, .012, px)) * mix(1., .72, smoothstep(.80, 1., bb));
  wax *= (1. - .7 * age.z) * (1. - .75 * smoothstep(0., .02, v.main) * v.main * thin);
  float nv = clamp(dot(N, V), 0., 1.), coat = 1. - exp(-wax * 1.25 / (nv + .35));
  s.R = mix(s.R, vec3(.64, .725, .745) * mix(vec3(1.), base * exp(-K * .38), .45), coat * .58); s.T *= 1. - .5 * coat;
  // hairs lie as pale down
  s.R = mix(s.R, vec3(.74, .76, .71) * mix(vec3(1.), exp(-K * .4), .55), o.hairs * .34 * (.5 + .5 * pow(1. - nv, 1.5)));

  float gloss = o.gloss * (1. - .85 * coat) * (1. - .8 * age.z) * (side < 0. ? .55 : 1.), dark = 1. - smoothstep(.03, .13,
      dot(s.R, vec3(.3, .5, .2)));
  s.rough = clamp(mix(.62, .24, gloss) + .20 * coat + .15 * o.hairs + .10 * netK * smoothstep(.01, .05, px), .16, .95);
  s.spec = mix(.65, 1.15, gloss) * (1. - .7 * coat) * (1. - .4 * o.hairs);
  s.rough = mix(s.rough, .40, .5 * air); s.spec *= 1. + .5 * air;
  s.sheen = .16 * thin * (1. - gloss) + .75 * o.hairs + .30 * coat + .30 * dark + .75 * fat;
  s.sheenC = mix(mix(vec3(.88, .92, .95), sqrt(max(s.R, 0.)), .5), body, fat * .8);
  s.irid = o.irid * (1. - coat);
  // it is darker where it hugs the stem
  s.ao = mix(1., .72, (1. - smoothstep(0., .30, bb * asp * .5)) * smoothstep(.25, .1, o.stalk) * leaf);
  sWrap = .10 + .16 * fat + .10 * petal; sBleed = .6 * fat + .3 * petal; sLift = .0016 + .010 * o.wid;
  // seen against the window a leaf stands in its own shade, evenly: looked up in the shadow map it came in torn patches
  float behind = smoothstep(.04, .16, -dot(normalize(vSkyN), uKeyD)); sLift = mix(sLift, -sLift - .28 * fat * o.thick * o.wid, behind);
  sOwn = mix(vec3(1.), exp(-K * 1.05) * o.trans * (1. - fat) * .75, behind * .85);
  // a soft light held in thin tissue, strongest along the veins and the edge
  sGlow = .5 * live.x * (.07 + .62 * v.main + .22 * v.fine + .34 * (1. - smoothstep(0., .34,
      edB)) * (.45 + .75 * slow)) * mix(1., .35, fat);
  sDance = danceLight(o, bb, x, ed, px, v.main, v.fine, fat) * blade * (1. - .7 * age.z);
  vec3 own = exp(-K * .8); sGlowC = mix(own / max(max(own.r, max(own.g, own.b)), .02), vec3(1., .96, .88), .18);
  return s;
}
`;
// Colour of the light a leaf lets through, without its veins: enough for a shadow
// What a marking does to the light that falls through, as broad patches: changes chl, gives back 0, yellow, red, 0
const DYED = /* glsl */`
vec4 passDye(Organ o, vec4 L, inout float chl) {
  if (o.mark.x <= 0. || L.y <= 0.) return vec4(0.);
  Now n = nowOf(o); float b; Dye d = dyeOf(o); float hw = max(halfWidth(o, n, o.stalk + L.y * (1. - o.stalk), b) / (.5 * n.width), 1e-3);
  float k = markedAt(o, clamp(L.x / hw, -1., 1.), clamp(L.y, 0., 1.), 3.) * smoothstep(0., .7, o.mark.x) * (1. - ageOf(o).y);
  chl = chl * (1. + min(d.green, 0.) * k) + max(d.green, 0.) * k + d.air * k * .15; return vec4(0., d.gold, d.red, 0.) * k;
}
`;
export const LEAF_PASS = DYED + /* glsl */`
vec3 organPass(Organ o, vec4 L) {
  if (o.thick > .36) return vec3(0.);
  vec3 age = ageOf(o); float bb = clamp(L.y, 0., 1.); vec4 pp = max(o.pat, 0.); float total = min(pp.x + pp.y + pp.z + pp.w, 1.);
  float g = mix(1., .22, total) + 1.3 * (pp.x * smoothstep(.65, 1., abs(L.x)) + pp.y * .14 + pp.z * smoothstep(.45, 1.,
      bb) + pp.w * (1. - smoothstep(.12, .55, bb)));
  float chl = o.pig.x * (1. - .4 * age.x) * (1. - .9 * age.y) * mix(1., 1. - .85 * bb, petalness(o.fate));
  vec4 dye = passDye(o, L, chl); float fresh = o.turn.w > 0. ? 1. - smoothstep(0., 1., (uDay - o.born) / (o.slow * o.turn.w) * 1.3 - .3 * bb) : 0.;
  chl *= 1. - o.turn.z * fresh; dye += vec4(0., o.turn.y, o.turn.x, 0.) * fresh;
  vec3 K = chl * K_CHL + (o.pig.y + .5 * age.y + dye.y) * K_CAR + g * (o.pig.z * kAnt(o.acid) + o.pig.w * K_BET) + dye.z * kAnt(o.acid) + age.z * vec3(.42,
      .86, 1.55);
  return vec3(1., .97, .84) * exp(-K * 1.05) * o.trans * (1. - .4 * age.z) * (1. - smoothstep(.16, .36,
      o.thick)) * smoothstep(-.02, .05, L.y);
}
`;

// ---------------------------------------------------------------- programs. The petal uses the same ones, with its own shape and skin
export const organPrograms = (SHAPE, SKIN, PASS, KIND = 0) => ({
  vs: HEAD + LIGHT_VS + ORGAN + MOVES + SHAPE + /* glsl */`
in vec2 grid; in float aId; centroid out vec3 vP, vN, vT; centroid out vec4 vL; centroid out float vR; flat out int vId; flat out vec2 vLive;
void main() {
  int id = int(aId + .5); Organ o = organOf(id); Move m = moveOf(o); vec3 P, N, T; vec4 L;
  organPlace(o, m, grid, P, N, T, L); skyTile(id, vec2(grid.x > .49 && grid.x < .5 && o.thick < .3 ? .4375 : grid.x, grid.y), N);          // on the rim the tile holds the light of the lower face
  vP = P; vN = N; vT = T; vL = L; vR = gRound; vId = id; vLive = vec2(m.glow, m.blush);
  gl_Position = uVP * vec4(P, 1.);
}`,
  fs: HEAD + LIGHT_FS + ORGAN + PIGMENT + MARKED + TISSUE + STILL + DANCE_LIGHT + SHAPE + SKIN + /* glsl */`
uniform sampler2D uWet;                        // how wet each organ is, 64 in a row
// centroid: on the thin rim the middle of a pixel often lies outside the triangle, and what is guessed there is far off
centroid in vec3 vP, vN, vT; centroid in vec4 vL; centroid in float vR; flat in int vId; flat in vec2 vLive;
void main() {
  Organ o = organOf(vId); float z = length(uEye - vP); vec3 V = (uEye - vP) / z;
  // Where a thick rim turns over within a pixel or two, the normal between its corners is short and far off. Let it face the eye, or it sparkles like a string of beads
  float edge = 1. - smoothstep(.25, .97, length(vN));
  vec3 N = normalize(normalize(vN) + V * 1.6 * edge), T = normalize(vT - N * dot(vT, N));
  vec2 m = vec2(vL.x, vL.y * bladeAspect(o));
  gFoot = vec4(dFdx(m), dFdy(m)) * (1. + .5 * max(blurPx(z) - .5, 0.));
  float px = sqrt(length(gFoot.xy) * length(gFoot.zw)) + 1e-5;
  Surf s = organSkin(o, vL, vLive, px, vec4(vR, dFdx(vR), dFdy(vR), metresPerPixel(vP)), N, T, V);
  float wet = texelFetch(uWet, ivec2(vId & 63, vId >> 6), 0).r;
  if (wet > .01) { s.R *= 1. - .20 * wet; s.R *= mix(vec3(1.), s.R / max(max(s.R.r, max(s.R.g, s.R.b)), .02), .25 * wet);
    s.rough = mix(s.rough, .2, .55 * wet); s.spec = mix(s.spec, 1.1, .6 * wet); s.sheen *= 1. - .6 * wet; }
  s.sheen *= 1. - .7 * edge; s.spec *= 1. - .7 * edge;
  if (dot(N, V) < .03) N = normalize(N + V * (.03 - dot(N, V)));
  sEmit = sGlowC * sGlow + sDance; emit(shade(vP, N, V, s) + sEmit, z);
}`,
  shadowVs: HEAD + 'uniform mat4 uVP;\n' + ORGAN + PIGMENT + MARKED + MOVES + SHAPE + PASS + /* glsl */`
in vec2 grid; in float aId; out vec3 vPass;
void main() {
  Organ o = organOf(int(aId + .5)); vec3 P, N, T; vec4 L; Move m = moveOf(o); organPlace(o, m, grid, P, N, T, L);
  vPass = organPass(o, L); gl_Position = uVP * vec4(P, 1.);
}`,
  // A glint: a tiny facet somewhere on the blade, most often on its edge. It turns by itself and with the leaf it sits on, and for an instant it catches a lamp (GLINT in show.js). It is there for as long
  // as music plays, the sound only says how bright it is and how quickly the next one comes. KIND: 0 on leaves, 1 in flowers
  glintVs: HEAD + `const float KIND = ${KIND}.;\n` + ORGAN + MOVES + SAP + HUE + SHAPE + /* glsl */`
uniform mat4 uVP; uniform vec3 uEye; uniform vec4 uHalo, uFoc, uMany;
in vec2 grid; in float aId; out vec2 vQ; flat out vec4 vC; flat out vec3 vL; out vec4 vSkyF, vSkyB; out vec3 vSkyN;
void main() {
  vSkyF = vSkyB = vec4(0.); vSkyN = vec3(0.); vC = vec4(0.); vL = vec3(1.); vQ = vec2(0.); gl_Position = vec4(2., 2., 2., 1.);
  float n = aId + KIND * 2000., h1 = hash1(n * .317 + 1.), h2 = hash1(n * .731 + 2.), h3 = hash1(n * .193 + 3.), h4 = hash1(n * .539 + 4.), h5 = hash1(n * .871 + 5.); if (h4 > .05 + uMany.x / 260.) return;      // a seedling has few
  Organ o = organOf(int(h2 * max(uMany.x - 1., 0.) + .5)); if (abs(o.ride.w - KIND) > .5) o = organOf(int(h5 * max(uMany.x - 1., 0.) + .5)); if (abs(o.ride.w - KIND) > .5 || (uDay - o.born) / o.slow < .5) return;
  vec4 a = genOf(o.gen, 0), hat = hear(.55 + .42 * h1, .015 + .05 * h2); float beat = swing(a.x * .34, climb(o.ride.x, a.w) + after(o.ride, o.lean.w, o.nest) + .05).z;
  float turn = uFace.w * floor(80. + 240. * h3) * .01 + h4 * 125.66 + 1.1 * hat.w, flash = pow(max(sin(turn), 0.), 30.) * (.50 + 1.2 * hat.y + 1.7 * hat.z + 1.3 * beat) * uWild.x * (1. + .5 * uWild.z); if (flash < .02) return;
  Move m = moveOf(o); vec3 P, N, T; vec4 L; float edge = step(h1, .68); organPlace(o, m, vec2(mix(.06 + .38 * h3, h3 < .5 ? .012 : .488, edge), mix(o.stalk + .1, .98, sqrt(h5))), P, N, T, L); P += N * .002;
  vec3 c = pure(hueOf(h2 < .5 ? sapTint(o.gen) : sapDeep(o.gen), (h4 - .5) * (.7 + 1.2 * uWild.w))); float z = length(uEye - P), px = min(sqrt(flash), 1.7), R = min(6. + 46. * px * (.3 + .7 * h2 * h2) * mix(.75, 1., uWild.w), 3. + o.len * 1.6 / (z * uFoc.w));      // never larger than what it sits on
  vC = vec4(c, min(flash * 1.6, 1.9)); vL = vec3(max(R * .20, 1.), R, h1); vQ = (grid * 2. - 1.) * R; gl_Position = uVP * vec4(P, 1.); gl_Position.z -= .0022 * gl_Position.w; gl_Position.xy += vQ * z * uFoc.w * uHalo.xy;
}`,
  // the soft light of each organ goes into a small tile, 17 by 12, whenever the plant has grown
  tileVs: HEAD + /* glsl */`
in vec2 grid; in float aId; uniform vec2 uTs; flat out int vId; out vec2 vG;
void main() {
  int id = int(aId + .5); vId = id; vG = grid * vec2(17., 12.);
  vec2 p = (vec2(float(id % 120) * 17., float(id / 120) * 12.) + vG) * uTs; gl_Position = vec4(p * 2. - 1., 0., 1.);
}`,
  tileFs: HEAD + ROOM_SEEN + ORGAN + STILL + SHAPE + /* glsl */`
flat in int vId; in vec2 vG; layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
void main() {
  Organ o = organOf(vId); vec2 g = floor(vG) / vec2(16., 11.); vec3 P, N, T; vec4 L; organPlace(o, stillMove(), g, P, N, T, L);
  float th = o.wid * (.18 * o.thick + .27 * pow(o.thick, 6.)) * 1.6 + .0006; skySeen(P, N, th, o0, o1);
}`,
});
export const LEAF = organPrograms(LEAF_SHAPE, LEAF_SKIN, LEAF_PASS);
