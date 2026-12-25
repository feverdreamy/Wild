// What the light is made of that a plant sends out while music plays: its colours, a lamp that keeps its colour, and the star of a glint. Shader text only.
// Where that light sits on leaves, petals and stems is in tissue.js (DANCE_LIGHT) and stem.js, the sparkle is in show.js.

/** The two colours of the light in a plant's sap (tintsOf in build.js). Needs the texture uGen */
export const SAP = /* glsl */`
vec3 colourOf(float k) { return vec3(mod(k, 256.), mod(floor(k / 256.), 256.), floor(k / 65536.)) / 255.; }
vec3 sapTint(float g) { return colourOf(texelFetch(uGen, ivec2(2, int(g + .5)), 0).w); }
vec3 sapDeep(float g) { return colourOf(texelFetch(uGen, ivec2(0, int(g + .5)), 0).z); }
`;

export const HUE = /* glsl */`
vec3 hueOf(vec3 c, float a) { const vec3 k = vec3(.57735); float s = sin(a), t = cos(a); c = max(c * t + cross(k, c) * s + k * dot(k, c) * (1. - t), 0.); c.g -= .9 * max(c.g - max(c.r * .86, c.b * 1.12), 0.); return c; }      // the light of a plant may be any colour but leaf green
// the same colour as deep as light can be, its largest part 1
vec3 pure(vec3 c) { float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)); c = max(c - lo * .6, 0.) / max(hi - lo * .6, .02); c = mix(c, c * c, .5); c.g *= 1. - .30 * smoothstep(.1, .7, min(c.r, c.g) - c.b); c += vec3(.10, -.16, -.08) * max(min(c.g, c.b) - c.r, 0.); return c; }      // yellow goes to gold, turquoise to sea water
`;

export const LAMP = /* glsl */`
// Light that keeps its colour: the brighter it is the more it covers, so light over light stays the colour it is, and before a white desktop it is a coloured glow and no white fog.
// hue: its largest part is 1. hot: how far it has gone to white. body: how solid the thing is that shines
void lamp(vec3 hue, float light, float hot, float body, float depth) {
#ifndef DESK
  hue = pow(hue, vec3(1.35));      // the film of the close look pales it again
#endif
  vec3 c = mix(hue, vec3(1., .97, .92), hot); light = max(light, 0.); float b = pow(1. - exp(-1.5 * light), .80), a = b * .94 + body * (1. - b);
#ifdef DESK
  c = pow(c, vec3(.4545)); oC = vec4(c * (b + .32 * body * (1. - b)), a); oG = vec4(ownLight(mix(hue, vec3(1.), hot * .5) * light), a);
#else
  oC = vec4(squeeze(c * (.9 + 1.1 * light)) * (b + .12 * body * (1. - b)), a); oD = vec4(a / depth, 0., 0., a);
#endif
}
`;

/** A star as a lens draws it: a small core, long rays that part into colours. q and L in pixels */
export const STAR = /* glsl */`
vec3 starAt(vec2 q, float L, float r) {
  float d = length(q); vec2 a = abs(q), b = abs(vec2(q.x + q.y, q.x - q.y)) * .7071; vec3 l = L * vec3(1.14, 1., .84);
  vec3 ray = exp(-a.y * 1.5) * exp(-a.x / l) + exp(-a.x * 1.5) * exp(-a.y / l) + .45 * (exp(-b.y * 1.9) * exp(-b.x / (l * .45)) + exp(-b.x * 1.9) * exp(-b.y / (l * .45)));
  vec3 bow = .72 + .42 * cos(6.2832 * (d / max(L * 2.2, 1.) + vec3(0., .33, .67) + r)); return ray * mix(vec3(1.), bow, smoothstep(1.5, L, d)) + exp(-d * d * .45) * 1.3;
}
`;
