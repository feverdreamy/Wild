// The last step: from light to picture. TONE is the film curve every program shares.
// The rest is the lens of the close view: depth of field, a little bloom, the studio backdrop. The desk view does not need it.

export const TONE = /* glsl */`
uniform float uExp;
vec3 curve(vec3 c) { return mix(1. - exp(-c * 1.12), c * (1. + c / 9.) / (1. + c) * 1.12, .38); }
// Film-like, but it keeps hue: the brightest channel bends over, the others follow part of the way, so a red stays red and never clips
vec3 film(vec3 c) {
  float l = dot(c, vec3(.27, .64, .09)), hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b));
  vec3 a = curve(c), b = c * (curve(vec3(l)).x / max(l, 1e-4));
  float sat = 1. - lo / max(hi, 1e-4);
  vec3 r = mix(a, b, mix(.34, .08, smoothstep(.55, .95, sat)));
  float m = max(r.r, max(r.g, r.b));
  r = mix(r, vec3(m), smoothstep(.92, 1.5, m) * .35);
  return clamp(r * 1.05, 0., 1.);
}
vec3 encode(vec3 c) {
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
  return mix(c, c * c * (3. - 2. * c), .26);
}
vec3 finish(vec3 c) { return encode(film(max(c * uExp, vec3(0.)))); }
`;

export const QUAD_VS = /* glsl */`precision highp float;
in vec2 position; out vec2 vUv; void main() { vUv = position * .5 + .5; gl_Position = vec4(position, 0., 1.); }`;

const LENS = /* glsl */`precision highp float; precision highp int; precision highp sampler2D;
in vec2 vUv; uniform sampler2D uC, uD; uniform vec2 uPix; uniform vec4 uFoc;
vec4 open_(vec4 c) {                          // undo squeeze() of light.js. Premultiplied in, premultiplied out
  if (c.a < 1e-3) return vec4(c.rgb, c.a);
  // more light than a solid thing of this cover could give: glow lies over it. That part was never squeezed together with the rest and stays as it is
  float m = max(c.r, max(c.g, c.b)), over = m / c.a, own = min(1., mix(.996, .60, smoothstep(1., 1.25, over)) / max(over, 1e-3)); vec3 body = c.rgb * own, q = body / c.a;
  return vec4(q / max(1. - max(q.r, max(q.g, q.b)), .004) * c.a + c.rgb * (1. - own), c.a);
}
// size of the blur in pixels, negative in front of the focus. Empty air counts as far behind
float blurOf(float d, float a) { return a < .02 ? uFoc.z : clamp((1. - uFoc.x * d / a) * uFoc.y, -uFoc.z, uFoc.z); }
`;
/** Half size: light in rgb, how solid in a, and the blur size beside it */
export const HALF_FS = LENS + /* glsl */`
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
void main() {
  vec4 sum = vec4(0.); float near = 0., far = 0., w = 0.;
  for (int i = 0; i < 4; i++) {
    vec2 uv = vUv + (vec2(i & 1, i >> 1) - .5) * uPix; vec4 c = textureLod(uC, uv, 0.);
    float b = blurOf(textureLod(uD, uv, 0.).r, c.a);
    sum += open_(c); near = min(near, b); if (c.a > .02) { far += b; w += 1.; }
  }
  o0 = sum * .25; float b = near < -1. ? near : w > 0. ? far / w : uFoc.z; o1 = vec4(b * .5, 0., 0., 1.);
}`;
/** The lens itself: steady rings, read from smaller copies as they widen, so there is no grain to hide */
export const GATHER_FS = LENS + /* glsl */`
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
const int RINGS = 5;
void main() {
  vec4 c0 = textureLod(uC, vUv, 0.); float b0 = textureLod(uD, vUv, 0.).r, a0 = abs(b0), most = uFoc.z * .5;
  // the largest blur that can reach here
  float reach = a0;
  for (int i = 0; i < 16; i++) { float t = float(i) * 2.3999632 + .3, r = sqrt((float(i) + .5) / 16.) * most;
    float b = textureLod(uD, vUv + vec2(cos(t), sin(t)) * r * uPix, 0.).r;
    if (b < 0. && -b * 1.25 + 1.5 > r) reach = max(reach, -b); }
  if (c0.a < .004) { reach = 0.; for (int i = 0; i < 16; i++) { float t = float(i) * 2.3999632 + .3,
          r = sqrt((float(i) + .5) / 16.) * most; vec2 uv = vUv + vec2(cos(t), sin(t)) * r * uPix;
      if (textureLod(uC, uv, 1.).a > .004) { float b = abs(textureLod(uD, uv, 0.).r);
        if (b * 1.25 + 1.5 > r) reach = max(reach, b); } } b0 = most; a0 = most; }
  if (reach < .35) { o0 = c0; o1 = vec4(0.); return; }
  float step_ = reach / float(RINGS), lod = clamp(log2(step_ * 1.1), 0., 4.);
  vec4 far = c0, near = b0 < 0. ? c0 : vec4(0.); float wf = 1., wn = b0 < 0. ? 1. : 0., cover = b0 < 0. ? 1. / max(a0 * a0, 1.) : 0.;
  for (int k = 1; k <= RINGS; k++) {
    int n = k * 7; float r = float(k) * step_;
    for (int i = 0; i < n; i++) {
      float t = (float(i) + .5 * float(k & 1)) * 6.2831853 / float(n); vec2 uv = vUv + vec2(cos(t), sin(t)) * r * uPix;
      vec4 c = textureLod(uC, uv, lod); float b = textureLod(uD, uv, 0.).r;
      // what lies behind may not spill over what is in front of it
      float s = abs(b); if (b > b0) s = min(s, a0 * 1.15);
      float soft = max(step_, .7), w = smoothstep(r - soft, r + soft * .6, s);
      far += mix(far / wf, c, w); wf += 1.;
      if (b < 0.) { float q = smoothstep(r - soft, r + soft * .6, -b); near += c * q; wn += q;
        cover += q * step_ * step_ * .9 / max(b * b, 1.); }
    }
  }
  o0 = far / wf; float a = clamp(cover, 0., 1.); o1 = near / max(wn, 1e-3) * a;
}`;
/** Smooth away what is left of the rings */
export const SOFTEN_FS = LENS + /* glsl */`
uniform sampler2D uN; layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
void main() {
  float b = abs(textureLod(uD, vUv, 0.).r); vec2 p = uPix * clamp(b * .16, 0., 1.3); o0 = o1 = vec4(0.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { float w = float((2 - abs(x)) * (2 - abs(y))) / 16.;
    o0 += w * textureLod(uC, vUv + vec2(x, y) * p, 0.); o1 += w * textureLod(uN, vUv + vec2(x, y) * uPix * 1.2, 0.); }
}`;
/** Sharp picture, blurred picture, bloom and backdrop together, then film */
export const FINISH_FS = LENS + TONE + /* glsl */`
uniform sampler2D uFar, uNear, uBloomT; uniform vec4 uMix;      // blur on, bloom, backdrop, picture height
uniform vec3 uBackA, uBackB; layout(location = 0) out vec4 oC;
void main() {
  vec4 s = textureLod(uC, vUv, 0.), c = open_(s); float b = blurOf(textureLod(uD, vUv, 0.).r, s.a);
  if (uMix.x > .5) {
    float k = smoothstep(.55, 1.9, abs(b)); if (s.a < .02) k = 1.;
    c = mix(c, textureLod(uFar, vUv, 0.), k); vec4 n = textureLod(uNear, vUv, 0.); c = c * (1. - n.a) + n;
  }
  if (uMix.y > 0.) {
    vec3 g = vec3(0.); for (int i = 2; i < 6; i++) { vec3 q = textureLod(uBloomT, vUv, float(i)).rgb;
      float m = max(q.r, max(q.g, q.b)); g += q * smoothstep(.75, 2.6, m * uExp); }
    c.rgb += g * uMix.y;
  }
  float a = clamp(c.a, 0., 1.); bool body = max(c.r, max(c.g, c.b)) < 14. * a;            // else it is light with nothing behind it
  vec3 q = body ? finish(c.rgb / a) * a : finish(c.rgb);
  if (uMix.z > 0.) {                           // a soft studio wall, brighter where the window falls on it
    vec2 p = (vUv - vec2(.36, .66)) * vec2(1.25, 1.); float f = smoothstep(0., 1.05, length(p)); vec3 bg = mix(uBackA, uBackB, f);
    bg = mix(bg, bg * vec3(.86, .87, .90), smoothstep(.42, 0., vUv.y)); q += encode(bg) * (1. - a) * uMix.z; a = mix(a, 1., uMix.z);
  }
  vec3 h = fract(vec3(gl_FragCoord.xyx) * vec3(.1031, .1030, .0973)); h += dot(h, h.yzx + 33.33);
  q += (fract((h.xxy + h.yzz) * h.zyx) - .5) / 255. * a;                       // half a step of 8 bit, so smooth walls have no bands
  oC = vec4(clamp(q, 0., 1.), a);
}`;
// ---------------------------------------------------------------- light that spills, for a wild garden on the desk. Only light the plant makes itself comes here, never a white petal or pot
const BLOOM = /* glsl */`
precision highp float; precision highp sampler2D; in vec2 vUv; uniform sampler2D uA; uniform vec4 uPix; layout(location = 0) out vec4 oC;
vec3 at(float x, float y) { return textureLod(uA, vUv + vec2(x, y) * uPix.xy, 0.).rgb; }
`;
export const BLOOM_FIRST = BLOOM + /* glsl */`
void main() { vec3 c = (at(-.5, -.5) + at(.5, -.5) + at(-.5, .5) + at(.5, .5)) * .25; c = -log(1. - min(c, .985)) * 1.25; float l = max(c.r, max(c.g, c.b)); oC = vec4(c * (l / (l + .28)), 1.); }`;
export const BLOOM_DOWN = BLOOM + /* glsl */`
void main() { oC = vec4((at(0., 0.) * 4. + at(-1., -1.) + at(1., -1.) + at(-1., 1.) + at(1., 1.) + .5 * (at(-2., 0.) + at(2., 0.) + at(0., -2.) + at(0., 2.))) / 10., 1.); }`;
export const BLOOM_UP = BLOOM + /* glsl */`
uniform sampler2D uB; uniform float uK;
void main() { vec3 c = at(0., 0.) * 4. + 2. * (at(1., 0.) + at(-1., 0.) + at(0., 1.) + at(0., -1.)) + at(1., 1.) + at(-1., 1.) + at(1., -1.) + at(-1., -1.); oC = vec4(textureLod(uB, vUv, 0.).rgb + c / 16. * uK, 1.); }`;
/** The picture with that light over it. Light on light never burns out nor turns white, and before a white desktop it takes away some of the white, so that it keeps its colour. Also the last step on the way to the screen (stage.js) */
export const SPILL = /* glsl */`
vec4 spill(vec4 pic, vec3 light) { float m = max(light.r, max(light.g, light.b)); light = (light - .5 * min(light.r, min(light.g, light.b))) * (1. - exp(-m)) / max(m, 1e-4); return vec4(pic.rgb + light * (1. - pic.rgb), pic.a + (1. - pic.a) * .85 * max(light.r, max(light.g, light.b))); }
`;
export const BLOOM_MIX = BLOOM + SPILL + /* glsl */`
uniform sampler2D uB; uniform float uK;
void main() { oC = spill(textureLod(uB, vUv, 0.), at(0., 0.) * uK); }`;
