// WebGL can disappear even after a good start. Stop drawing until a fresh page
// has rebuilt the plants, and never let a late restore dismiss a retry choice.
export function watchGraphics(canvas, host, make) {
  let gl, state = 'open', timer, saved, software = false;
  async function keep() {
    // No garden has been opened yet if creating the stage failed.
    try { await window.saveAll?.(); } catch (e) { console.error('save: ' + e.message); }
  }
  function report() {
    state = 'failed';
    if (host.graphicsProblem) return host.graphicsProblem(software);   // visible even when the page is still hidden
    // A plain browser has no host window to speak for it.
    const card = document.createElement('dialog');
    card.className = 'drawing'; card.setAttribute('role', 'alertdialog');
    card.innerHTML = '<h2>Wild couldn’t draw the garden.</h2><p>Your saved plants are still here. Try again, or check for a display update in Windows Update.</p><button>Try again</button>';
    if (software) card.querySelector('p').textContent = 'Windows isn’t using your graphics card. Check for a display update in Windows Update, then try again. Your saved plants are still here.';
    card.setAttribute('aria-label', card.firstChild.textContent);
    card.oncancel = e => e.preventDefault();
    card.lastChild.onclick = () => location.reload();
    document.body.append(card); card.showModal();
  }
  function lost() {
    if (state !== 'open') return;
    state = 'waiting'; timer = setTimeout(report, 5000); saved = keep();
  }
  function fail(e) {
    if (state !== 'open') return;
    if (gl?.isContextLost()) return lost();     // the event can arrive a little later
    console.error('drawing: ' + (e?.stack || e)); keep(); report();
  }
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost(); });
  canvas.addEventListener('webglcontextrestored', async () => {
    if (state !== 'waiting') return;
    state = 'restoring'; clearTimeout(timer);
    await Promise.race([saved, new Promise(resolve => setTimeout(resolve, 1500))]);
    if (host.reload) host.reload();            // the host limits automatic retries
    else report();
  });
  try {
    const stage = make();
    gl = stage.r.getContext();
    // A single small plant took over half a second per frame on SwiftShader.
    // Recognise it before the first planting or warm-up. Other adapters get a chance.
    try {
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      software = !!info && /SwiftShader/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
    } catch { /* A private adapter name is fine. */ }
    if (software) throw new Error('No hardware drawing available');
    // Shadows need a floating-point colour target and the music textures
    // interpolate floating-point samples. Neither is guaranteed by WebGL 2.
    for (const key of ['EXT_color_buffer_float', 'OES_texture_float_linear'])
      if (!gl.getExtension(key)) throw new Error('Unavailable: ' + key);
    stage.r.debug.onShaderError = (g, program) => fail(new Error(g.getProgramInfoLog(program) || 'Could not link a drawing program'));
    return { stage, fail, get paused() { return state !== 'open'; } };
  } catch (e) {
    fail(e); throw e;                         // stop before loading, planting or saving anything
  }
}
