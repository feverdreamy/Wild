// One silent, constant-rate AVC track. The samples stay compressed in memory.
// There are no temporary files, real-time recordings or external programs.
const zeros = n => new Uint8Array(n);
const word = n => Uint8Array.of(n >>> 8, n);
const long = n => Uint8Array.of(n >>> 24, n >>> 16, n >>> 8, n);
const text = s => Uint8Array.from(s, c => c.charCodeAt(0));
function join(...parts) {
  const out = zeros(parts.reduce((size, p) => size + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const box = (name, ...parts) => join(long(8 + parts.reduce((n, p) => n + p.length, 0)), text(name), ...parts);
const full = (name, flags, ...parts) => box(name, long(flags), ...parts);
const identity = join(long(65536), zeros(12), long(65536), zeros(12), long(1 << 30));

function colour(space) {
  const id = { bt709: 1, bt470bg: 5, smpte170m: 6, 'iec61966-2-1': 13, bt2020: 9, 'bt2020-ncl': 9 };
  if (!space) return zeros(0);
  return box('colr', text('nclx'), word(id[space.primaries] || 2), word(id[space.transfer] || 2),
    word(id[space.matrix] || 2), Uint8Array.of(space.fullRange ? 128 : 0));
}

function pack({ frames, keys, avcc, space }, width, height, fps) {
  const ftyp = box('ftyp', text('isom'), long(512), text('isomiso2avc1mp41'));
  const count = frames.length, tick = 1000, duration = count * tick;
  const clock = join(zeros(8), long(fps * tick), long(duration));
  const mvhd = full('mvhd', 0, clock, long(65536), word(256), zeros(10), identity, zeros(24), long(2));
  const tkhd = full('tkhd', 7, zeros(8), long(1), zeros(4), long(duration), zeros(16), identity, long(width * 65536), long(height * 65536));
  const mdhd = full('mdhd', 0, clock, word(0x55c4), word(0));
  const hdlr = full('hdlr', 0, zeros(4), text('vide'), zeros(12), text('Wild\0'));
  const vmhd = full('vmhd', 1, zeros(8));
  const dinf = box('dinf', full('dref', 0, long(1), full('url ', 1)));
  const avc1 = box('avc1', zeros(6), word(1), zeros(16), word(width), word(height),
    long(72 << 16), long(72 << 16), zeros(4), word(1), zeros(32), word(24), word(65535),
    box('avcC', avcc), colour(space));
  const stsd = full('stsd', 0, long(1), avc1);
  const stts = full('stts', 0, long(1), long(count), long(tick));
  const stss = full('stss', 0, long(keys.length), ...keys.map(long));
  const stsc = full('stsc', 0, long(1), long(1), long(count), long(1));
  const stsz = full('stsz', 0, long(0), long(count), ...frames.map(frame => long(frame.length)));
  // One contiguous chunk. Put its index before the pictures for immediate playback.
  const stco = full('stco', 0, long(1), long(0));
  const table = box('stbl', stsd, stts, stss, stsc, stsz, stco);
  const mdia = box('mdia', mdhd, hdlr, box('minf', vmhd, dinf, table));
  const moov = box('moov', mvhd, box('trak', tkhd, mdia));
  const at = ftyp.length + moov.length + 8;
  moov.set(long(at), moov.length - 4);  // stco is the last child
  const size = 8 + frames.reduce((sum, b) => sum + b.length, 0);
  return join(ftyp, moov, long(size), text('mdat'), ...frames);
}

function track(fps) {
  const t = { frames: [], keys: [] };
  t.output = (chunk, meta) => {
    try {
      const n = t.frames.length, config = meta?.decoderConfig;
      // With baseline AVC, decoding order and display order must agree.
      if (Math.abs(chunk.timestamp - n * 1e6 / fps) > 1000 || !chunk.byteLength) throw Error('Missing or reordered frame');
      if (config?.description) {
        const bytes = new Uint8Array(config.description);
        if (bytes.length < 7 || bytes[0] !== 1 || !(bytes[5] & 31)) throw Error('Missing AVC settings');
        if (t.avcc && (bytes.length !== t.avcc.length || bytes.some((v, i) => v !== t.avcc[i]))) throw Error('Changed AVC settings');
        t.avcc = bytes; t.space = config.colorSpace;
      }
      if (!t.avcc || (!n && chunk.type !== 'key')) throw Error('No starting frame');
      if (chunk.type === 'key') t.keys.push(n + 1);
      const sample = zeros(chunk.byteLength);
      chunk.copyTo(sample);
      t.frames.push(sample);
    } catch (e) { t.error(e); }
  };
  t.error = e => { t.failure ||= e; };
  return t;
}

const unsupported = () => new DOMException('No local H.264 encoder', 'NotSupportedError');
const stop = encoder => { if (encoder && encoder.state !== 'closed') encoder.close(); };

export async function filmWriter(width, height, fps, { signal } = {}) {
  signal?.throwIfAborted();
  if (!globalThis.VideoEncoder || !globalThis.VideoFrame) throw unsupported();
  const base = { codec: 'avc1.420028', width, height, framerate: fps, bitrate: 12000000,
    latencyMode: 'realtime', avc: { format: 'avc' } };
  let encoder, t, count = 0, closed = false;
  // Software can finish frame one immediately. Some hardware encoders hold
  // it even across flush(), which would leave a silent gap in the film.
  const choices = ['prefer-software', 'no-preference', 'prefer-hardware'];
  function check() {
    signal?.throwIfAborted();
    if (closed) throw new DOMException('Film stopped', 'AbortError');
    if (t?.failure) throw t.failure;
  }
  function close() {
    signal?.removeEventListener('abort', close);
    closed = true; stop(encoder); t = null;
  }
  // A driver can hang both during the capability query and during encoding.
  // Abort must still release the waiting caller and its current picture.
  async function within(work, ms) {
    let timer, abort;
    try {
      return await Promise.race([work, new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Encoder stalled')), ms);
        abort = () => reject(signal.reason);
        signal?.addEventListener('abort', abort, { once: true });
      })]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  async function open() {
    stop(encoder); t = null;
    while (choices.length) {
      const options = { ...base, hardwareAcceleration: choices.shift() };
      const ok = await within(VideoEncoder.isConfigSupported(options), 10000).catch(() => null);
      check();
      if (!ok?.supported) continue;
      try {
        t = track(fps);
        encoder = new VideoEncoder({ output: t.output, error: t.error });
        encoder.configure(options);
        return;
      } catch { stop(encoder); t = null; }
    }
    throw unsupported();
  }
  async function flush(expected) {
    // Keep the first probe short. Slow machines and waking from sleep
    // deserve more time once they have made a good first frame.
    await within(encoder.flush(), expected === 1 ? 10000 : 120000);
    check();
    if (t.frames.length !== expected) throw Error('Incomplete film');
  }
  await open();
  signal?.addEventListener('abort', close, { once: true });
  const stamp = i => Math.round(i * 1e6 / fps);
  return {
    close,
    async add(canvas) {
      check();
      if (canvas.width !== width || canvas.height !== height) throw Error('Wrong film dimensions');
      // Back pressure matters on slow machines. Never skip a growth step.
      if (encoder.encodeQueueSize >= 3 || count - t.frames.length >= 6) await flush(count);
      const frame = new VideoFrame(canvas, { timestamp: stamp(count), duration: stamp(count + 1) - stamp(count), alpha: 'discard' });
      try {
        if (!count) {
          // Some drivers accept configuration but fail on the first image.
          for (;;) {
            try { encoder.encode(frame, { keyFrame: true }); await flush(1); break; }
            catch { signal?.throwIfAborted(); if (closed) check(); await open(); }
          }
        } else encoder.encode(frame, { keyFrame: count % (fps * 2) === 0 });
        count++;
      } finally { frame.close(); }
    },
    async finish() {
      check();
      try {
        if (!count) throw Error('Empty film');
        await flush(count);
        return pack(t, width, height, fps);
      } finally { close(); }
    }
  };
}
