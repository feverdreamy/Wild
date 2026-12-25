// Draws the air: droplets with their short streaks, the soft body of the mist, falling drops, and small splash rings.
// Everything is laid over the finished picture as premultiplied colour, so it stands on glass over any wallpaper:
// over black the mist shines, over white it shades a little, and a droplet has both a bright heart and a grey rim.
// A piece of rainbow shows where the eye, the mist and the window make the right angle (42 degrees), worked out for every pixel.
import * as THREE from 'three';
import { Glue } from './glue.js';
import { WATER_LIGHT, withDistance } from './bead.js';
import { AIR, AIR_STRIDE } from '../spray.js';

const CROWD = 9;                          // droplets drawn for each one that is simulated
const HEAD = 'precision highp float; precision highp int; precision highp sampler2D;\n';

const COMMON = /* glsl */`
uniform vec3 wBowEye;                 // the bow is seen from here: nearer than the camera, as it is for someone holding the bottle
uniform float wShow, wScale;           // wScale: how large the cone is now
vec3 lightBody() { vec3 c = min(wKeyCol * .46 + wSkyTop * .62 + .14, vec3(1.)); return mix(c, vec3(dot(c, vec3(.3, .5, .2))), .45); }              // colour of white mist in this room
// Colours of the bow at a point of the mist, and how strong it is there
vec4 bowAt(vec3 P) {
  float a = degrees(acos(clamp(dot(normalize(P - wBowEye), -wKeyDir), -1., 1.)));
  float x = (a - 41.) / 5.2;                                                                  // 1 red outside, -1 violet inside
  vec3 c = vec3(exp(-pow((x - .62) / .42, 2.)) + .30 * exp(-pow((x + .95) / .25, 2.)), exp(-pow((x - .05) / .40, 2.)), exp(-pow((x + .58) / .40, 2.)));
  return vec4(c, exp(-pow(x / 1.15, 4.)));
}
`;

const VS = /* glsl */`
layout(location = 0) in vec2 aQ;
layout(location = 1) in vec4 aP;      // place, radius
layout(location = 2) in vec4 aV;      // velocity, how far through its life 0..1
layout(location = 3) in vec4 aK;      // random, kind, scale (of a ring: 1 on the ground, 0 on a leaf), age
uniform float wHasDepth;
out vec2 vQ; out vec3 vP; flat out vec4 vA, vB, vC; flat out vec2 vMid;
void main() {
  gl_Position = vec4(2., 2., 2., 1.); vQ = aQ; vA = vB = vC = vec4(0.); vP = vec3(0.); vMid = vec2(0.);
  float kind = aK.y, large = aK.z; int j = gl_InstanceID % ${CROWD}; vec3 at = aP.xyz; float rad = aP.w, rnd = aK.x;
  if (j > 0) {
    // the crowd round a droplet: all with its motion, spreading as the cloud opens
    if (kind > .5) return;
    vec3 h = vec3(hash1(rnd * 91. + float(j)), hash1(rnd * 57. + float(j) * 3.), hash1(rnd * 33. + float(j) * 7.)); rnd = fract(rnd + h.x * 3.7);
    vec3 o = h - .5; o -= normalize(aV.xyz + 1e-5) * dot(o, normalize(aV.xyz + 1e-5)) * .5;
    at += o * large * (.02 + .42 * (1. - exp(-aK.w * 2.4))) - aV.xyz * hash1(rnd * 17. + float(j)) * .10 * smoothstep(0., .12, aK.w); rad *= mix(.22, .62, h.y * h.y);
  }
  if (kind < .5) rad = min(rad, .0010 * large + rad * .15);                                   // the few fat ones carry their water, but must not look like hail
  float dist = dot(at - wEye, wFwd), px = dist * wPixel;
  if (dist < .02) return;
  vec2 axis = vec2(0., 1.), size; float weight = 1.;
  vec2 v = vec2(dot(aV.xyz, wRight), dot(aV.xyz, wUp)); float sp = length(v);
  if (kind < .5 || (kind > 2.5 && kind < 3.5) || kind > 4.5) {                                              // mist and crumbs
    float life = smoothstep(0., .05, aV.w) * smoothstep(1., .62, aV.w), r = rad / px, long_ = sp * .0065 / px;
    float wide = max(r, .55); weight = life * min(1., pow(r / .55, 1.3)) * min(1., (wide * 2.) / (wide * 2. + long_ * .55) * 1.5);
    long_ = min(long_, r * mix(40., .4, smoothstep(2., 7., r)));                               // close up they are caught sharp
    if (sp > 1e-4) axis = v / sp;
    size = vec2(wide, wide + long_ * .5);
    // each droplet turns in the light: most are quiet, now and then one flares
    float turn = sin(aK.w * (7. + 9. * rnd) + rnd * 163.), flare = pow(max(turn, 0.), 14.) * (1. - .85 * smoothstep(1.4, 3.4, r));      // a wide one shows a window, not a flare
    vB = vec4(r, weight, flare, .5 + fract(rnd * 53.7));
  } else if (kind < 1.5) {                                                                    // soft body of the mist
    float grow = aP.w + large * (.115 * (1. - exp(-aK.w * 3.2)) + .05 * aK.w); size = vec2(grow / px);
    axis = normalize(vec2(sin(aK.x * 40.), cos(aK.x * 40.)));
    // near the eye each cloud fills the view: draw fewer, each thicker by as much, or the screen is painted thirty times over
    float keep = clamp(170. / size.x, .16, 1.43), stays = smoothstep(keep, keep * .7, fract(aK.x * 57.31)), spare = 1. - clamp((keep - 1.) / .43, 0., 1.);
    if (stays <= 0.) return;
    weight = stays / (keep < 1. ? .85 * keep : 1. - .15 * spare * spare);
    vB = vec4(1., smoothstep(0., .30, aV.w) * pow(1. - aV.w, 1.4) * pow(.070 * large / grow, 1.3) * weight, aK.x, 1.);
  } else if (kind < 2.5) {                                                                    // a falling drop, drawn out by its speed
    // far away it is a short streak; close up it is caught sharp, swinging between long and flat
    float r = aP.w * 1.05 / px, near = smoothstep(4., 14., r), long_ = min(sp * .008 / px, r * mix(3., .5, near)), sway = .13 * near * sin(aK.w * 46.) * exp(-aK.w * 2.5);
    size = vec2(max(r, .8) * (1. - sway) / (1. + .10 * min(sp, 2.)), max(r, .8) * (1. + sway) + long_ * .5);
    if (sp > 1e-3) axis = v / sp;
    vB = vec4(r, 1., min(sp, 3.), 1.);
  } else {                                                                                    // a ring on what it struck
    float open = 1. - pow(1. - aV.w, 2.2); size = vec2(1., .42) * (aP.w * (1.1 + 3.4 * open) / px + 1.);
    if (aK.z < .5) size = mix(vec2(aP.w / px + 1.), size, wHasDepth < .5 ? .30 : .7);          // on a leaf it stays small, more so when we cannot see where the leaf ends
    vB = vec4(size.x, pow(1. - aV.w, 1.5), open, aK.z);
  }
  vec2 pad = size + 1.5; vQ = aQ * pad; vA = vec4(size, axis); vC = vec4(kind, dist, rnd, aV.w);
  vec2 across = vec2(axis.y, -axis.x), o = across * vQ.x + axis * vQ.y;
  vP = at + (wRight * o.x + wUp * o.y) * px;
  vec4 m = wVP * vec4(at, 1.); vMid = m.xy / m.w * .5 + .5;
  gl_Position = wVP * vec4(vP, 1.);
}`;

const FS = /* glsl */`
in vec2 vQ; in vec3 vP; flat in vec4 vA, vB, vC; flat in vec2 vMid;
uniform sampler2D wBack; uniform float wHasBack;   // the finished picture, when a drop is large enough to show it
uniform sampler2D wDepth; uniform float wHasDepth;
out vec4 oC;
float seen(float soft) { return wHasDepth < .5 ? 1. : smoothstep(-soft, 0., distanceAt(textureLod(wDepth, gl_FragCoord.xy / wSize, 0.), 1., gl_FragCoord.xy / wSize) - vC.y); }
// Long droplets are capsules: distance from the middle line, in pixels
float capsule(vec2 p, vec2 size) { p.y = abs(p.y) - min(abs(p.y), size.y - size.x); return length(p); }
void main() {
  float kind = vC.x; vec3 c; float a;
  if (kind > .5 && kind < 1.5) {
    float r2 = dot(vQ, vQ) / (vA.x * vA.x); if (r2 >= 1.) discard;
    float body = (1. - r2) * (1. - r2) * (1. - r2 * .35);
    // slow folds in the cloud, so it is not a heap of discs
    vec3 w = vP * 13. / wScale + vec3(0., wNow * 1.1, 0.); float folds = sin(w.x + 1.7 * sin(w.y * .9)) * sin(w.y * 1.3 + 1.3 * sin(w.x * .7 + w.z));
    a = body * vB.y * .14 * (1. + .28 * folds) * seen(.05);
    vec4 bow = bowAt(vP); c = lightBody() * mix(vec3(.80, .85, .91), vec3(1.), smoothstep(-1., .6, folds + vQ.y / vA.x * .6));
    float b = bow.a * .34 * smoothstep(.5, 2.1, wKeyCol.g); c = mix(c, c * .55 + bow.rgb * .75, b); a *= 1. + .4 * bow.a;
    // each cloud is thinner than one step of the picture's colours: a grain finer than that, or their edges add up to rings
    uvec2 u = uvec2(gl_FragCoord.xy); uint g = (u.x * 1597334677u ^ u.y * 3812015801u ^ floatBitsToUint(vB.z)) * 1597334677u; g ^= g >> 15; g *= 2246822519u;
    oC = max(vec4(min(c, 1.) * a, a) * wShow + (float(g >> 16) / 65536. - .5) / 255., 0.); return;
  }
  if (kind > 4.5) {                                                                            // a grain of pollen: warm, lit from the window
    float g = clamp(vA.x + .5 - length(vQ), 0., 1.) * vB.y; vec2 to = vec2(vA.w, -vA.z) * vQ.x + vA.zw * vQ.y;
    vec2 sun = vec2(dot(wKeyDir, wRight), dot(wKeyDir, wUp));
    c = mix(vec3(.80, .50, .10), vec3(1., .84, .38), clamp(.5 + dot(to, sun) / vA.x * .5 + vB.z * .5, 0., 1.)) * (lightBody() * .55 + .5);
    a = g * .9 * seen(.02); oC = vec4(min(c, 1.3) * a, a) * wShow; return;
  }
  if (kind > 3.5) {
    float r = length(vQ / vA.xy), w = 2.2 / vA.x, x = (r - .82) / (.06 + w);
    a = exp(-x * x) * vB.y * .34 * smoothstep(1.1, -.6, vQ.y / vA.y) * seen(.02); c = lightBody() * (.75 + .5 * smoothstep(0., -1., vQ.y / vA.y));
    // on a leaf it shows only where there is leaf
    if (vB.w < .5) a *= wHasDepth < .5 ? .5 : smoothstep(.09, .03, distanceAt(textureLod(wDepth, gl_FragCoord.xy / wSize, 0.), 1., gl_FragCoord.xy / wSize) - vC.y);
    oC = vec4(min(c, 1.) * a, a) * wShow; return;
  }
  float d = capsule(vQ, vA.xy), cover = clamp(vA.x + .5 - d, 0., 1.);
  if (cover <= 0.) discard;
  vec2 q = vec2(dot(vQ, vec2(vA.w, vA.z)), dot(vQ, vec2(-vA.z, vA.w)));                         // back to upright
  vec2 up = vQ / vA.xy; float big = smoothstep(1.3, 3.4, vB.x);
  vec2 lit = normalize(vec2(dot(wKeyDir, wRight), dot(wKeyDir, wUp)) + 1e-4);
  vec2 s = (vec2(vA.w, -vA.z) * vQ.x + vA.zw * vQ.y) / vA.x;                                     // place on the drop, screen axes, one radius = 1
  if ((kind < .5 || kind > 2.5) && vB.x < 3.6) {
    // small: a bright heart in a thin grey rim, so it shows over white as well as over black
    vec3 body = lightBody(); vec4 bow = bowAt(vP);
    vec3 heart = mix(body, body * .7 + bow.rgb * .45, bow.a * .5), rim = body * .50;
    c = mix(mix(heart, rim, .22), mix(heart, rim, smoothstep(.25, .95, d / vA.x)), big);
    c *= mix(1., .66, step(.62, fract(vC.z * 7.31)) * (1. - vB.z));                             // seen against the light many are darker than the air
    c += wKeyCol * (.9 * vB.z + big * .8 * exp(-dot(s - lit * .42, s - lit * .42) * 14.));
    cover *= mix(1., 1. - up.y * up.y, smoothstep(1.5, 3., vA.y / vA.x));                    // a streak thins out at both ends
    a = cover * vB.y * mix((.22 + .30 * vC.z * vC.z * vC.z * vC.z) * (1. + vB.z * 1.6), .42, big) * (.45 + .4 * vB.w) * seen(.02);
    // a flare is light only: more colour than cover
    oC = vec4(min(c, 1.6) * a, min(a, 1.)) * wShow; return;
  }
  // a falling drop: a clear ball with the room upside down in it. Its middle is glass, only its rim and its lights are solid.
  vec2 e = up; float r = clamp(length(e), 0., 1.), k = smoothstep(.60, 1., r), here = kind < 1.5 || kind > 2.5 ? vB.y : 1.;
  vec2 es = vec2(vA.w, -vA.z) * e.x + vA.zw * e.y;                                                // the same, in screen axes
  vec3 N = normalize(wRight * es.x + wUp * es.y - wFwd * sqrt(max(1. - r * r, .0004))), R = reflect(wFwd, N);
  vec3 room = mix(wGround * .8 + wSkyHor * .3, wSkyTop * 1.1 + .1, smoothstep(.55, -.75, es.y));
  c = mix(room, room * mix(.50, .30, smoothstep(3., 9., vA.x) * smoothstep(50., 12., vA.x)), k * mix(.45, 1., smoothstep(-.4, .9, dot(es, lit))));
  float large = smoothstep(10., 60., vA.x), low = exp(-dot(es + lit * .56, es + lit * .56) * mix(6., 11., large));
  float glass = windowShape(R) * smoothstep(5., 10., vA.x);                                       // a small one shows a single light, two would look like eyes
  c += wKeyCol * (mix(.95, .42, large) * low + 1.5 * glass);
  a = cover * max(mix(.20, mix(.30, .60, smoothstep(3., 16., vA.x)) * mix(1., .75, large), k), max(low * mix(.75, .5, large), min(glass, 1.))) * seen(.02) * smoothstep(1., .93, vC.w) * here;
  if (wHasBack > .5) {
    // near enough to look into: what stands behind it, upside down, exactly as in a drop that still hangs
    vec4 behind = texture(wBack, clamp(vMid - es * vA.xy * (.45 + 1.25 * r * r) / wSize, 0., 1.));
    vec3 clear = behind.a > .02 ? behind.rgb / behind.a : room;
    float ring = smoothstep(.80, 1., r), solid = max(behind.a, mix(.18, .88, ring));
    vec3 b = mix(room * .85, clear, behind.a * .85) * mix(1.08, .52, ring * mix(.45, 1., smoothstep(-.6, .7, dot(es, lit))));
    b *= 1. - .18 * smoothstep(-.2, .9, dot(es, lit)) * smoothstep(.45, .95, r);
    float x = (r - .78) / .20, far = exp(-x * x) * pow(max(dot(es, -lit) / max(r, .05), 0.), 2.5);        // the light gathered on the far side
    b += wKeyCol * (.10 * low + .52 * far + 1.5 * windowShape(R));
    float b_a = cover * max(solid, max(far * .7, windowShape(R))) * seen(.02) * smoothstep(1., .93, vC.w) * here;
    float near = smoothstep(3.4, 7., vA.x); c = mix(c, b, near); a = mix(a, b_a, near);
  }
  oC = vec4(min(c, 1.5) * a, a) * wShow;
}`;

export class SprayGL {
  /** look: GLSL with `float distanceAt(vec4 texel, float alpha, vec2 uv)` for the optional depth texture (the same as Beads' host.look). */
  constructor(renderer, look = 'float distanceAt(vec4 a, float alpha, vec2 uv) { return a.r; }') {
    const g = this.g = new Glue(renderer), gl = this.gl = g.gl;
    this.prog = g.program('spray', HEAD + WATER_LIGHT + VS, '#define DESK\n#define FRAGMENT\n' + HEAD + withDistance(look) + WATER_LIGHT + COMMON + FS);
    this.data = new Float32Array(AIR * 12);
    this.buf = g.buffer(this.data.byteLength, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW);
    const quad = g.buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    this.vao = g.vao([[0, quad, 2], [1, this.buf, 4, 12, 0, CROWD], [2, this.buf, 4, 12, 4, CROWD], [3, this.buf, 4, 12, 8, CROWD]]);
    this.none = g.texture(1, 1); this.inv = new THREE.Matrix4(); this.key = new THREE.Vector3();
  }

  /** Is there a drop in the air that is large enough to look into? */
  _large(spray, view) {
    const a = spray.a, e = view.eye, f = view.fwd;
    for (let i = 0; i < spray.n; i++) {
      const o = i * AIR_STRIDE, kind = a[o + 10];
      if (kind !== 2 && !(kind === 0 && a[o + 6] > 0.004)) continue;
      const dist = (a[o] - e.x) * f.x + (a[o + 1] - e.y) * f.y + (a[o + 2] - e.z) * f.z;
      if (dist > 0.02 && a[o + 6] / (dist * view.pixel) > 4.5) return true;
    }
    return false;
  }

  /** A copy of the picture the drops fall in front of. Only made while such a drop is in the air. */
  _behind(output, [x, y, w, h]) {
    const gl = this.gl, deep = output && output.texture.type !== THREE.UnsignedByteType;
    if (!this.back || this.back.w !== w || this.back.h !== h || this.back.deep !== deep) {
      if (this.back) gl.deleteTexture(this.back.tex);
      this.back = { w, h, deep, tex: this.g.texture(w, h, deep ? gl.RGBA16F : gl.RGBA8) };
    }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.back.tex);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, x, y, w, h);
    return this.back.tex;
  }

  /**
   * spray: Spray. output: a THREE render target or null for the canvas. rect: [x, y, w, h] in it.
   * view: as for Beads.draw, in the spray's own space, plus centre (middle of the plant, for the bow) and scale.
   * depth: { texture, uniforms } lets leaves hide what is behind them; leave it out to lay the mist over everything.
   */
  draw(spray, view, output, rect, { depth = null, show = 1 } = {}) {
    const n = spray.n, a = spray.a, d = this.data, gl = this.gl, g = this.g;
    if (!n || show <= 0) return;
    // soft bodies first, then droplets, then falling drops
    let m = 0;
    for (const pass of [1, 4, 0, 5, 3, 2]) for (let i = 0; i < n; i++) {
      const o = i * AIR_STRIDE, q = m * 12; if (a[o + 10] !== pass || pass === 2 && spray.from.get(a[o + 9])?.hidden) continue;
      d[q] = a[o]; d[q + 1] = a[o + 1]; d[q + 2] = a[o + 2]; d[q + 3] = a[o + 6]; d[q + 4] = a[o + 3]; d[q + 5] = a[o + 4]; d[q + 6] = a[o + 5]; d[q + 7] = a[o + 7] / a[o + 8];
      d[q + 8] = a[o + 9]; d[q + 9] = pass; d[q + 10] = a[o + 11]; d[q + 11] = a[o + 7]; m++;
    }
    const l = view.light, s = view.scale || 1, c = view.centre || view.eye.clone().addScaledVector(view.fwd, 2);
    const eye = c.clone().addScaledVector(view.fwd, -0.62 * s);
    g.r.setRenderTarget(output);
    g.begin();
    const back = this._large(spray, view) ? this._behind(output, rect) : null;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, m * 12);
    gl.viewport(...rect);
    g.use(this.prog, {
      wKeyDir: Array.isArray(l.keyDir) ? this.key.set(...l.keyDir).normalize() : l.keyDir,
      wKeyCol: l.keyCol, wSkyTop: l.skyTop, wSkyHor: l.skyHor, wGround: l.ground,
      wEye: view.eye, wEyeAt: view.eye, wFwd: view.fwd, wRight: view.right, wUp: view.up,
      wPixel: view.pixel, wSize: [rect[2], rect[3]], wVP: view.vp, wInv: this.inv.copy(view.vp).invert(),
      wNow: spray.t, wBowEye: eye, wScale: s, wShow: show, uExp: 1,
      wDepth: depth?.texture || this.none, wHasDepth: depth ? 1 : 0, wBack: back || this.none, wHasBack: back ? 1 : 0,
    }, depth?.uniforms);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m * CROWD);
    g.end();
  }
}
