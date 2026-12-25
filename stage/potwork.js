// Runs in the background: lays the strokes for a painted pot, a tenth of a second of work that nobody should feel.
import { paint } from './potpaint.js';
import { unpack } from './potkinds.js';
onmessage = ({ data }) => {
  try { const art = paint(unpack(data.dress)); postMessage({ n: data.n, art }, art ? Object.values(art).map(a => a.buffer) : []); }
  catch (e) { postMessage({ n: data.n, error: e.stack || String(e) }); }
};
