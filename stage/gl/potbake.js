// What the fancy pots are made of. Every kind is baked in up to three steps on the graphics card, for the whole pot small, and for the part the
// eye is close to as large as needed:
//   PAINT   the strips of stage/potart.js, drawn into two pictures of plain numbers (pigment, gold, height ...)
//   form    how high the surface stands, and what the next step wants to know, one shader per kind
//   skin    what the pot shader reads: colour and metal | slope | shine, height and two spare numbers
// Every program here writes into one picture only. With several at once the driver compiles it a second time when it is first drawn, and the desk stands still.
import { TILE } from './stem.js';

export const PAINT_VS = /* glsl */`precision highp float;
in vec2 aP; in vec4 aQ; in float aI; uniform vec4 uWin; uniform highp sampler2D uHow; out vec4 vQ; flat out vec4 vV, vV2, vW;
void main() { vQ = aQ; int i = int(aI + .5); ivec2 a = ivec2((i % 512) * 3, i / 512); vV = texelFetch(uHow, a, 0); vV2 = texelFetch(uHow, a + ivec2(1, 0), 0); vW = texelFetch(uHow, a + ivec2(2, 0), 0); gl_Position = vec4((aP - uWin.xy) / uWin.zw * 2. - 1., 0., 1.); }`;
export const PAINT_FS = /* glsl */`precision highp float;
in vec4 vQ; flat in vec4 vV, vV2, vW; out vec4 o;
// vQ: metres across, half width, 0..1 along, metres to a blunt end. vV: three numbers, how much it hides. vV2: height, metal, spare, random.
// vW: darker at its edge (or, below 0: a slanted cut so many metres wide), change along it, roundness, ends: 1 round, 0 square, -1 fading out, 2 a drop, 3 a blow
#define sat(x) clamp(x, 0., 1.)
void main() {
  if (vW.w > 1.5) {
    vec2 p = vec2(vQ.x, vQ.w); float px = max(length(vec2(dFdx(p.x), dFdy(p.x))), 1e-7), l = length(p), r = vQ.y;
    if (vW.w > 2.5) { o = vec4(vV2.x * max(vW.z - l * l / (r * r), 0.), 0., 0., 0.); return; }   // a blow with a round hammer: how deep it went. The deepest counts, so two of them meet in one low ridge
    // a drop. What several of them add up to is a height with round necks between those that touch
    #if PART == 0
      float k = max(.00025, .6 * px), e = exp(min(r - l, .0016) / k); o = vec4(e, e * max(r - l, 0.) * 60., e * vV.r, 0.);
    #else
      float R = max(r, .6 * px), e = exp(min(r - l, 0.) / .0013); o = vec4(clamp(.5 + (R - l) / px, 0., 1.) * r * r / (R * R), e, e * vV.r, 0.);      // and once more, much softer, for the light round them
    #endif
    return;
  }
  float x = vQ.x, hw = vQ.y; vec2 gx = vec2(dFdx(x), dFdy(x)), gw = vec2(dFdx(hw), dFdy(hw));
  // exactly how much of this texel the stroke covers, however thin it is
  float a = max(length(gx + gw), 1e-8), b = max(length(gx - gw), 1e-8), cov = sat(sat((x + hw) / a + .5) + sat((hw - x) / b + .5) - 1.);
  float e = vQ.w, ee = max(length(vec2(dFdx(e), dFdy(e))), 1e-8); if (vW.w > .5) { if (e < 0.) { cov *= sat((hw - length(vec2(x, e))) / max(a, ee) + .5); x = length(vec2(x, e)); } } else cov *= vW.w < -.5 ? smoothstep(0., 1., e) : sat(e / ee + .5); if (cov <= 0.) discard;
  float d = max(hw - abs(x), 0.), t = sat(abs(x) / max(hw, 1e-6)), pool = exp(-d / .0010) + .5 * exp(-d / .0032), k = (1. + vW.x * pool) * (1. + vW.y * (vQ.z - .5) * 2.), round_ = mix(1., mix(sqrt(max(1. - t * t, 0.)), .785, smoothstep(.35, 1.1, max(a, b) / max(hw, 1e-6))), vW.z); if (vW.x < 0.) { k = 1.; round_ = sat(d / -vW.x); }
  #if PART == 0
    o = vec4(vV.rgb * k, vV.a) * cov;
  #else
    o = vec4(vV2.x * round_, vV2.y, vV2.z * k, vV.a) * cov;
  #endif
}`;

const BAKE = /* glsl */`precision highp float; precision highp int; precision highp sampler2D;
${TILE}
#define sat(x) clamp(x, 0., 1.)
in vec2 vUv; uniform vec4 uWin, uSheet;        // the part of the pot: from u v, wide, high | metres round, metres up, metres per texel, seed
uniform sampler2D uWall, uP0, uP1, uForm; uniform vec4 uZone; uniform vec3 uCol[6]; uniform vec4 uKnob[3]; uniform vec2 uPixel;
vec2 U, M; float round_, E; int S;             // place 0..1, place in metres of the sheet, metres round here, size of a texel, seed
void place() { U = uWin.xy + vUv * uWin.zw; M = U * uSheet.xy; vec4 w = texture(uWall, vec2(clamp(U.y, .004, .996), .5)); round_ = 6.2831853 * w.r; E = uSheet.z; S = int(uSheet.w); }
vec2 step_(float metres) { return metres / (uWin.zw * vec2(round_, uSheet.y)); }     // metres to a step in the picture
vec4 at_(sampler2D t, vec2 metres) { return textureLod(t, vUv + metres / (uWin.zw * vec2(round_, uSheet.y)), 0.); }
/** The picture seen through something that spreads it this many metres. Thirteen looks on two rings, so that what is laid into gold stays round and has no steps */
vec4 soft(sampler2D t, float r) {
  float l = max(log2(r / E) - .65, 0.); vec2 s = step_(r); vec4 c = textureLod(t, vUv, l) * .16;
  for (int i = 0; i < 6; i++) { float a = float(i) * 1.0471976; vec2 d = vec2(cos(a), sin(a)); c += .085 * textureLod(t, vUv + s * d * .5, l) + .055 * textureLod(t, vUv + s * vec2(d.x * .866 - d.y * .5, d.x * .5 + d.y * .866), l); } return c;
}
// noise with a grain of so many metres. What is finer than the picture is left out, so nothing glitters
float grain(float cell, int s) { float n = max(round(uSheet.x / cell), 3.); return mix(.5, tnoise(vec2(U.x * n, M.y / cell), ivec2(int(n), 8192), s + S), smoothstep(1.2, 2.6, cell / E)); }
float cloud2(float cell, int s) { return (grain(cell, s) + .5 * grain(cell * .5, s + 1)) / 1.5; }
float cloud4(float cell, int s) { return (grain(cell, s) + .52 * grain(cell * .5, s + 1) + .27 * grain(cell * .25, s + 2) + .14 * grain(cell * .125, s + 3)) / 1.93; }
float streak(float wide, float high, int s) { float n = max(round(uSheet.x / wide), 3.); return tnoise(vec2(U.x * n, M.y / high), ivec2(int(n), 8192), s + S); }
float line_(float y, float at, float w) { return sat((w - abs(y - at)) / E + .5); }
`;
export const FORM = body => BAKE + /* glsl */`layout(location = 0) out vec4 o;
${body}
void main() { place(); o = form(); }`;
export const SKIN = body => BAKE + /* glsl */`out vec4 o;
// colour, metal, shine 0..1, two spare numbers
struct Skin { vec3 R; float metal, shine, a, b; };
${body}
void main() {
  place(); vec4 f = textureLod(uForm, vUv, 0.); Skin s = skin(f);
  #if PART == 0
    float d = (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255.; o = vec4(sqrt(max(s.R, 0.)) + d, s.metal);
  #else
    o = vec4(s.shine, sat(f.r / uZone.w + .5), s.a, s.b);
  #endif
}`;
/** How steep the form is, in metres to a metre, and beside it the square of that, so that the smaller sizes know how rough they are. The same for all kinds. */
export const SLOPE = /* glsl */`precision highp float; in vec2 vUv; uniform sampler2D uForm, uWall; uniform vec4 uWin, uSheet; uniform vec2 uPixel; out vec4 o;
#define h(x, y) textureLod(uForm, vUv + uPixel * vec2(x, y), 0.).r
void main() {
  float r = texture(uWall, vec2(clamp(uWin.y + vUv.y * uWin.w, .004, .996), .5)).r, a = h(-1., -1.), b = h(1., -1.), c = h(-1., 1.), d = h(1., 1.);      // the corners count too, or slanted edges have steps
  vec2 g = vec2(b + d - a - c, c + d - a - b) * .1875 + vec2(h(1., 0.) - h(-1., 0.), h(0., 1.) - h(0., -1.)) * .625; g /= 2. * uPixel * uWin.zw * vec2(6.2831853 * r, uSheet.y); o = vec4(g, dot(g, g), 1.);
}`;

const CRYSTAL = /* glsl */`struct Crystal { float have, cover, t, ray, fan, halo, a, hue, seam, seed; };
struct Seed { float t, late; vec2 at, o, r; };       // when it reaches a place, when it began, where that was, the way from there, two random numbers
Seed reach(ivec2 c, vec2 q, float n, float most, vec2 warp) {
  Seed s; s.t = 1e3; s.late = 0.; s.at = s.r = vec2(0.); s.o = vec2(1e-4); vec2 r = rnd2(c, ivec2(int(n), 8192), S + 3), p = rnd2(c, ivec2(int(n), 8192), S + 4); if (r.x > uKnob[0].y) return s;
  // the glaze runs while they grow, so they are a little longer than wide. Each began as a short rod and opened at its two ends, so it is widest along one line
  s.at = vec2(c) + .5 + (p - .5) * .9; s.o = (q - s.at) * vec2(round_ / uSheet.x, .93) * uKnob[0].x; s.late = most * mix(.12, .88, r.y); s.r = vec2(fract(r.y * 91.7), p.x * 40.);
  float l = length(s.o), x = dot(s.o, vec2(cos(s.r.y), sin(s.r.y))) / max(l, 1e-5); s.t = s.late + l * (1. + .20 * (1. - x * x)) + dot(s.o, warp) / max(l, .004); return s;
}
Crystal crystals() {
  // all grow equally fast and stop together when the kiln cools; only some start later. So none lies inside another, and where two meet there is a seam
  float cell = uKnob[0].x, most = cell * 1.12, n = max(round(uSheet.x / cell), 4.); vec2 q = vec2(U.x * n, M.y / cell), id = floor(q); Seed one, two; one.t = two.t = 1e3; one.late = 0.; one.o = vec2(1e-4); one.r = one.at = vec2(0.); two = one;
  vec2 warp = (vec2(cloud2(.013, 51), cloud2(.013, 52)) - .5) * .0034 + (vec2(grain(.0017, 53), grain(.0017, 54)) - .5) * .0008;       // no seam is drawn with a ruler, but needles are straight
  for (int j = 0; j < 25; j++) { Seed s = reach(ivec2(id) + ivec2(j % 5 - 2, j / 5 - 2), q, n, most, warp); if (s.t < one.t) { two = one; one = s; } else if (s.t < two.t) two = s; }
  // where another came by before it had really begun, there is none. What is left of it would lie in the other like a chip
  if (one.late > most * .3) for (int j = 0; j < 25; j++) { Seed s = reach(ivec2(floor(one.at)) + ivec2(j % 5 - 2, j / 5 - 2), one.at, n, most, vec2(0.)); if (s.t < one.late + .010 && distance(s.at, one.at) > .001) { one = two; two.t = 1e3; break; } }
  vec2 o1 = one.o, r1 = one.r; float late1 = one.late, d = length(o1), a = atan(o1.y, o1.x), turn = a / 6.2831853 + .5, axis = dot(o1, vec2(cos(r1.y), sin(r1.y))) / max(d, 1e-5), R1 = (most - late1) / (1. + .20 * (1. - axis * axis));
  // needles: as many round the middle as there is room for, always about as wide as each other, so they fork as the crystal grows
  float ray = 0., fine = 0.; for (int k = 0; k < 2; k++) {
    float w = k == 0 ? uKnob[0].w : uKnob[0].w * .30, lod = log2(max(d, w) / w), l0 = floor(lod), see = smoothstep(1.6, 3.6, w * 1.2 / E), v = 0.;
    for (int i = 0; i < 2; i++) { float m = 5. * exp2(l0 + float(i)); v += tnoise(vec2(turn * m, d / most * 1.6 + r1.x * 9.), ivec2(int(m), 64), S + 9 + 7 * k + int(l0) + i) * (i == 0 ? 1. - (lod - l0) : lod - l0); }
    v = mix(.5, v, see); if (k == 0) ray = v; else fine = v; }
  // they gather in sheaves that lie over each other like silk, and those are what one sees from the desk
  float s1 = tnoise(vec2(turn * 9., r1.x * 9. + d * 5.), ivec2(9, 64), S + 23), s2 = tnoise(vec2(turn * 23., r1.x * 17. + d * 11.), ivec2(23, 64), S + 29), sheaf = smoothstep(.22, .78, .58 * s1 + .42 * s2); ray = smoothstep(.26, .74, ray * .52 + fine * .48);
  // near the rim the glaze is too thin for them, and at the foot it ran off
  float edge = .030 * smoothstep(uZone.x + .016, uZone.x * .7, M.y) + .020 * smoothstep(uSheet.y - .024, uSheet.y - .008, M.y);
  // toward its edge a crystal turns to glass. Needle after needle ends, each at a length of its own, and single ones reach out into the glaze.
  // From the desk that would only be a blur: there no needle is seen, so the sheaves do it, dark between and light on top, and end like petals
  float afar = smoothstep(.00035, .0009, E); Crystal k; float R = R1 * (1. + mix(.13, .24, afar) * (s2 - .5) + .07 * (ray - .5)) - edge + (.0050 * pow(ray, 5.) + .0016 * (fine - .5)) * smoothstep(0., .012, d); k.t = sat(d / max(R, 1e-4)); k.have = sat((R - d) / (1.5 * E + .0004) + .5) * smoothstep(.004, .010, R1 - edge);
  k.cover = k.have * mix(1., mix(mix(.16, .52, ray), .30 + .65 * sheaf, afar), uKnob[0].z * smoothstep(.35, 1., k.t + .12 * (sheaf - .5))) * mix(.88, 1., sheaf) * mix(mix(.30, .92, afar), 1., smoothstep(0., .0050, R - d));
  k.ray = ray; k.fan = mix(.5, 1., axis * axis) * mix(mix(.55, .20, afar), mix(1.15, 1.35, afar), sheaf); k.a = a + (s1 - .5) * 1.3 + (s2 - .5) * .9 + (ray - .5) * .22; k.hue = r1.x; k.seam = (1. - smoothstep(0., 2. * E + .0010, two.t - one.t)) * k.have; k.halo = (1. - k.have) * exp(-max(d + edge - R1, 0.) / .0075);
  k.seed = exp(-pow(d * d * max(1. - axis * axis, 0.) / (.0000012 + E * E), .8) - pow(d * axis / .0065, 2.)); return k;
}`;

// uZone: top of the foot, shoulder, neck (metres up the wall), span of heights. bleed: how far soft() reaches at most, in metres
export const KIND = {
  // ---- cobalt under a deep clear glaze. P0.r is how much pigment lies there
  china: {
    bleed: .0040,
    form: /* glsl */`vec4 form() {
      float d = textureLod(uP0, vUv, 0.).r, near = soft(uP0, .00065).r, wide = soft(uP0, .0040).r;
      d = mix(d, near, .40) + .045 * wide;                                       // it creeps a little into the melting glaze
      d *= .80 + .40 * cloud4(.011, 3);                                          // and lies as unevenly as the water that carried it
      float g = smoothstep(.52, .92, cloud2(.0017, 11)); d += 1.0 * g * g * smoothstep(.8, 1.7, near);        // where it is heaped, iron comes through dark
      return vec4(.00011 * cloud2(.050, 21) + .000010 * grain(.0045, 25), d, 0., 1.);
    }`,
    skin: /* glsl */`Skin skin(vec4 f) {
      float deep = .55 * smoothstep(uZone.x + .012, uZone.x, M.y) + .30 * smoothstep(uZone.z - .010, uZone.z + .004, M.y) * smoothstep(uSheet.y, uSheet.y - .012, M.y) + .30 * (cloud2(.09, 31) - .5);
      vec3 body = mix(uCol[0], uCol[1], sat(deep + .25)); vec3 c = body * exp(-f.g * uCol[2]); c = mix(c, vec3(.010, .013, .030), .5 * smoothstep(2.2, 4.2, f.g));
      float bare = 1. - smoothstep(.0022, .0034, M.y + (cloud2(.02, 41) - .5) * .0016); c = mix(c, uCol[3] * (.86 + .28 * grain(.0016, 44)), bare);
      return Skin(c, 0., 1. - bare, 0., 0.); }`,
  },

  // ---- white and gold. P0.r gold, .g which gold, .b the coloured band
  gilded: {
    bleed: .0016,
    form: /* glsl */`vec4 form() {
      vec4 p = textureLod(uP0, vUv, 0.), q = textureLod(uP1, vUv, 0.); float band = smoothstep(uSheet.y - .020, uSheet.y - .004, M.y) + smoothstep(uZone.x * .5, 0., M.y);
      // gold is thin: rubbed through here and there, most of all where hands and shelves touch it
      float worn = .6 * smoothstep(.75, .88, cloud4(.013, 5) + .10 * band * smoothstep(.45, .7, cloud2(.05, 8))), gold = p.r * mix(1., p.r, .8 * smoothstep(.0006, .0003, E)) * (1. - .9 * worn * mix(.45, 1., sat(band))), up = mix(q.r, soft(uP1, max(.00020, 2.3 * E)).r, .94);
      // the petals are dusted with gold, thick at the heart and thinner outward: from close one sees the grains
      float grit = smoothstep(1.3, 2.6, .0007 / E), some = q.b * mix(.80, 1.12, cloud2(.009, 28)), dust = mix(some * some * 1.05, smoothstep(1.02 - some, 1.22 - some * .9, mix(.5, .5 * (grain(.0009, 90) + grain(.00045, 91)), grit) + .20), grit) * step(.004, some); dust *= 1. - p.r;
      return vec4(.00010 * cloud2(.055, 21) + up * .8 + gold * (.000022 * grain(.0030, 25) + .00050 * cloud2(.021, 26)) + .00016 * soft(uP0, .0016).r + dust * .00003, max(gold, dust), p.g * (1. - sat(q.b * 4.)) - some * (1. - p.r), p.b);
    }`,
    skin: /* glsl */`Skin skin(vec4 f) {
      vec3 c = uCol[0] * (.985 + .03 * cloud2(.08, 31)); vec3 b = uCol[2] * mix(.82, 1.12, cloud4(.030, 33)); c = mix(c, b, f.a); float dust = sat(-f.b);
      c = mix(c, mix(vec3(.94, .66, .22), vec3(.80, .42, .07), sat(dust * 1.3)), mix(.95, .60, smoothstep(1.3, 2.6, .0007 / E)) * smoothstep(0., .45, dust));                          // what is too fine to be seen as gold still warms the white
      return Skin(c, f.g, mix(1., mix(.55 + .5 * grain(.006, 51), .25, sat(dust * 5.)), f.g), sat(f.b + .3 * sat(dust * 5.) + .25 * (cloud2(.02, 52) - .5)), 0.); }`,
  },

  // ---- lacquer with gold sprinkled into it. P0.r how closely the powder lies, .g which gold, .b loose powder
  lacquer: {
    form: /* glsl */`float gFlake, gTilt, gTone;
// gold filings, sieved onto the wet lacquer: four sizes, each strewn at a slant of its own, ragged, every one lying as it fell. Too small to be seen one by one they are only a warmer tone
void strew(float dust) {
  gFlake = 0.; gTilt = 0.; gTone = .5; float rest = 1.;
  for (int k = 0; k < 4; k++) {
    float cell = .0040 / exp2(float(k) * .85), n = max(round(uSheet.x / cell), 3.), slant = floor(n * (k == 0 ? .31 : k == 1 ? -.47 : k == 2 ? .73 : -.22)), dense = sat(dust * (.30 + .30 * float(k))), near = 0., tilt = 0., tone = .5; vec2 q = vec2(U.x * n, M.y / cell + U.x * slant), id = floor(q); if (dense < .004) continue;
    for (int j = 0; j < 9; j++) {
      ivec2 c = ivec2(id) + ivec2(j % 3 - 1, j / 3 - 1); int over = c.x < 0 ? -1 : c.x >= int(n) ? 1 : 0; ivec2 own = ivec2(c.x - over * int(n), c.y - over * int(slant)); vec2 r = rnd2(own, ivec2(16384), S + 70 + k); if (fract(r.x * 7.31 + r.y * 3.7) > dense) continue;
      vec2 p = rnd2(own, ivec2(16384), S + 80 + k), z = rnd2(own, ivec2(16384), S + 90 + k), o = q - vec2(c) - p; o.y -= o.x * slant / n; o *= vec2(round_ / uSheet.x, 1.);
      // five straight cuts at random distances make a splinter of leaf
      float size = mix(.13, .42, r.y * r.y), d = -9.; for (int i = 0; i < 5; i++) { float a = 6.2831853 * (r.x + (float(i) + .7 * fract(z.x * float(3 + i * 5))) / 5.); d = max(d, dot(o, vec2(cos(a), sin(a))) - size * mix(.55, 1.05, fract(z.y * float(7 + i * 3)))); }
      float m = sat(.5 - d * cell / E); if (m > near) { near = m; tilt = dot(o, z - .5) * cell * .50; tone = r.y; } }
    float see = smoothstep(1.5, 3.2, .55 * cell / E), lies = near * see; rest *= 1. - dense * .26 * (1. - see); if (lies > gFlake) { gFlake = lies; gTilt = tilt * see; gTone = tone; } }
  gFlake = 1. - rest * (1. - gFlake);
}
vec4 form() {
      vec4 p = textureLod(uP0, vUv, 0.); vec2 up = vec2(textureLod(uP1, vUv, 0.).r, 0.); float r = max(.00022, 2.3 * E); up.x = mix(up.x, soft(uP1, r).r, .94);
      strew(p.b * (.62 + .75 * smoothstep(.30, .72, cloud2(.030, 61))) + uKnob[0].x * .55 * smoothstep(.60, .82, cloud4(.11, 63)) * smoothstep(1., .25, M.y / uSheet.y));
      // the design: powder so fine that it reads as a surface, and where it fades out it lies in single grains
      float fine = mix(.5, .5 * (grain(.0011, 90) + grain(.00055, 91)), smoothstep(1.4, 2.6, .0009 / E)), some = smoothstep(.02, .55, p.r), solid = mix(some, smoothstep(1.03 - some, 1.21 - some * .9, fine + .22), smoothstep(1.4, 2.6, .0009 / E)); vec2 t = step_(1.) * E;
      // but not at a clean edge, where being half covered means only that the edge runs through this texel
      vec4 round4 = vec4(textureLod(uP0, vUv + vec2(t.x, 0.), 0.).r, textureLod(uP0, vUv - vec2(t.x, 0.), 0.).r, textureLod(uP0, vUv + vec2(0., t.y), 0.).r, textureLod(uP0, vUv - vec2(0., t.y), 0.).r); solid = mix(solid, p.r, smoothstep(.12, .35, max(abs(round4.x - round4.y), abs(round4.z - round4.w)))); float gold = max(gFlake * (1. - p.r), solid);
      return vec4(up.x + p.r * (.000028 * (fine - .5) + .00050 * cloud2(.024, 96)) + gTilt * (1. - p.r) + .00012 * cloud2(.07, 95), gold, mix(gTone, p.g, sat(p.r * 3.)), fine);
    }`,
    skin: /* glsl */`Skin skin(vec4 f) {
      vec3 c = mix(uCol[0], uCol[1], .55 * cloud2(.12, 31) * smoothstep(0., .2, M.y)); c = mix(c, uCol[2], smoothstep(uSheet.y - .010, uSheet.y, M.y) * .35);
      return Skin(c, f.g, sat(1. - .5 * abs(f.a - .5)), sat(f.b), 0.); }`,
  },

  // ---- enamel between wires. P0 the colour, P1.r height and P1.g presence of the wire
  cloisonne: {
    bleed: .0022,
    form: /* glsl */`vec4 form() {
      vec4 q = textureLod(uP1, vUv, 0.); float near = soft(uP1, .0018).g;
      // ground flat and polished, but the glass sank a little between the wires
      vec2 up = mix(q.rg, soft(uP1, max(.00022, 2.3 * E)).rg, .94); return vec4(.00016 * near + up.g * .00013 + up.r * .25 + .00010 * cloud2(.03, 72), q.g, 0., 0.);
    }`,
    skin: /* glsl */`Skin skin(vec4 f) {
      vec3 c = textureLod(uP0, vUv, 0.).rgb; float edge = soft(uP1, .0022).g; c *= mix(.80, 1.16, cloud4(.0095, 73)) * (1. - .30 * edge * (1. - f.g)); c = mix(c, c * c * 1.6, .35 * smoothstep(.45, .7, cloud2(.024, 74)));
      return Skin(c, f.g, mix(1., .75 + .3 * cloud2(.012, 75), f.g), .30 * cloud2(.05, 76), 0.); }`,
  },

  // ---- zinc crystals. Nothing is painted: seeds are strewn, every crystal grows from its seed as a fan of needles until it is spent or meets another
  crystal: {
    form: CRYSTAL + /* glsl */`vec4 form() { Crystal k = crystals(); return vec4(.00012 * k.cover * k.ray * smoothstep(1., .6, k.t) + .00012 * cloud2(.05, 21), k.have, .5 + .5 * k.cover * cos(2. * k.a), .5 + .5 * k.cover * sin(2. * k.a)); }`,
    skin: CRYSTAL + /* glsl */`Skin skin(vec4 f) {
      Crystal k = crystals(); float run = smoothstep(uZone.x * 2.2, 0., M.y), lip = smoothstep(uSheet.y - .016, uSheet.y - .004, M.y), n = cloud4(.045, 31);
      // the ground glaze: runs, is deep at the foot and thin at the rim; around every crystal it has given its zinc away and is clearer
      vec3 g = mix(uCol[0], uCol[1], sat(.55 * smoothstep(.28, .76, .62 * n + .38 * streak(.012, .09, 33)) + .7 * run - .08)); g = mix(g, uCol[3], .9 * lip); g = mix(g, uCol[4], .75 * k.halo * (1. - lip));
      // pale silk where it began, and the colour it drew out of the glaze gathered toward its edge
      vec3 c = mix(uCol[2], uCol[5], sat(smoothstep(.10, .92, k.t + .16 * (k.fan - .7)) + .22 * (k.hue - .5))) * mix(.62, 1.24, .45 * k.ray + .55 * k.fan); c *= 1. - .22 * k.seam; c = mix(c, vec3(1.), .30 * k.seed); c = mix(g, c, k.cover * (1. - .7 * lip));
      return Skin(c, 0., 1., f.b, f.a); }`,
  },

  // ---- celadon: the green is only the depth of the glaze over the cuts
  carved: {
    bleed: .0070,
    form: /* glsl */`vec4 form() {
      float h = textureLod(uP1, vUv, 0.).r, near = soft(uP1, .0009).r, wide = soft(uP1, .0070).r; h = mix(h, near, .80);
      float top = mix(h, wide, .60), deep = max(top - h, -.00032) * 1.6 + .00062; deep += .00055 * smoothstep(uZone.x * .9, uZone.x * .35, M.y) * smoothstep(0., uZone.x * .2, M.y) + .0004 * smoothstep(uZone.x + .012, uZone.x, M.y);
      deep *= 1. - .60 * smoothstep(uSheet.y - .009, uSheet.y - .001, M.y); return vec4(top + .00011 * cloud2(.045, 21), deep * 700., textureLod(uP0, vUv, 0.).b, 0.);
    }`,
    skin: /* glsl */`Skin skin(vec4 f) {
      vec3 c = uCol[0] * exp(-uCol[1] * f.g * (.88 + .24 * cloud4(.05, 31))); float bub = grain(.0021, 41); c *= 1. + .05 * (bub - .5) * sat(f.g);
      float bare = 1. - smoothstep(.0028, .0040, M.y + (cloud2(.02, 41) - .5) * .0018); c = mix(c, uCol[2] * (.85 + .3 * grain(.0016, 44)), bare); return Skin(c, 0., 1. - bare, 0., 0.); }`,
  },

  // ---- matt coloured stoneware, white clay pressed in moulds and laid on by hand
  jasper: {
    bleed: .0060,
    form: /* glsl */`vec4 form() {
      float h = textureLod(uP1, vUv, 0.).r, near = soft(uP1, .0008).r; h = mix(h, near, .5); float wide = soft(uP1, .006).r;
      return vec4(h + .000035 * grain(.0022, 21) + .00005 * grain(.009, 22), sat(textureLod(uP0, vUv, 0.).r), sat((wide - h) / .0016), h);
    }`,
    skin: /* glsl */`Skin skin(vec4 f) {
      vec3 g = uCol[0] * mix(.93, 1.06, cloud4(.012, 31)), w = uCol[1] * mix(.97, 1.02, grain(.004, 32)); float thick = sat(f.a / .0011);
      vec3 c = mix(g, mix(mix(g, w, .62), w, thick), f.g); c *= 1. - .42 * f.b * (1. - .3 * f.g); return Skin(c, 0., .35 * grain(.0016, 33) + .3, 0., 0.); }`,
  },

  // ---- beaten brass: P1.r how deep the hammer went
  brass: {
    bleed: .0040,
    form: /* glsl */`vec4 form() {
      float edge = smoothstep(uZone.x + .001, uZone.x + .016, M.y) * smoothstep(uZone.z - .003, uZone.z - .020, M.y), blow = mix(textureLod(uP1, vUv, 0.).r, soft(uP1, max(.0016, 1.2 * E)).r, .92), h = -blow * edge, lines = 0.;
      for (int i = 0; i < 2; i++) lines += exp(-pow((M.y - (uZone.z + .002 + float(i) * .0042)) / .0009, 2.)); lines += exp(-pow((M.y - (uZone.x - .003)) / .0010, 2.));
      h -= .00055 * lines; float scratch = (grain(.010, 25) * smoothstep(.66, .9, streak(.03, .0012, 26)) + .6 * smoothstep(.60, .85, streak(.05, .0006, 29))) * smoothstep(1.2, 2.4, .0008 / E);
      return vec4(h - .000009 * scratch + .00011 * cloud2(.016, 27) + .000014 * grain(.0022, 28), sat((blow * uKnob[0].x - 1.25) * 1.3) * edge, cloud2(.024, 30) * edge, lines);
    }`,
    skin: /* glsl */`Skin skin(vec4 f) {
      float age = cloud4(.10, 31), y = M.y, foot = smoothstep(uZone.x * 1.5, 0., y), under = smoothstep(uZone.z - .035, uZone.z, y) * smoothstep(uSheet.y, uZone.z + .006, y), corner = exp(-pow((y - uZone.x) / .0075, 2.));
      // darker in the hollows, bright where hands polish it
      float tar = sat(.20 + 1.0 * (age - .42) + .40 * f.g + .28 * (f.b - .5) + .50 * foot + .30 * under + .6 * f.a + .45 * corner * cloud2(.03, 45));
      // where water stood, in the corner over the foot and in the turned lines, a dull film has grown, brown at its edge. It hangs together and frays out
      float damp = max(corner, max(.55 * sat(f.a), .55 * smoothstep(.006, .0, y))), film = damp * (.46 + .62 * smoothstep(.30, .72, cloud2(.075, 41))) + .26 * (cloud4(.009, 42) - .5) + .10 * (grain(.0016, 46) - .5), green = .85 * smoothstep(.46, .92, film), brown = smoothstep(.16, .58, film);
      vec3 c = mix(uCol[0], mix(uCol[1], uCol[2], smoothstep(.30, .75, cloud4(.005, 43))), green); tar = max(tar, .95 * brown); return Skin(c, 1. - max(.86 * green, .24 * tar), sat(.92 - .55 * tar + .25 * (grain(.0045, 44) - .5) - .5 * green), tar, 0.); }`,
  },

  // ---- oil spot: iron boiled up through black glaze and left drops of silver. P0: all the drops added up, and how deep inside one we are; P1.r how much of this place they cover, .g and .b the same sum again, softer
  night: {
    bleed: .013,
    form: /* glsl */`float glazeEnd() { return uZone.x * .62 + (cloud2(.05, 41) - .5) * .007; }
#define NEAR smoothstep(.00058, .00030, E)        // from the desk the drops are pearls; the nearer one comes, the more they are hollow
vec4 form() {
      vec2 bend = (vec2(cloud2(.0075, 61), cloud2(.0075, 62)) - .5) * .0016 + (vec2(grain(.0021, 63), grain(.0021, 64)) - .5) * .00050; vec4 p = textureLod(uP0, vUv + step_(1.) * bend, 0.); float e = max(p.r, 1e-6), deep = max(.00025, .6 * E) * log(e), see = smoothstep(.00042, .00022, E), r = max(p.b / e * uKnob[0].x, .0004);
      float spot = mix(sat(textureLod(uP1, vUv, 0.).r), sat(deep / (1.4 * E + .00006) + .5), see), over = M.y - glazeEnd(), roll = smoothstep(0., .0042, over) * (.00035 + .0011 * exp(-max(over - .0042, 0.) / .007)), in_ = max(deep, p.g / (e * 60.));
      // outside of them what is near counts by its distance, so one halo passes into the next without a crease
      vec4 q = textureLod(uP1, vUv, 0.); float all_ = max(q.g, 1e-6), away = min(.0013 * log(all_), 0.); r = mix(max(q.b / all_ * uKnob[0].x, .0004), r, spot);
      // every drop is a hollow mirror sunk in the glaze, so each catches the window at a place of its own. Its skin is wrinkled by the crystals in it
      float x = sat(1. - in_ / r), dish = spot * (1. - x * x), skin_ = (.000050 * (cloud2(.0052, 66) - .5) + .000020 * (grain(.0013, 67) - .5)) * smoothstep(1.2, 2.6, .0013 / E);
      return vec4(.00012 * cloud2(.05, 21) + roll - r * mix(.075, .17, NEAR) * dish + skin_ * dish, (spot > .02 ? max(in_, deep) : away) * 250., r * 100., spot);
    }`,
    skin: /* glsl */`#define NEAR smoothstep(.00058, .00030, E)
float inner(vec2 o) { vec4 p = textureLod(uP0, vUv + o, 0.); return p.g / (max(p.r, 1e-6) * 60.) + .0003 * log(max(p.r, 1e-6)); }
float glazeEnd() { return uZone.x * .62 + (cloud2(.05, 41) - .5) * .007; }
Skin skin(vec4 f) {
      float deep = f.g / 250., r = f.b / 100., in_ = max(deep, 0.), out_ = max(-deep, 0.), size = sat(r / uKnob[0].x), spot = f.a, over = M.y - glazeEnd(), lip = smoothstep(uSheet.y - .014, uSheet.y - .003, M.y + .004 * (cloud2(.016, 65) - .5));
      // black. Where many drops lie together their light runs into one cloud, and round each a halo goes from its colour into violet and out. No two are equally strong
      float mood = cloud2(.026, 81), own = mix(.10, 1., smoothstep(.34, .66, cloud2(.017, 82))) * mix(.35, 1., size), wide = .0007 + .16 * r, crowd = soft(uP1, .013).r, end_ = smoothstep(.0062, .0008, out_), halo = exp(-out_ / wide) * end_, ring = exp(-pow((out_ - wide * 1.9) / (wide * 1.4), 2.)) * end_;
      vec3 base = mix(uCol[0], uCol[1], .5 * smoothstep(.40, .75, cloud4(.05, 31))), glow = uCol[4], far_ = glow.zxy * vec3(1., .30, 1.2) * .5 + glow * .12;
      base += (glow * 1.5 * halo * own + far_ * .50 * ring * own + mix(far_, glow, mood) * .55 * smoothstep(.06, .42, crowd) * mix(.4, 1.2, cloud4(.022, 83))) * (1. - lip);
      // the drop: a bright broken rim, silver, and a heart where the glaze closed over it again and one looks down into dark blue
      float fine = mix(.5, smoothstep(.22, .78, .45 * grain(.0016, 72) + .35 * grain(.0008, 73) + .20 * grain(.0004, 74)), smoothstep(1.2, 2.4, .0008 / E)), x = in_ / r, large = smoothstep(.22, .60, size), see = smoothstep(2.4, 5., .0026 / E), ray = .5;
      // from close the silver is frost: needles that grew from the rim inward, so that a drop looks like an eye. The slope of its own depth tells where its middle lies
      if (see * spot > 0.) { vec2 e = step_(.0008), q = vec2(inner(vec2(e.x, 0.)) - inner(vec2(-e.x, 0.)), inner(vec2(0., e.y)) - inner(vec2(0., -e.y))); float turn = atan(q.y, q.x) / 6.2831853 + .5;
        ray = smoothstep(.22, .78, .42 * tnoise(vec2(turn * 34., in_ * 160.), ivec2(34, 64), S + 91) + .58 * tnoise(vec2(turn * 83., in_ * 260.), ivec2(83, 64), S + 92)); ray = mix(.5, ray, smoothstep(1., .82, x)); }
      float heart = large * smoothstep(.26, .78, x - .22 * (1. - large) * NEAR + .24 * (cloud2(.0050, 75) - .5) + .34 * (ray - .5) * see) * mix(smoothstep(.40, .60, cloud2(.041, 76)), 1., NEAR);
      vec3 s = mix(glow * .55 + uCol[2] * .10, glow * .16 + uCol[0], heart); s *= mix(.8, 1.2, fine);
      base = mix(base, uCol[5], .92 * lip); float bare = 1. - smoothstep(0., .0010 + E, over), thick = exp(-max(over, 0.) / .006); base *= 1. - .35 * thick; vec3 clay = vec3(.115, .062, .038) * (.8 + .4 * grain(.0020, 44)) * (1. - .35 * exp(min(over, 0.) / .0016));
      // in its rim the silver lies in single grains, and black shows between them
      float dust = mix(1., smoothstep(.30, .56, .30 * grain(.0021, 77) + .40 * grain(.00080, 78) + .30 * grain(.00042, 79) + .42 * smoothstep(.0002, .0014, in_)), smoothstep(1.3, 2.6, .0009 / E)); spot *= mix(.55, 1., dust) * (1. - lip);
      float rings = .5 + .5 * cos(in_ * 5200. / (1. + in_ * 420.) + 5. * cloud2(.0060, 87));
      float metal = mix(.97, .10, heart) * mix(.86, 1.08, fine) * mix(1., mix(.40, 1.10, ray), see), hue = sat(.95 * exp(-in_ / .0007) + 1.3 * (cloud2(.030, 80) - .42) + .5 * smoothstep(.1, .5, x) * large + .75 * (rings - .35) * exp(-in_ / .0030) * smoothstep(.0004, .0012, in_) * smoothstep(.10, .30, size));
      return Skin(mix(mix(base, s, spot), clay, bare), sat(spot * metal * (1. - bare)), mix(1., .70 + .34 * fine, spot) * (1. - bare), mix(hue, mood, step(spot, .01)), (1. - bare) * (1. - lip) * sat(max(halo * own * 1.1, .5 * smoothstep(.08, .4, crowd)) * (1. - spot) + spot * heart * .45)); }`,
  },

  // ---- its own pot, mended. P0.r gold, .g the lacquer beside it
  kintsugi: {
    bleed: .0065,
    form: /* glsl */`vec4 form() { vec4 p = textureLod(uP0, vUv, 0.); float h = mix(textureLod(uP1, vUv, 0.).r, soft(uP1, max(.0008, 2.0 * E)).r, .85); return vec4(h * (.86 + .28 * cloud2(.012, 11)) + p.r * (.00014 * cloud2(.0060, 12) + .00050 * cloud2(.017, 14) + .0011 * soft(uP0, .0065).r) + .000014 * grain(.0020, 13), sat(p.r), sat(p.g * 1.3), 0.); }`,
    skin: /* glsl */`Skin skin(vec4 f) { return Skin(vec3(.5), f.g * (1. - .55 * smoothstep(.76, .86, cloud4(.007, 21))), .55 + .5 * cloud2(.008, 22), sat(f.b), 0.); }`,
  },
};
