// How a plant moves: air, sound and hands. One field moves the stem and everything that rides on it, so nothing ever comes loose.
// Then each organ answers on its own joint, in the way its genes say, to the part of the sound that matches its own natural pitch.
// With Strong and Full bloom it dances on top of that: everything has weight, is thrown out by a beat, swings back past its rest and settles, the tip after the joint like a whip.
/** When a beat arrives at a part of the plant, for all that moves it and all that lights it */
export const WHEN = /* glsl */`
// A beat climbs the plant, but the top of a tall one is never more than a quarter of a second behind, or one could not see any more that it dances to this music
float climb(float path, float lag) { return .24 * (1. - exp(-path * lag / .24)); }
// how much later than the stem under it. In a flower and in a rosette everything starts at the heart and runs outward. nest: how far it is a rosette, and its place in it from the heart out (build.js)
float after(vec4 ride, float place, float nest) { return ride.w > .5 ? .20 * (1. - place) : .15 * floor(nest) / 63. * fract(nest); }
`;
export const MOTION = /* glsl */`
uniform highp sampler2D uEar;      // 24 bands across, 96 moments down: level, smoothed level, attack, running phase
uniform highp sampler2D uGen;      // one row per genome. 0: low tuning, keenness, spread, seconds per unit of stem. 1: sway, quiver, breathe, twist. 2: glow, blush, shimmer, -
uniform float uHead, uReact, uClock; uniform vec4 uAir;   // newest moment (fractional), strength of the answer, seconds, air: strength, lean, direction x z
uniform highp sampler2D uSway;     // the same bands and moments as something with weight takes them (life/ears.js): how far it has swung out, how loud, the light of a beat, which way everything leans
uniform vec4 uWild;                  // above the everyday strength (gl/show.js). x: how far it goes 0..1, y: how much goes on in the music 0..1, z: a big moment 0..1, w: beyond Strong 0..1
uniform vec4 uFace;                  // toward the eye (level) in x and z, w: the clock of the light, which runs with the music
uniform vec4 uPushP[4]; uniform vec4 uPushV[4]; uniform vec3 uJolt;   // hands: where (w radius), how far (w unused); the whole pot being bumped
struct Move { vec3 shift; vec4 turn; float bend, twist, open, glow, blush; };
vec4 genOf(float g, int k) { return texelFetch(uGen, ivec2(k, int(g + .5)), 0); }
vec4 hear(float band, float late) { return texture(uEar, vec2((clamp(band, 0., 1.) * 23. + .5) / 24., (uHead + .5 - clamp(late * 60., 1., 92.)) / 96.)); }
vec4 swing(float band, float late) { return texture(uSway, vec2((clamp(band, 0., 1.) * 23. + .5) / 24., (uHead + .5 - clamp(late * 60., 1., 92.)) / 96.)); }
${WHEN}
// path: length of stem back to the pot. flex: how far this point swings under a unit push. side: which way it leans out
vec3 stemMove(vec3 P, float path, float flex, vec2 side, float g) {
  vec4 a = genOf(g, 0), b = genOf(g, 1); vec2 s = side / max(length(side), .02); float t = uClock;
  vec2 d = uAir.zw * uAir.x * (uAir.y + .62 * sin(t * .83 - path * 2.1 + P.x * 1.7) + .30 * sin(t * 1.71 - path * 3.6 + P.z * 2.3 + 1.7)) + vec2(-uAir.w, uAir.z) * uAir.x * .28 * sin(t * 1.13 - path * 2.7 + P.y * 1.9);
  float rise = 0.; if (uReact > 0.) { vec4 lo = hear(a.x * .34, path * a.w); float ph = lo.w * 3.1416, k = min(uReact, 1.) * a.y * b.x; lo.z *= 1. - smoothstep(0., .3, uWild.x);
    d += k * (s * (2.3 * lo.z + 1.5 * lo.y * sin(ph - path * 3.)) + vec2(-s.y, s.x) * 1.2 * lo.y * cos(ph * .71 - path * 2.2)); d /= 1. + .22 * length(d);
    // the dance: from one foot to the other across the picture, the foot of the stem first and the top after it, thrown out by the beat, taller on it and lower after it
    if (uWild.x > 0.) { vec4 S = swing(a.x * .34, climb(path, a.w)); float w = uWild.x * (.6 + .4 * a.y) * (1. + .35 * uWild.z); vec2 e = vec2(uFace.z, -uFace.x) * S.w * (1.7 + 1.3 * b.x) + s * S.x * (1.3 + .9 * b.x) + vec2(-s.y, s.x) * S.x * b.w * 1.6;
      d += w * e; d /= 1. + .09 * length(d); rise = w * (.085 * S.x + .05 * (S.y - .3)) * min(path, 1.6) * mix(.3, 1., smoothstep(.008, .05, flex)); } }
  d *= flex; vec3 o = vec3(d.x, rise, d.y);
  for (int i = 0; i < 4; i++) { vec3 q = P - uPushP[i].xyz; o += uPushV[i].xyz * exp(-dot(q, q) / max(uPushP[i].w * uPushP[i].w, 1e-5)) * min(1., flex * 22.); }
  o += uJolt * flex; o.y -= .55 * dot(o.xz, o.xz) / max(path, .06); return o;
}
vec4 qmul(vec4 a, vec4 b) { return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz)); }
// Joint and tip each have their own moment: the joint swings first, the blade bends after it. The low notes throw everything, its own notes play each part by itself, loud music opens the plant and lifts it
void dance(inout Move m, vec4 ride, vec4 lean, float rnd, vec4 a, vec4 b, float nest) {
  float fl = step(.5, ride.w), li = lean.z, low = a.x * .34, t = climb(ride.x, a.w) + after(ride, lean.w, nest), w = uWild.x * (.65 + .35 * a.y) * (1. + .3 * uWild.z), side = rnd < .5 ? -1. : 1.;
  vec4 S = swing(low, t), O = swing(ride.z, t), S2 = swing(low, t + .085), O2 = swing(ride.z, t + .06); float joint = .75 * S.x + .55 * O.x, tip = .75 * S2.x + .6 * O2.x, loud = .5 * S.y + .5 * O.y - .3;
  // a leaf lifts like a wing. In a rosette the heart is pushed open and the outer leaves lift, in a flower the same
  float ring = floor(nest) / 63., out_ = fract(nest), way = mix(mix(1., mix(-.75, .9, out_), ring), mix(.75, -.95, lean.w), fl), soft = mix(.38, 1., li);
  m.open += w * mix(soft * (.30 + .12 * b.y), .30 + .20 * b.z, fl) * way * joint + w * mix(.16 * soft, -.34 * (.4 + .6 * lean.w), fl) * loud;
  m.bend += w * mix(li, .55 * li, fl) * (.62 + .30 * b.y) * mix(way, 1., .35) * tip; m.twist += w * li * (.34 * S2.w * side + (.22 + .35 * b.w) * O2.x * side + .16 * swing(.9, t + .03 * rnd).x * side);
}
// ride: path, flex, natural pitch 0..1, kind (0 leaf program, 1 flower program). lean: side x z, limpness 0..1, place in the flower 0..1
Move organMove(vec3 P, vec4 ride, vec4 lean, float fate, float rnd, float g, float nest) {
  Move m; vec4 a = genOf(g, 0), b = genOf(g, 1), c = genOf(g, 2); m.shift = stemMove(P, ride.x, ride.y, lean.xy, g);
  vec3 ax = cross(vec3(0, 1, 0), m.shift); float an = min(length(ax) * 1.5 / max(ride.x, .08), .5); m.turn = an > 1e-5 ? vec4(normalize(ax) * sin(an * .5), cos(an * .5)) : vec4(0, 0, 0, 1);
  float t = uClock, r = rnd * 6.2832, li = lean.z, air = uAir.x; m.bend = air * li * (.030 * sin(t * floor(90. + 70. * rnd) * .01 + r) + .014 * sin(t * 2.3 + r * 3.)); m.twist = air * li * .05 * sin(t * .71 + r * 2.); m.open = 0.; m.glow = 0.; m.blush = 0.;
  if (uReact > 0.) { vec4 h = hear(ride.z, ride.x * a.w + .05 * lean.w); float ph = h.w * 6.2832, k = min(uReact, 1.) * a.y, calm = 1. - smoothstep(0., .3, uWild.x); h.z *= calm;
    m.bend += k * b.y * li * (.36 * h.z + .24 * h.y * sin(ph * (1.1 + .5 * rnd) + r)); m.twist += k * b.w * li * (.62 * h.y * sin(ph * .8 + r * 2.) + .25 * h.z); m.open = k * b.z * (.42 * h.y + .36 * h.z);
    // light rises from the soil with each beat: the low notes as they were a moment ago, later the higher up the stem
    vec4 up = hear(a.x * .34, ride.x * a.w * 1.4 + .04 * lean.w); float beat = up.z * (.55 + .45 * up.z), fl = step(.5, ride.w);
    m.glow = min(k, 1.2) * (.05 + 1.35 * c.x) * (4.5 * beat + 2. * h.z + 1.3 * h.y) * mix(.9, 2.3, fl); m.glow /= 1. + .34 * m.glow; m.glow *= 1. - .6 * uWild.x; m.blush = min(k, 1.2) * c.y * (.9 * h.y + .8 * h.z);
    if (uWild.x > 0.) dance(m, ride, lean, rnd, a, b, nest); }
  return m;
}
`;
// Uniforms every program that uses MOTION needs, at rest. stage.js replaces the values.
export const motionUniforms = THREE => ({
  uEar: { value: still(THREE, 24, 96) }, uGen: { value: still(THREE, 3, 1) }, uHead: { value: 0 }, uReact: { value: 0 }, uClock: { value: 0 }, uAir: { value: new THREE.Vector4(0, 0, 1, 0) },
  uPushP: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 1)) }, uPushV: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uJolt: { value: new THREE.Vector3() }, uWild: { value: new THREE.Vector4() },
  uSway: { value: still(THREE, 24, 96) }, uFace: { value: new THREE.Vector4(0, 0, 1, 0) }, uHeart: { value: new THREE.Vector4(0, .4, 0, .4) }, uMany: { value: new THREE.Vector4(1, 1, 0, 0) },
});
function still(THREE, w, h) { const t = new THREE.DataTexture(new Float32Array(w * h * 4), w, h, THREE.RGBAFormat, THREE.FloatType); t.magFilter = t.minFilter = w > 3 ? THREE.LinearFilter : THREE.NearestFilter; t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t; }
