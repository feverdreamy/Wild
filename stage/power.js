// Only the live desktop chooses a slower pace. Nothing about the choice belongs
// to a plant, its clock, the strength of its dance or its saved picture.
function smallAdapter(gl) {
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    if (!info) return false;
    const name = gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
    return /SwiftShader|llvmpipe|Microsoft Basic Render|\bWARP\b|Intel.*\b(?:U?HD|Iris(?:\(R\))?(?: Xe)?) Graphics|Radeon\(TM\) (?:Vega \d+ )?Graphics|\bAdreno\b/i.test(name);
  } catch { return false; }      // the name need not be available
}

const TRY_AGAIN = 10 * 60000;

/** Watch the power cord and the time between pictures. Return the rate to ask for. */
export function paintRate(stage, host) {
  const small = smallAdapter(stage.r.getContext());
  let last = 0, behind = 0, again = 0, wait = 0;
  function choose(light) {
    last = behind = 0;
    if (light === stage.light) return;
    stage.light = light;
    for (const v of stage.views) v.key = '';      // replace even a still picture when the density changes
  }
  const power = onBattery => { again = 0; wait = TRY_AGAIN; choose(small || !!onBattery); };
  power(host.onBattery);
  host.onPower?.(power);

  return (now, fps, close) => {
    // An unfamiliar card can make the same choice. Count only continuous desktop
    // motion, never a nap, a single stall or the much larger close look. It may only
    // have been another program that kept the PC busy, so full painting is tried again
    // later, each time after a longer wait, so the detail doesn't flicker.
    if (again && now >= again) { again = 0; choose(false); }
    if (close || fps <= 30 || !stage.painted) last = behind = 0;
    else if (!stage.light) {
      const ms = now - last;
      if (!last || ms <= 0 || ms > 250) behind = 0;
      else behind = ms > 40 ? behind + ms : Math.max(0, behind - 4 * ms);
      last = now;
      if (behind >= 4000) { choose(true); again = now + wait; wait = Math.min(2 * wait, 2 * 3600000); }
    }
    return stage.light && !close ? Math.min(30, fps) : fps;
  };
}
