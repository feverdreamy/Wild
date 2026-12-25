// A very small layer over WebGL2 for the water passes. They read the picture that was just drawn and write back into it,
// which three.js has no clean way to do, so they talk to the card directly and hand it back to three.js afterwards.
import * as THREE from 'three';

/** Fills one uniform from a number, a THREE vector / matrix / texture, a raw texture, or an array of those. */
const flat = v => {
  if (typeof v === 'number') return [v];
  if (v.elements) return v.elements;
  if (v.isColor) return [v.r, v.g, v.b];
  if (v.isVector2) return [v.x, v.y];
  if (v.isVector3) return [v.x, v.y, v.z];
  if (v.isVector4) return [v.x, v.y, v.z, v.w];
  if (Array.isArray(v) && typeof v[0] === 'object') return v.flatMap(x => Array.from(flat(x)));
  return v;                                                   // already a plain or typed array
};

export class Glue {
  constructor(renderer) {
    this.r = renderer;
    this.gl = renderer.getContext();
    this.gl.getExtension('EXT_color_buffer_float');
  }

  /** Starts compiling. The browser does that beside us, so nothing waits until the program is first used. */
  program(name, vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    const parts = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, src]) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, '#version 300 es\n' + src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      return { s, src };
    });
    gl.linkProgram(p);
    return { p, name, parts, uniforms: null };
  }

  /** Are these programs compiled? Asking does not wait. */
  ready(programs) {
    const gl = this.gl, ext = gl.getExtension('KHR_parallel_shader_compile');
    return !ext || programs.every(q => q.uniforms || gl.getProgramParameter(q.p, ext.COMPLETION_STATUS_KHR));
  }

  /** Waits for a program, reports what is wrong with it, and lists its uniforms. */
  _finish(prog) {
    const gl = this.gl, { p, name } = prog;
    prog.uniforms = [];
    if (gl.isContextLost()) return;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      for (const { s, src } of prog.parts) {
        if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) continue;
        const log = gl.getShaderInfoLog(s), line = Number(/ERROR: \d+:(\d+)/.exec(log)?.[1] || 1);
        const near = ('#version 300 es\n' + src).split('\n').slice(Math.max(0, line - 3), line + 2).join('\n');
        console.error(`water shader ${name}: ${log}\n${near}`);
      }
      console.error(`water program ${name}: ${gl.getProgramInfoLog(p)}`);
    }
    prog.parts = null;
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const u = gl.getActiveUniform(p, i);
      prog.uniforms.push({ name: u.name.replace(/\[0\]$/, ''), type: u.type, size: u.size, loc: gl.getUniformLocation(p, u.name) });
    }
  }

  /** Makes a program current and fills every uniform it uses from the given dictionaries (first match wins). */
  use(prog, ...dicts) {
    const gl = this.gl;
    let unit = 0;
    if (!prog.uniforms) this._finish(prog);
    gl.useProgram(prog.p);
    for (const u of prog.uniforms) {
      let v;
      for (const d of dicts) if (d && d[u.name] !== undefined) { v = d[u.name]; break; }
      if (v && v.value !== undefined) v = v.value;
      if (v === undefined || v === null) {
        if (!prog.told) console.error(`water program ${prog.name}: nothing given for ${u.name}`);
        prog.told = true;
        continue;
      }
      switch (u.type) {
        case gl.FLOAT: gl.uniform1fv(u.loc, flat(v)); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, flat(v)); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, flat(v)); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, flat(v)); break;
        case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, flat(v)); break;
        case gl.INT: case gl.BOOL: gl.uniform1i(u.loc, Number(v)); break;
        default:                                               // a texture
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, this.raw(v));
          gl.uniform1i(u.loc, unit++);
      }
    }
  }

  /** One pair of numbers changed in the program that is in use: the rest stays as it was. */
  set(prog, name, v) { const u = prog.uniforms.find(u => u.name === name); if (u) this.gl.uniform2fv(u.loc, v); }

  /** The WebGL texture behind a THREE texture, uploaded first if it has changed. */
  raw(t) {
    if (!t.isTexture) return t;
    if (!t.isRenderTargetTexture && !t.isDepthTexture) this.r.initTexture(t);
    return this.r.properties.get(t).__webglTexture;
  }

  texture(w, h, format = this.gl.RGBA16F, linear = true) {
    const gl = this.gl, t = gl.createTexture(), f = linear ? gl.LINEAR : gl.NEAREST;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  framebuffer(textures, depth) {
    const gl = this.gl, f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    textures.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    if (depth) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    return f;
  }

  /** A vertex array: attributes are [location, buffer, size, stride floats, offset floats, divisor]. */
  vao(attributes, index) {
    const gl = this.gl, v = gl.createVertexArray();
    gl.bindVertexArray(v);
    for (const [loc, buf, size, stride = 0, off = 0, div = 0] of attributes) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride * 4, off * 4);
      if (div) gl.vertexAttribDivisor(loc, div);
    }
    if (index) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
    gl.bindVertexArray(null);
    return v;
  }

  buffer(data, target = this.gl.ARRAY_BUFFER, usage = this.gl.STATIC_DRAW) {
    const gl = this.gl, b = gl.createBuffer();
    gl.bindVertexArray(null);
    gl.bindBuffer(target, b);
    gl.bufferData(target, data, usage);
    return b;
  }

  /** Known state for our passes: premultiplied "over", no culling, no depth. */
  begin() {
    const gl = this.gl;
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.colorMask(true, true, true, true);
    this.over();
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  }
  over() { const gl = this.gl; gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
  replace() { this.gl.disable(this.gl.BLEND); }
  add() { const gl = this.gl; gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE); }

  /** Gives the context back to three.js. */
  end() {
    const gl = this.gl;
    gl.bindVertexArray(null);
    this.r.resetState();
  }
}
