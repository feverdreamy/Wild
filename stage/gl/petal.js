// Flowers: every organ of kind 1, from sepal to stigma.
// Same names as leaf.js: PETAL_SHAPE has organPlace() and organAt(), PETAL_SKIN has organSkin(), so water needs only one bead shader.
import { organPrograms } from './leaf.js';

// ---------------------------------------------------------------- shape
export const PETAL_SHAPE = /* glsl */`
#define PI 3.14159265
// how far a closed petal leans out before it curves over the bud. The grower uses the same number
const float BETA = .62;
struct Now { float size, open, old, wither, floral, width; };
// Size runs ahead of opening: a bud is nearly full length before it lets go
Now nowOf(Organ o) {
  Now n; float a = uDay - o.born, k = clamp(a / o.slow, 0., 1.);
  n.floral = smoothstep(.27, .38, o.fate);
  float g = 1. - pow(1. - min(k / mix(1., .92, n.floral), 1.), mix(2.2, 1.7, n.floral));
  n.size = max(g * mix(1., .84 + .16 * k, n.floral), .015);
  n.open = smoothstep(mix(.02, .56, n.floral), 1., k);
  float life = max(o.died - o.born, 1.);
  n.old = clamp((a - o.slow) / max(min(life, 200.) - o.slow, 1.), 0., 1.);
  n.wither = o.died > 1e8 ? 0. : smoothstep(o.died - min(9., .22 * life), o.died, uDay);
  n.width = o.wid * n.size * mix(1., .80, (1. - n.open) * n.floral) * (1. - .30 * n.wither * (1. - o.thick));
  return n;
}
float stamenness(float fate) { return smoothstep(1.3, 1.9, fate); }
float carpelness(float fate) { return smoothstep(2.4, 2.8, fate); }
// Path of the midrib from the base to v (5 point Gauss). Heading at v is t0 + k v^p + kc v + ks v v
vec2 ribPath(float v, float k, float p, float kc, float ks, float t0) {
  vec2 s = vec2(0.);
  for (int i = 0; i < 5; i++) {
    float x = i == 0 ? .04691 : i == 1 ? .23077 : i == 2 ? .5 : i == 3 ? .76923 : .95309;
    float w = i == 0 ? .11846 : i == 1 ? .23931 : i == 2 ? .28444 : i == 3 ? .23931 : .11846;
    float q = v * x, th = t0 + k * pow(q, p) + kc * q + ks * q * q; s += w * vec2(cos(th), sin(th));
  }
  return s * v;
}
float tipPower(float tip) { return tip < 0. ? .5 + .12 * tip : mix(.5, 1.7, tip); }
// Half width 0..1 along the blade
float petalHalf(Organ o, float t) {
  float m = clamp(o.widest, .06, .94), f;
  if (t < m) {
    float x = t / m, claw = mix(.05, .72, o.base * o.base) * (1. - step(.001, o.stalk) * .85);
    f = mix(claw, 1., pow(max(x * (2. - x), 0.), mix(1.5, .5, o.base)));
  } else { float x = (1. - t) / (1. - m); f = pow(max(x * (2. - x), 0.), tipPower(o.tip)); }
  if (o.lobeD > .001) f *= 1. - o.lobeD * (.5 + .5 * cos(2. * PI * (o.lobes * t + .15))) * smoothstep(0., .12,
      t) * (1. - smoothstep(.86, 1., t) * .6);
  return f;
}
// Radius of the closed bud at v: the egg that all its petals lie on
float budRadius(Organ o, Now n, float v) { float k = 2. * BETA; return o.len * n.size * ((cos(BETA - k * v) - cos(BETA)) / k + .05); }
// Half width in metres. In the bud every petal is wide enough to cover its neighbour's edge, and no wider than that
float petalWide(Organ o, Now n, float t, float v) {
  float hw = .5 * n.width * petalHalf(o, t), shut = (1. - n.open) * n.floral;
  if (o.fate < 1.3 && shut > 0.) { float R = budRadius(o, n, v); hw = mix(hw, clamp(hw, 1.30 * R, 2.35 * R), smoothstep(0.,
        .35, shut)); }
  return hw;
}
// Round tips: rows bend until the last lies along the margin, so nothing gathers in a point (see leaf.js)
void bendRows(Organ o, inout float u, inout float t) {
  float last = .84 * (1. - smoothstep(.22, .55, o.tip)) * (1. - smoothstep(.25, .45, o.thick)) * step(o.fate,
      1.3) * step(o.lobeD, .02);
  if (last < .01 || t <= 0.) return;
  float m = clamp(o.widest, .06, .94), from = m * .8, k = clamp((t - from) / (1. - from), 0., 1.), ie = 1. / tipPower(o.tip);
  if (k <= 0.) return;
  float rowEnd = m + (1. - m) * sqrt(max(1. - pow(last, ie), 0.)), here = m + (1. - m) * sqrt(max(1. - pow(abs(u) * last, ie), 0.));
  float straight = from + k * (rowEnd - from), bent = from + k * (here - from);
  float hw = petalHalf(o, straight);
  u = clamp(u * hw / max(petalHalf(o, min(bent, .9995)), 1e-3), -1., 1.); t = bent;
}
float stalkRadius(Organ o) {
  float s = stamenness(o.fate);
  return .5 * o.wid * mix(mix(.055, .10, o.thick), mix(.2, .34, o.thick), s) + .003 * o.len * (1. - s);
}
// One point. turn: 0..1 round the organ (first half upper face), v along the whole of it. Local space: +Y along, +Z upper face
vec3 petalPoint(Organ o, Now n, Move mv, float turn, float v, out float t, out float hw) {
  float ph = turn * 2. * PI, u = -cos(ph), sn = sin(ph), au = abs(u); sn *= step(.001, abs(sn));          // both faces meet in the rim
  float len = o.len * n.size, shut = 1. - n.open, st = o.stalk, flor = n.floral;
  float petal = petalness(o.fate), sta = stamenness(o.fate), car = carpelness(o.fate);
  float inBlade = step(st, v), rs = stalkRadius(o) * n.size;
  t = clamp((v - st) / max(1. - st, .001), 0., 1.);
  float f = petalHalf(o, t); hw = petalWide(o, n, t, v);
  float body = mix(.0058, .24, o.thick) * n.width, b = body * pow(max(f, 0.), mix(.6, .7, o.thick)) * mix(1.,
      .55 + .6 * smoothstep(0., .5, t), o.thick);
  // the stalk thins out into the blade
  float run = (1. - smoothstep(0., .42, t)) * rs * (1. - o.thick) * step(.001, st) * (1. - sta);
  if (sta > .5) b = hw * mix(.8, 1., car);
  // never thinner than a line on the screen, but a petal still closes in a point (a least width there leaves a square stump)
  float least = sta > .5 ? 1. : smoothstep(1., .96, t);
  float a = max(hw, max(.0002, uSlim) * least); b = max(b, max(.00014, uSlim * .5) * least) + run * .8;
  if (st > .001) {
    float vs = clamp(v / st, 0., 1.), r = rs * mix(1.18 - .3 * vs, mix(1.05, .62, vs), sta) * mix(.15, 1., max(sta, smoothstep(0., .28, vs)));          // the foot of a petal closes, or its cut end shows between two sepals
    r *= 1. + car * o.thick * 5. * smoothstep(-.02, .12, vs) * (1. - smoothstep(.22, .55, vs));        // the ovary
    if (inBlade < .5) { hw = a = b = r; t = 0.; } else if (sta < .5) { a = max(hw, r * (1. - smoothstep(0., .5, t))); hw = a; }
  }
  // cross-section: thin tissue keeps its thickness right out to a rounded rim
  float full = sign(sn) * pow(abs(sn), mix(.42, 1., max(o.thick, max(sta, 1. - inBlade))));
  float topK = sta > .5 || inBlade < .5 ? 1. : mix(1., .42, o.thick);
  float x = u * a, z = b * full * (sn > 0. ? topK : 1.);
  // two pollen sacs with a furrow
  if (sta > .5 && car < .5 && inBlade > .5) {
    z *= 1. - .55 * exp(-u * u / .035); x *= 1. + .12 * abs(sn);
    if (o.lobes > 4.5) { float c5 = 1. + .16 * cos(5. * ph); x = u * a * c5; z = b * sn * c5; }
  }
  if (car > .5 && inBlade > .5) { float q = max(o.lobes, 1.), c = 1. + o.lobeD * .8 * cos(q * ph) * smoothstep(0., .5, t);
    x = u * a * c; z = sn * b * c; }
  // heading along the organ
  float kc = shut * 2. * BETA * mix(.62, 1., flor) * (1. - sta * .4), dry = n.wither;
  float k = o.curl * mix(.25 * (1. - flor * (1. - sta)), 1., n.open) * (1. + .12 * n.old) + dry * (1. - o.thick) * mix(-.3,
      .9, petal) * (o.rnd - .1);
  float p = mix(1., 1.9, smoothstep(.15, -.25, o.curl)), drop = o.sag * (n.old * .8 + dry * .7);
  float t0 = o.closed * shut - drop * .55 + mv.open * (.35 + .65 * n.open), ks = -drop * .5 + mv.bend;
  float vv = v;
  if (o.tip < 0. && inBlade > .5 && sta < .5) vv += o.tip * .19 * (1. - smoothstep(0., .50, au * f)) * smoothstep(.5, 1.,
      t) * (1. - st);
  if (o.base > .72 && st > .001 && inBlade > .5 && sta < .5) vv -= (o.base - .72) * 1.35 * (1. - st) * smoothstep(0., .9,
      au) * (1. - smoothstep(0., .42, t));
  if (o.teeth > .02 && inBlade > .5 && o.fate < 1.2) {                                                  // a fringed or toothed margin
    float q = u * f * 5.5 + o.rnd * 9., saw = abs(fract(q) - .5) * 2., fine = abs(fract(q * 2.7 + .3) - .5) * 2.;
    vv -= o.teeth * (.05 + .13 * hash1(floor(q + .5) + 3.)) * (saw * .75 + fine * .45) * smoothstep(.62, 1.,
        max(t, au * t * 1.1)) * (1. - st);
  }
  // anther on its filament. base 1 = hinged in the middle
  if (sta > .5 && st > .001 && inBlade > .5) {
    vec2 s = ribPath(st, k, p, kc, ks, t0); float th = t0 + k * pow(st, p) + kc * st + ks * st * st + o.cup * n.open;
    vec2 d = vec2(cos(th), sin(th)), c = s * len + d * ((t - .5 * o.base) * (1. - st) * len);
    float tw = o.twist + mv.twist; vec2 q = vec2(x * cos(tw) - z * sin(tw), x * sin(tw) + z * cos(tw));
    return vec3(q.x, c.x - d.y * q.y, c.y + d.x * q.y);
  }
  vec2 s = ribPath(vv, k, p, kc, ks, t0); float th = t0 + k * pow(max(vv, 0.), p) + kc * vv + ks * vv * vv;
  if (sta < .5) {
    // cup. When shut the blade lies on the egg of the bud
    float R = max(budRadius(o, n, v), .0001), shutCup = min(hw / R, 2.5) * mix(.75, 1., flor);
    float cup = mix(o.cup * (.55 + .45 * sin(PI * min(t * .9 + .12, 1.))) * inBlade, shutCup,
        shut * inBlade) + dry * (1. - o.thick) * .9 * inBlade;
    if (abs(cup) > .01 && hw > .0001) {
      float r = hw / cup, an = x / r; vec2 q = vec2(sin(an) * r, (1. - cos(an)) * r), nn = vec2(-sin(an), cos(an));
      x = q.x + nn.x * z; z = q.y + nn.y * z;
    }
    // one edge under its neighbour, one edge over
    z += flor * inBlade * u * mix(mix(.06, .19, smoothstep(.15, .7, abs(o.cup))) * hw * petal * smoothstep(.0, .25, t), .06 * R, shut);
    // ruffle grows toward the margin
    float mg = 1. - (1. - au * au * au) * (1. - smoothstep(.45, 1., t) * mix(.25, 1., petal)), fr = o.rnd * 2. * PI;
    float wl = sin(2. * PI * t * (2.6 + 2. * o.rnd) + fr + (u > 0. ? 1.7 : 0.)) + .45 * sin(2. * PI * t * 6.1 + fr * 3. + u * 2.);
    float xn = mix(u, u * f, smoothstep(.5, .75, t));
    float wp = sin(xn * 4.6 + fr + t * 2.) + .5 * sin(xn * 10.3 - t * 5. + fr * 2.) + .22 * sin(xn * 21. + t * 8. + fr * 5.);
    // even a plain petal is not quite flat
    float am = o.ruffle + dry * .55 * (1. - o.thick) + .10 * petal * (1. - o.thick);
    z += am * .085 * n.width * mg * mix(wl, wp, petal) * inBlade * mix(1., .25, shut) * smoothstep(0., .2, t);
  }
  float tw = o.twist * v * n.open + dry * (o.rnd - .5) * 1.2 * v + mv.twist * v, ct = cos(tw), sw = sin(tw);
  vec2 q = vec2(x * ct - z * sw, x * sw + z * ct), d = vec2(cos(th), sin(th));
  return vec3(q.x, s.x * len - d.y * q.y, s.y * len + d.x * q.y);
}
float gRound = 0.;                              // see leaf.js
/** See leaf.js: the same arguments, the same meaning of L */
void organPlace(Organ o, Move mv, vec2 uv, out vec3 P, out vec3 N, out vec3 T, out vec4 L) {
  Now n = nowOf(o); float st = o.stalk, share = st > .001 ? mix(.22, .40, step(1.3, o.fate)) : 0., v;
  float turn = uv.x, u = -cos(turn * 2. * PI);
  if (uv.y < share - 1e-4) v = uv.y / share * st;
  else {
    float t = clamp((uv.y - share) / (1. - share), 0., 1.);
    t = o.fate > 1.3 && st > .001 ? t * t * (3. - 2. * t) : 1. - pow(1. - t, mix(1.15, 1.6, smoothstep(.1, .5, o.tip)));
    float u0 = u; bendRows(o, u, t); if (u != u0) { float q = acos(clamp(-u, -1., 1.)) / (2. * PI); turn = turn < .5 ? q : 1. - q; }
    v = st + (1. - st) * t;
  }
  const float e = .004, ev = .006; float t1, h1, t, hw;
  // the slope is taken a little inside, never across the joint
  float v0 = v > .985 ? .985 - ev : max(v - ev * .5, 0.), v1 = v0 + ev;
  if (st > .001) { if (v >= st && v0 < st) { v0 = st + .0004; v1 = v0 + ev; } else if (v < st && v1 >= st) {
      v1 = st - .0004; v0 = v1 - ev; } }
  float vm = min(v, .985); if (st > .001 && vm >= st) vm = max(vm, st + .004);
  vec3 p = vec3(0.), du = p, dv = p; t = hw = 0.;
  for (int i = 0; i < uLoop.x; i++) {                          // the point itself, two beside it round the organ, two along it
    vec2 at = i == 0 ? vec2(turn, v) : i == 1 ? vec2(turn + e, vm) : i == 2 ? vec2(turn - e, vm) : i == 3 ? vec2(turn,
        v1) : vec2(turn, v0);
    vec3 q = petalPoint(o, n, mv, at.x, at.y, t1, h1);
    if (i == 0) { p = q; t = t1; hw = h1; } else if (i == 1) du = q; else if (i == 2) du -= q; else if (i == 3) dv = q; else dv -= q;
  }
  vec3 nn = cross(du, dv); float l = length(nn); nn = l > 1e-14 ? nn / l : vec3(0., 0., turn < .5 ? 1. : -1.);
  vec4 q = mv.turn;
  P = o.pos + mv.shift + qrot(q, qrot(o.q, p)); N = qrot(q, qrot(o.q, nn));
  T = qrot(q, qrot(o.q, normalize(dv + vec3(0., 1e-9, 0.))));
  L = vec4(u * hw / (.5 * n.width), (v - st) / (1. - st), turn < .5 ? 1. : -1., hw);
}
float bladeAspect(Organ o) { Now n = nowOf(o); return o.len * n.size * (1. - o.stalk) / (.5 * n.width); }
void organAt(int id, vec2 uv, out vec3 P, out vec3 N, out vec3 T, out vec4 L) { Organ o = organOf(id);
  Move m = moveOf(o); organPlace(o, m, uv, P, N, T, L); }
`;

// ---------------------------------------------------------------- pigment of flowers, for skin and shadow
const FLOWER_PIGMENT = /* glsl */`
const vec3 F_CHL = vec3(1.42, .62, 2.05), F_CAR = vec3(.015, .28, 2.3), F_BET = vec3(.09, 2.05, .55);
vec3 fAnt(float a) {
  a = clamp(a, 0., 1.); vec3 r = vec3(.07, 2.05, 1.30), m = vec3(.46, 1.82, .52), b = vec3(1.70, .95, .14);
  return a < .5 ? mix(r, m, a * 2.) : mix(m, b, a * 2. - 1.);
}
`;

// ---------------------------------------------------------------- skin
export const PETAL_SKIN = FLOWER_PIGMENT + /* glsl */`
float sGlow = 0.; vec3 sGlowC = vec3(0.), sDance = vec3(0.);
Surf organSkin(Organ o, vec4 L, vec2 live, float px, vec4 way, inout vec3 N, vec3 T, vec3 V) {
  Now n = nowOf(o); Surf s;
  float petal = petalness(o.fate), sta = stamenness(o.fate), car3 = carpelness(o.fate), leaf = 1. - petal,
      thin = 1. - smoothstep(.2, .5, o.thick);
  float side = L.z, t = clamp(L.y, 0., 1.), blade = step(1e-4, L.y), v = o.stalk + L.y * (1. - o.stalk);
  float halfW = .5 * n.width, asp = o.len * n.size * (1. - o.stalk) / halfW;
  float hwr = max(sta > .5 ? L.w : petalWide(o, n, t, v), .0002) / halfW, u = clamp(L.x / hwr, -1., 1.), au = abs(u);
  vec2 m = vec2(L.x, t * asp); bool near = px < .05;

  Vein ve; ve.main = ve.fine = ve.h = ve.row = 0.; ve.gap = 1.; vec2 slope = vec2(0.);
  vec4 w1 = weave(m * .16 + o.rnd * 7.3, mat2(.16));
  if (sta < .5 && blade > .5) {
    ve = veinsAt(o, m, u, t, hwr, asp, leaf, petal, near);
    if (leaf > .02) ve.fine = max(ve.fine, w1.r * leaf * thin * .8 * (1. - ve.main));
#ifndef DESK
    if (px < .05) {
      float e = max(px * .8, .005), fade = smoothstep(.05, .025, px);
      float hx = veinsAt(o, m + vec2(e, 0.), clamp(u + e / hwr, -1., 1.), t, hwr, asp, leaf, petal, near).h, hy = veinsAt(o,
          m + vec2(0., e), u, t + e / asp, hwr, asp, leaf, petal, near).h;
      slope = clamp(vec2(hx, hy) - ve.h, -e * .4, e * .4) / e * fade;
      // petal skin: long cells side by side, each a little dome, so grazing light breaks into a fine sparkle
      mat2 G = mat2(1.15, 0., 0., .42); vec4 g = weaveN(G * m + o.rnd * 3., G);
      // the longer side counts, or a grazing margin breaks into dashes
      slope += g.ba * vec2(.12, .07) * petal * smoothstep(.035, .008, max(length(gFoot.xy), length(gFoot.zw)));
      // faint pleats along it
      mat2 S = mat2(.30, 0., 0., .055); slope += weaveN(S * m + o.rnd * 11., S).rg * vec2(.050,
          .012) * petal * smoothstep(.05, .02, px);
      vec2 c0 = m * .06 + o.rnd * 5.; float k0 = cloud(c0);
      slope += vec2(cloud(c0 + vec2(.01, 0.)) - k0, cloud(c0 + vec2(0., .01)) - k0) * 1.1;
      // drying, it creases along its length. Turned, or the noise looks woven
      if (n.wither > .01) {
        const mat2 C = mat2(.196, .060, -.055, .090); vec2 c1 = C * m + o.rnd * 7.; float k1 = cloud(c1), q = .012;
        slope += transpose(C) * vec2(cloud(c1 + vec2(q, 0.)) - k1, cloud(c1 + vec2(0., q)) - k1) / q * .34 * n.wither;
      }
    }
#endif
  }
  // the marking this lineage carries on its petals
  Mark mk = Mark(0., 0., vec2(0.));
  if (o.mark.x > 0. && sta < .5 && blade > .5) { mk = markAt(o, m, u, t, vec4(gFoot.x / hwr, gFoot.y / asp, gFoot.z / hwr, gFoot.w / asp), hwr, asp, ve, vec4(0.), w1.g - .5, leaf * thin, 0., petal, pixelOn(way.w / halfW, N, V));
    float k = smoothstep(0., .7, o.mark.x) * (1. - n.wither) * (side > 0. ? 1. : .6); mk.on *= k; mk.seam *= k; slope += mk.slope * k; }
  vec3 Tx = normalize(cross(T, N)) * side;
  N = normalize(N - (slope.x * Tx + slope.y * T) * side);

  float n1 = cloud(m * .10 + o.rnd * 9.), n2 = w1.g, fth = n2 - .5, vein = max(ve.main, ve.fine * .5);
  float chl = o.pig.x, car = o.pig.y, ant = o.pig.z, bet = o.pig.w; bool isBet = bet > ant + .001;
  // ---- where pigment gathers
  float ed = min((1. - au) * hwr, (1. - t) * asp * .9), wander = cloud(m * .055 + o.rnd * 31.);
  // the edge line swells, thins and in places fades out
  float ew = (.05 + .15 * min(abs(o.pat.x), 1.2)) * (.35 + 1.3 * wander);
  float E = (1. - smoothstep(ew * .20, ew * 1.45 + px, ed + fth * .10 - ve.main * .09)) * blade * smoothstep(.14, .40,
      wander + .22 * abs(o.pat.x));
  float tipM = smoothstep(.45, 1., t + (n1 - .5) * .16 + vein * .06) * blade;
  float B = 1. - smoothstep(.14, .46, t + .10 * u * u + fth * .16 - vein * .13), Vn = ve.main;
  float mark = 0.;
  // flames that run out from the claw
  if (petal > .5 && sta < .5 && abs(o.stripes) > .01) {
    float k = .5 + .5 * cos(u * 9.4 + sin(t * 5. + o.rnd * 9.) * .25 + (n1 - .5) * 1.8), soft = .10 + px * 1.6;
    mark = smoothstep(.61 - soft, .61 + soft, k + fth * .7 + vein * .12) * smoothstep(0., .1, t);
  }
  // banded threads
  if (o.fate > 1.2 && o.fate < 1.9) mark = smoothstep(.35, .5, abs(fract(t * 9. + .1 * n1) - .5) * 2.) * smoothstep(.72, .6,
      t);
  if (petal < .5 && o.stripes > .01) { float soft = .17 + px;
    mark = smoothstep(.62 - soft, .62 + soft, .5 + .5 * cos(u * 8. + o.rnd * 6. + (n1 - .5) * 1.5 + sin(t * 3.))); }
  float spot = 0., check = 0.;
  if (petal > .5 && o.spots > .55 && o.stripes > .45) {                                                 // a chequered fritillary
    float c = sin((u * 6. + .5 * (n1 - .5) + .2 * sin(t * 13.)) * PI) * sin((t * 13. + .8 * (n1 - .5) + .2 * sin(u * 7.)) * PI), soft = .30 + px * 7.;
    check = mark = smoothstep(-soft, soft, c + fth * .3) * .5 * smoothstep(1.02, .7, t);
  } else if (abs(o.spots) > .01 && sta < .5) {
    float dens = petal > .5 ? smoothstep(.80, .25, t) : .8;
    spot = freckles(o, m, dens * (.35 + abs(o.spots)), petal > .5 ? smoothstep(1., .6, au) : 1., mix(vec2(4.5, 2.8),
        vec2(6.6, 4.2), petal), px) * blade;
  }
  float half_ = o.sector > .01 ? smoothstep(-.03, .03, u * .5 + .5 - (1. - o.sector) + (n1 - .5) * .08) : 0.;
  // the red, purple and blue lie where the pattern genes put them
  vec4 pp = max(o.pat, 0.), pn = max(-o.pat, 0.);
  float pos = dot(vec4(E, Vn, tipM, B), pp * vec4(.95, .62, .9, 1.35)) + spot * max(o.spots,
      0.) * (check > 0. ? 0. : 1.3) + mark * max(o.stripes, 0.) * petal;
  float neg = max(clamp(max(max(E * pn.x, Vn * pn.y), max(tipM * pn.z, B * pn.w)), 0., 1.), spot * max(-o.spots, 0.));
  float P = max(ant, bet) * (1. - neg * .97), add = pos * (isBet ? 1.35 : mix(1.35, 2.0, petal));
  if (side < 0.) { P *= mix(.9, .74, petal); if (o.sector < 0.) add -= o.sector * mix(1.7, 1., petal) * (1. - .7 * Vn); }
  P = (P + add) * (.88 + .24 * n1);
  Dye dye = Dye(0., 0., 0., 0.);
  if (o.mark.x > 0.) { dye = dyeOf(o); float k = mk.on, less = 1. + min(dye.green, 0.) * k; P = P * less + (dye.red * k + .4 * max(mk.seam, 0.)) * (isBet ? 1. : 1.25) * (.85 + .3 * n1 + .35 * Vn); car *= .15 + .85 * less;
    P *= 1. - .7 * max(-mk.seam, 0.); }
  // the passage from leaf to petal: green holds out longest along the midrib and at the tip
  float mid = smoothstep(.08, .30, o.fate) * (1. - smoothstep(.62, .95, o.fate));
  float hold = clamp(1.10 - 1.9 * au + .9 * smoothstep(.6, 1., t) + fth * .7 + vein * .4, 0., 1.6);
  chl *= mix(1., hold * 1.25, mid); P *= mix(1., 1.35 - .6 * hold, mid);
  if (petal > .5 && sta < .5) { chl *= mix(1., B * .9 + Vn * .35 * (1. - t) + .25, .55); if (side < 0.) chl *= 1.35; }
  // blush: pigment comes up the veins and into the edge on the beat
  float up = live.y * (1.1 * Vn + .5 * (1. - smoothstep(0., .3, ed)) + .12) * blade; P += up; chl *= 1. - .6 * clamp(up, 0., 1.);
  // age
  float young = 1. - n.open;
  if (petal < .5) { chl *= mix(1., .55, young) * (1. - .92 * n.wither); P += young * min(P * 1.6 + .10, 1.3) * thin;
    car += .4 * n.wither; }
  else if (sta < .5) { chl += young * .42 * mix(1., .4, t) * mix(1., .35, smoothstep(0., 1.5, P));
    P *= 1. - .22 * n.old - .25 * young; }
  // white variegation on leafy parts
  if (petal < .5) {
    chl *= (1. - .93 * half_) * (1. - .85 * mark * max(o.stripes, 0.)) * (1. - .9 * E * pn.x) * (1. - .7 * max(Vn,
        ve.fine) * pn.y) * (1. - .75 * spot * max(-o.spots, 0.));
    if (side < 0.) chl *= .66;
  }
  chl *= .90 + .20 * n2;
  if (petal < .5 && o.mark.x > 0.) chl = chl * (1. + min(dye.green, 0.) * mk.on) + max(dye.green, 0.) * mk.on;
  // a flower turns bluer as it ages
  float acid = o.acid + (petal > .5 ? .13 * n.old - .05 * young : 0.) + .07 * (n1 - .5);
  // and some go on changing for as long as they are open: yesterday, today and tomorrow. It starts at the margin
  float late = petal > .5 && sta < .5 ? smoothstep(.0, 1., n.old * 1.35 - .25 * (1. - t) + .10 * fth) : 0.;
  P = max(P * (1. - clamp(o.turn.z, 0., 1.) * late) + o.turn.x * late * (.75 + .5 * n1), 0.); car = max(car + o.turn.y * late, 0.); acid += o.turn.w * late;
  // stacked pigment goes to velvet
  vec3 A = F_CHL * chl + F_CAR * car + (isBet ? F_BET : fAnt(acid)) * P + vec3(.40, .26, .30) * max(P - 2.2, 0.) * .8;
  A = mix(A, A * .45 + mix(vec3(.62, 1.05, 1.75), vec3(.40, .70, 1.15), petal), n.wither * mix(.95, .72, petal));
  if (petal < .5) A *= 1. - .30 * Vn * thin - .12 * ve.fine * thin;

  // ---- colour thrown back and let through
  vec3 tissue = mix(mix(vec3(.70, .72, .64), vec3(.885, .876, .858), petal), vec3(.76, .78, .70), o.thick * leaf);
  // no petal swallows a colour completely: this is what keeps violet from neon
  s.R = tissue * exp(-A * .95) + vec3(.020, .021, .022) * petal;
  float pale = petal * exp(-dot(A, vec3(.5))) * (1. - sta), rim = 1. - smoothstep(0., .16, ed);
  // a pale petal gets a deeper margin, so it never melts into a white wall
  s.R *= mix(vec3(1.), pow(max(s.R, .02), vec3(.55)) * vec3(.93, .94, .88), pale * rim * .55);
  s.R *= 1. - pale * .10 * Vn;
  float body = mix(1., .55, B * petal) * (1. - .28 * Vn) * (1. - .30 * rim * petal);
  s.T = exp(-A * 1.02) * mix(vec3(.95, 1., .72), vec3(1., .985, .95), petal) * o.trans * body * mix(.62, .92,
      petal) * mix(1., .35, o.thick);
  s.R *= 1. - .22 * o.trans * petal;
  float wax = o.wax * mix(1., .35, petal) * (.70 + .5 * n2) * mix(.85, 1., smoothstep(0., .5, t)) * (1. - n.wither) * (1. - sta);
  s.R = mix(s.R, vec3(.60, .69, .71) * mix(vec3(1.), exp(-A * .4), .5), wax * .5);
  float nv = clamp(dot(N, V), 0., 1.), lum = dot(s.R, vec3(.3, .5, .2)), dark = 1. - smoothstep(.03, .14, lum);
  s.rough = clamp(mix(.72, .20, o.gloss) + .22 * wax + .08 * petal, .16, .95); s.spec = mix(.60, 1., o.gloss) * (1. - .6 * wax);
  // cells that happen to face the light
  float dust = weave(m * vec2(1.15, .42) + o.rnd * 3., mat2(1.15, 0., 0., .42)).a;
  s.sheen = mix(.14 + .5 * o.hairs, .34 + .9 * smoothstep(.55, .9, dust) * smoothstep(.03, .007, max(length(gFoot.xy),
      length(gFoot.zw))), petal) + .35 * dark + .25 * wax;
  s.sheenC = mix(vec3(.88, .91, .95), sqrt(max(s.R, 0.)), mix(.45, .65, petal) * (1. - .4 * dark)); s.irid = o.irid * (1. - wax);
  s.ao = mix(1., .80, (1. - smoothstep(0., .22, t)) * petal * thin);
  // on the side away from the window the shadow is looked up through the tissue: a petal that shades itself does it in torn steps, just where light should glow through
  sWrap = mix(.12, .22, petal); sBleed = .35 * petal; sLift = (.0014 + .012 * o.wid) * (dot(vSkyN, uKeyD) < 0. ? -1. : 1.);

  if (sta > .5) {                                                                                       // filament, pollen, stigma
    vec4 g = weave(vec2(u * 1.1, t * asp) * .9 + o.rnd, mat2(.9)); float grit = g.a;
    if (car3 < .5) {
      vec3 thread = F_CHL * .035 * (1. - blade) + (isBet ? F_BET : fAnt(acid)) * ant * .5,
          pollen = exp(-(F_CAR * car + fAnt(o.acid) * ant + F_CHL * chl * .6));
      if (o.stalk > .3) s.R = mix(vec3(.92, .91, .86) * exp(-thread - F_CAR * car * .10), vec3(.94, .90,
          .80) * pollen * (.72 + .45 * grit), blade);
      s.T = mix(sqrt(max(s.R, 0.)), s.R, .5) * mix(.50, .15, blade); s.rough = mix(.40, .9, blade);
      s.spec = mix(.9, .25, blade); s.sheen = .2;
      if (blade > .5) s.R *= 1. - .35 * exp(-u * u / .02);
    } else { s.rough = mix(.38, .24, blade); s.spec = 1.; s.T = sqrt(max(s.R, 0.)) * .3; s.sheen = .2 + .3 * blade; }
#ifndef DESK
    vec4 gn = weaveN(vec2(u * 1.1, t * asp) * .9 + o.rnd, mat2(.9));
    N = normalize(N - (gn.b * Tx + gn.a * T) * .35 * blade * smoothstep(.04, .01, px));
#endif
    s.R = mix(s.R, s.R * vec3(.55, .42, .28), n.wither); s.ao = 1.;
  }
  // a soft light held in thin tissue, strongest along the veins and the edge
  sGlow = .74 * live.x * (.20 + .85 * ve.main + .55 * (1. - smoothstep(0., .20, ed)) + .5 * B) * mix(1., .4, o.thick);
  sDance = danceLight(o, t, u, ed, px, .75 * ve.main + .45 * B * B, .5 * ve.fine, o.thick) * (1. - .7 * n.wither);
  vec3 own = exp(-A * .8); sGlowC = mix(own / max(max(own.r, max(own.g, own.b)), .02), vec3(1., .96, .90), .22);
  return s;
}
`;
export const PETAL_PASS = FLOWER_PIGMENT + /* glsl */`
vec3 organPass(Organ o, vec4 L) {
  if (o.fate > 1.3 || o.thick > .36) return vec3(0.);
  Now n = nowOf(o); float petal = petalness(o.fate), t = clamp(L.y, 0., 1.); bool isBet = o.pig.w > o.pig.z;
  vec4 pp = max(o.pat, 0.); float P = max(o.pig.z, o.pig.w) + 1.6 * (pp.x * smoothstep(.75, 1.,
      abs(L.x)) * .6 + pp.y * .12 + pp.z * smoothstep(.5, 1., t) * .8 + pp.w * (1. - smoothstep(.14, .46, t)) * 1.2);
  P += .35 * max(o.spots, 0.) * smoothstep(.8, .25, t) + .5 * max(o.stripes, 0.) * petal;
  float car = o.pig.y, acid = o.acid, late = petal > .5 ? smoothstep(0., 1., n.old * 1.35 - .25 * (1. - t)) : 0.;
  if (o.mark.x > 0. && L.y > 0.) { Dye d = dyeOf(o); float hw = max(petalWide(o, n, t, o.stalk + t * (1. - o.stalk)) / (.5 * n.width), 1e-3);
    float k = markedAt(o, clamp(L.x / hw, -1., 1.), t, 3.) * smoothstep(0., .7, o.mark.x), less = 1. + min(d.green, 0.) * k; P = P * less + d.red * k; car *= .15 + .85 * less; }
  P = max(P * (1. - clamp(o.turn.z, 0., 1.) * late) + o.turn.x * late, 0.); car = max(car + o.turn.y * late, 0.); acid += o.turn.w * late;
  vec3 A = F_CHL * o.pig.x * mix(1., .4, petal) + F_CAR * car + (isBet ? F_BET : fAnt(acid)) * P;
  return exp(-A * 1.02) * o.trans * mix(.62, .92, petal) * (1. - .5 * n.wither) * (1. - smoothstep(.16, .36,
      o.thick)) * smoothstep(-.02, .05, L.y);
}
`;
export const PETAL = organPrograms(PETAL_SHAPE, PETAL_SKIN, PETAL_PASS, 1);
