// Small helpers of draw.js: smaller copies of the shadow map, and the faint halo of a glowing organ.
import { HEAD, LIGHT_FS } from './light.js';
import { ORGAN, MOVES } from './tissue.js';

/**
 * Half, quarter, eighth and sixteenth size of the shadow depth, stacked in one map (light.js shTap knows the order).
 * Of the four depths a texel covers it takes the second or third, turn about: the nearest would make shadows grow, the farthest would make them shrink.
 */
export const SHRINK_FS = /* glsl */`
in vec2 vUv; uniform highp sampler2D uZ;
void main() {
  float y = vUv.y, k = y < .5 ? .5 : y < .75 ? .25 : y < .875 ? .125 : .0625; vec2 uv = vec2(vUv.x / (2. * k), (y - 1. + 2. * k) / k);
  if (y > .9375 || uv.x > 1.) { gl_FragDepth = 1.; return; }
  ivec2 size = textureSize(uZ, 0), c = ivec2(uv * vec2(size)); int q = int(.25 / k + .5); vec4 v;
  v.x = texelFetch(uZ, clamp(c + ivec2(-q, -q), ivec2(0), size - 1), 0).r;
  v.y = texelFetch(uZ, clamp(c + ivec2(q - 1, -q), ivec2(0), size - 1), 0).r;
  v.z = texelFetch(uZ, clamp(c + ivec2(-q, q - 1), ivec2(0), size - 1), 0).r;
  v.w = texelFetch(uZ, clamp(c + ivec2(q - 1, q - 1), ivec2(0), size - 1), 0).r;
  v += step(v, vec4(0.));                                                // nothing drawn there: as far as it goes
  vec2 a = vec2(min(v.x, v.y), min(v.z, v.w)), b = vec2(max(v.x, v.y), max(v.z, v.w)); float m1 = max(a.x, a.y), m2 = min(b.x, b.y);
  ivec2 p = ivec2(gl_FragCoord.xy); gl_FragDepth = ((p.x + p.y) & 1) == 0 ? min(m1, m2) : max(m1, m2);
}`;

/** What the light passed through, and how far away it was, averaged over 8 x 8 texels. */
export const SMOOTH_FS = /* glsl */`
in vec2 vUv; uniform sampler2D uT; uniform highp sampler2D uZ; uniform float uPix; layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
void main() {
  vec4 t = vec4(0.); vec2 z = vec2(0.); ivec2 size = textureSize(uZ, 0);
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
    vec2 uv = vUv + (vec2(x, y) + .5 - 2.) * .25 * uPix; t += textureLod(uT, uv, 0.);
    float d = texelFetch(uZ, ivec2(uv * vec2(size)), 0).r; z += vec2(d, step(1e-6, d));
  }
  o0 = t / 16.; o1 = vec4(z / 16., 0., 1.);
}`;

/** Light that spills out of a glowing organ: one soft round patch each, no body (alpha 0), so it adds to whatever is behind. */
export const HALO = {
  vs: /* glsl */`${HEAD}${ORGAN}${MOVES}
// 1 / tan of half the view, x and y; how many organs one patch stands for; strength
uniform mat4 uVP; uniform vec4 uHalo;
in vec2 grid; in float aId; out vec2 vQ, vE; flat out vec3 vC; out vec4 vSkyF, vSkyB; out vec3 vSkyN;
void main() {
  Organ o = organOf(int(aId + .5)); Move m = moveOf(o); float grown = clamp((uDay - o.born) / o.slow, 0., 1.);
  vec3 P = o.pos + m.shift + qrot(m.turn, qrot(o.q, vec3(0., .6 * o.len * grown, 0.))); vQ = grid * 2. - 1.;
  vSkyF = vSkyB = vec4(0.); vSkyN = vec3(0.);
  float R = .5 * max(o.len, o.wid) * grown + .016, k = m.glow * uHalo.w; gl_Position = uVP * vec4(P, 1.);
  gl_Position.xy += vQ * R * uHalo.xy; vE = gl_Position.xy / gl_Position.w; if (k < .02) gl_Position = vec4(2., 2., 2., 1.);
  vec3 own = exp(-(o.pig.x * vec3(1.4, .6, 2.) * (1. - petalness(o.fate) * .8) + o.pig.y * vec3(.02, .3,
      2.3) + o.pig.z * mix(vec3(.07, 1.9, 1.2), vec3(1.6, .9, .14), o.acid) + o.pig.w * vec3(.09, 2., .55)));
  vC = mix(own / max(max(own.r, max(own.g, own.b)), .02), vec3(1.), .15) * k * uHalo.z * .055;
}`,
  fs: /* glsl */`${HEAD}${LIGHT_FS}
in vec2 vQ, vE; flat in vec3 vC;      // vE: a patch that reaches the edge of its picture ends softly there, not in a straight line
void main() { float r = length(vQ), f = max(1. - r, 0.); f = f * f * (.35 + .65 * f) * smoothstep(0., .16, 1. - max(abs(vE.x), abs(vE.y))); if (f < .002) discard; emitGlow(vC * f); }`,
};
