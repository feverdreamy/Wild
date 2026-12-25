// Three small helpers.
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const ease = (dt, tau) => 1 - Math.exp(-dt / Math.max(1e-4, tau));
