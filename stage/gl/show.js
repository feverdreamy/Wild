// What the plants do when they may react more strongly than every day (settings: Strong and Full bloom). All of it is nothing at the everyday strength.
//   - they dance: everything has weight and swings, from the heart of the plant outward (dance in motion.js, the springs are in life/ears.js)
//   - beats run through the stems and out along the veins, and flare up along the edges of the leaves (DANCE_LIGHT in tissue.js, RISING in stem.js)
//   - they sparkle for as long as music plays (GLINT and MOTE here)
// Nothing here is simulated plant by plant. Where a leaf is follows from the sound of the last moments alone, so it always comes back to its place exactly.
import { HEAD, LIGHT_FS } from './light.js';
import { ORGAN, MOVES } from './tissue.js';
import { SAP, HUE, LAMP, STAR } from './sap.js';

/** The clock of the light starts again after this long, at a moment that cannot be seen: every slow swing in it is a whole number of hundredths. */
export const ROUND = 400 * Math.PI;
export const GLINTS = 1500, GRAINS = 700;

/** Glints on leaves and petals. Where they sit is in organPrograms (leaf.js) */
export const GLINT_FS = /* glsl */`${HEAD}${LIGHT_FS}${LAMP}${STAR}
in vec2 vQ; flat in vec4 vC; flat in vec3 vL;
void main() { vec3 s = starAt(vQ, vL.x, vL.z) * (1. - smoothstep(.7, 1., length(vQ) / vL.y)); float l = max(s.r, max(s.g, s.b)); if (l * vC.a < .01) discard; lamp(vC.rgb * mix(vec3(1.), s / l, .6), l * vC.a, clamp(l * .5 - .12, 0., .72), 0., 1. / gl_FragCoord.w); }`;

/** Pollen of light. Every beat throws it up from the flowers and the tips of the leaves, between beats it hangs in the air and turns. */
export const MOTE = {
  vs: /* glsl */`${HEAD}${ORGAN}${MOVES}${SAP}${HUE}
uniform mat4 uVP; uniform vec3 uEye; uniform vec4 uHalo, uFoc, uHeart, uMany;      // uHeart: the middle of the plant and its size. uMany: how many organs, which way it turns
in vec2 grid; in float aId; out vec2 vQ; flat out vec4 vC; flat out float vSharp; flat out vec2 vStar; out vec4 vSkyF, vSkyB; out vec3 vSkyN;
void main() {
  vSkyF = vSkyB = vec4(0.); vSkyN = vec3(0.); vQ = grid * 2. - 1.; vC = vec4(0.); vSharp = 0.; vStar = vec2(0.); gl_Position = vec4(2., 2., 2., 1.);
  float j = aId, h1 = hash1(j * .317 + 1.), h2 = hash1(j * .731 + 2.), h3 = hash1(j * .191 + 3.), h4 = hash1(j * .537 + 4.), h5 = hash1(j * .871 + 5.);
  if (h5 > uWild.x * (.45 + .55 * uWild.w) * min(.25 + uMany.x / 240., 1.)) return;
  // it starts from some leaf or petal and takes its colour along
  Organ o = organOf(int(h1 * max(uMany.x - 1., 0.) + .5)); if (o.fate < .5 && h3 < .6) o = organOf(int(h4 * max(uMany.x - 1., 0.) + .5));
  vec3 own = exp(-(o.pig.x * vec3(1.4, .6, 2.) * (1. - petalness(o.fate) * .8) + o.pig.y * vec3(.02, .3, 2.3) + o.pig.z * mix(vec3(.07, 1.9, 1.2), vec3(1.6, .9, .14), o.acid) + o.pig.w * vec3(.09, 2., .55)));
  own = own / max(max(own.r, max(own.g, own.b)), .02); own = mix(pure(hueOf(mix(h4 < .5 ? sapTint(o.gen) : sapDeep(o.gen), own * own * own, .7 * petalness(o.fate)), (h3 - .5) * (.4 + 1.4 * uWild.w))), vec3(1., .90, .74), .15);
  // a grain rises, circles the plant and fades. All of it runs on the clock of the light: a beat lifts every one of them
  float ph = fract(uFace.w * floor(24. + 26. * h2) / ${ROUND.toFixed(6)} * 4. + h3), a = ph * (1.0 + 2.0 * h4) * uMany.y, c = cos(a), s = sin(a), up = ph * (.40 + .85 * h2) * uHeart.w;
  Move m = moveOf(o); vec3 P = o.pos + m.shift + qrot(m.turn, qrot(o.q, vec3(0., o.len * .8, 0.))); float beat = swing(.08, .03 + .10 * h1).z; P.xz = uHeart.xz + mat2(c, s, -s, c) * ((P.xz - uHeart.xz) * (1. + ph * .6) + (vec2(h4, h5) - .5) * .5 * ph * uHeart.w); P.y += up;
  P += uHeart.w * .07 * ph * vec3(sin(uClock * .9 + h4 * 40.), sin(uClock * 1.1 + h2 * 50.), cos(uClock * .8 + h3 * 60.)); P.xz *= 1. + .10 * beat * ph;
  float b = hear(fract(h4 * 5.7), .03).y, k = smoothstep(0., .08, ph) * smoothstep(1., .5, ph) * (.16 + 1.3 * b * b + 1.3 * beat);
  vec4 q = uVP * vec4(P, 1.); float z = length(uEye - P), mpp = z * uFoc.w; float blur = uFoc.y > 0. ? min(abs(1. - uFoc.x / z) * uFoc.y, uFoc.z) : 0.;
  float R = .004 * (.42 + 1.0 * h5 * h2 * h2 * h2) * (1. + .5 * beat), px = R / mpp, show = max(px, .75) + blur * .8;                     // never thinner than a pixel, out of focus it opens into a disc of light
  vSharp = clamp(1. - blur / 3., 0., 1.); float dim = min(1., px * px / (.75 * .75)) * mix(1., px * px / (show * show) * 2.2, 1. - vSharp); if (k * dim < .004) return;
  // every grain is a small facet that turns as it drifts. Now and then it catches a lamp, and the strongest of those get a star
  float face = sin(uFace.w * floor(110. + 260. * h2) * .01 + h3 * 125.66), flash = pow(max(face, 0.), 28.) * (.5 + 1.3 * hear(.62 + .34 * h1, .02).y + .8 * beat) * uWild.x * vSharp; k *= .62 + .38 * face * face + 2.6 * flash;
  float star = smoothstep(.45, 1.3, flash * (.4 + k)) * step(.55, h4), big = show * 3.2 + star * 26.; vStar = vec2(star, big); vC = vec4(own * k * dim, k); gl_Position = q; vQ *= big / (show * 3.2); gl_Position.xy += vQ * show * 3.2 * mpp * uHalo.xy;
}`,
  fs: /* glsl */`${HEAD}${LIGHT_FS}${LAMP}${STAR}
in vec2 vQ; flat in vec4 vC; flat in float vSharp; flat in vec2 vStar;
void main() {
  float r = length(vQ) * 3.2; if (r > 3.2 && vStar.x < .01) discard; float core = exp(-r * r * 1.5), glow = .10 * exp(-r * 1.15) * (1. - smoothstep(2.4, 3.2, r)), disc = 1. - smoothstep(.85, 1.15, r);
  float f = mix(disc * .6, core + glow, vSharp); vec3 c = mix(vC.rgb, vec3(max(vC.r, max(vC.g, vC.b))), core * .28 * vSharp) * f * 1.5; if (vStar.x > .01) { vec2 q = vQ * (vStar.y - vStar.x * 26.); c += mix(vC.rgb, vec3(1.), .4) * min(vC.a, 1.6) * vStar.x * .8 * starAt(q, 5., fract(vC.a * 7.)) * (1. - smoothstep(.7, 1., length(q) / vStar.y)); } float l = max(c.r, max(c.g, c.b)); if (l < .004) discard;
  lamp(c / l, l, 0., 0., 1. / gl_FragCoord.w);
}`,
};

// ---------------------------------------------------------------- the numbers behind it
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, ease = (dt, tau) => 1 - Math.exp(-dt / tau);
/** Strong is this far on the way from the everyday strength to Full bloom. */
const STRONG = .62;

/** How far the garden may go at this moment. One for the whole desk. */
export class Show {
  constructor() { this.wild = 0; this.far = 0; this.power = 0; this.surge = 0; this.kick = 0; this.flow = 0; this.left = 0; this.rest = 9; }
  /** reaction: 1 is the everyday strength, 1.75 Strong, 2.5 Full bloom. Returns the strength of the everyday answer. */
  step(dt, ears, reaction) {
    const live = ears.presence, E = ears.events || {}, P = this.power = ears.power ?? 1, far = clamp((reaction - 1.75) / .75), want = reaction <= 1 ? 0 : live * mix(STRONG * clamp((reaction - 1) / .75), 1, far), kick = live > .05 ? Math.max(E.kick || 0, .9 * (E.hit || 0) ** 1.7) : 0;
    this.wild += (want - this.wild) * ease(dt, want > this.wild ? .35 : .9); if (this.wild < .003 && !want) this.wild = 0; this.far += (far * live - this.far) * ease(dt, .5);
    this.kick = Math.max(this.kick * Math.exp(-dt / .20), kick); this.flow = (this.flow + dt * (.30 + .7 * P + 2.4 * this.kick)) % ROUND;
    // when a song breaks loose everything goes further for some seconds
    this.rest += dt; if (this.push || want && live > .6 && this.rest > 6 && (E.drop || E.change && P > .3 || kick > .75 && this.rest > 22 && P > .4)) { this.push = 0; this.rest = 0; this.left = 3.2; } this.left -= dt; const top = this.left > 0 ? 1 : 0; this.surge += (top - this.surge) * ease(dt, top ? .15 : 1.8);
    return reaction <= 1 ? reaction : 1 + (reaction - 1) * mix(.45, 1, P);
  }
}
