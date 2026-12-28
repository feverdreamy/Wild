// The garden: which pots exist, where they stand, what the hands are doing. Drawing is in stage/stage.js, growing in
// stage/plant.js (in the background, see stage/grower.js), memory in life/garden.js.
import { Stage } from './stage/stage.js';
import { watchGraphics } from './stage/graphics.js';
import { isDyed } from './stage/draw.js';
import { paintRate } from './stage/power.js';
import { newPot, live, grownTo, mist, event, revive, missed, asCutting, waken } from './life/garden.js';
import { sky, place } from './life/sky.js';
import { Ears } from './life/ears.js';
import { Sounds } from './life/sounds.js';
import { nameFor } from './life/names.js';
import { SHELF, potOf, keyOf, shelfPot } from './stage/potsets.js';

const $ = s => document.querySelector(s), clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, ease = (dt, tau) => 1 - Math.exp(-dt / tau);
const host = window.host, here = place();
let open = false, closeReady;
const canvas = $('#view'), graphics = watchGraphics(canvas, host, () => new Stage(canvas, host.onBattery ? 'low-power' : 'default'));
const stage = graphics.stage, ears = new Ears(), sounds = new Sounds();
const G = { pots: [], settings: { hear: true, sounds: true, size: 1, reaction: 1, pace: 1 }, awake: true, up: true, slept: false, away: 0 };
const rate = paintRate(stage, host);
const hand = { x: -1, y: -1, down: false, on: null, drag: null, tool: 'mist', carrying: null, last: 0, spray: false };
let closer = null, closeness = 0, replay = null, busyUntil = 0; sounds.onplay = s => ears.notMe(s);

// ---------- growing, off the main thread so nothing stutters ----------
const growOff = (p, to) => stage.ask('grow', { id: p.id, v: p.v, seed: p.seed, days: to, log: p.log, events: p.events, genome: p.genome });

async function regrow(pot) {
  if (pot.growing) { pot.again = true; return pot.growing; }
  const to = grownTo(pot.p);
  pot.growing = growOff(pot.p, to).then(rec => { pot.record = rec; pot.to = to; pot.view.set(rec); busy(2); noticeSports(pot); if (!pot.p.name && pot.p.days > 2.5 && rec.traits) pot.p.name = nameFor(pot.p.seed, rec.traits); })
    .catch(e => console.error('could not grow ' + pot.p.id + ': ' + e.message)).finally(() => { pot.growing = null; if (pot.again) { pot.again = false; regrow(pot); } });
  return pot.growing;
}
/** Write down each new sport the first time it can be seen. */
function noticeSports(pot) {
  if (!pot.record) return;
  for (const g of pot.record.genomes || []) if (g.note && g.born <= pot.p.days && !pot.p.notes.some(n => n.g === g.id)) pot.p.notes.push({ g: g.id, day: g.born, at: Date.now(), text: g.note });
}

/** Every pot of the shelf exists once. Which plant stands in it? */
const holder = (key, but) => key && G.pots.find(q => q !== but && keyOf(q.p.pot) === key);
function addPot(p) {
  if (holder(keyOf(p.pot))) p.pot = null;
  const pot = { p, view: stage.add(p.id, p.seed, p.genome, p.v, p.pot), record: null, to: 0, growing: null, dirty: true, aged: false, savedAt: performance.now(), t: performance.now(), wall: Date.now() };
  G.pots.push(pot); G.pots.sort((a, b) => a.p.x - b.p.x); regrow(pot); return pot;
}
/** The place furthest from every pot. Desktop icons fill up from the left, so the right side comes first while it has real room. */
function freeSpot() {
  const xs = G.pots.filter(p => p.p.lift < 0.1).map(p => p.p.x), look = from => { let best = 0.8, room = -1; for (let x = from; x < 0.9401; x += 0.005) { const r = Math.min(...xs.map(q => Math.abs(q - x))); if (r > room + 1e-6) { room = r; best = x; } } return [best, room]; };
  if (!xs.length) return 0.8; const [x, room] = look(0.55); if (room > 0.11) return x; for (let x = 0.54; x > 0.06; x -= 0.005) if (Math.min(...xs.map(q => Math.abs(q - x))) > 0.12) return x; return look(0.06)[0];
}
const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
/** Of two dozen seeds, the one least like the plants that are here already waits in the packet, so no two plants of a garden are ever much alike. */
let packet = null;
const fillPacket = () => stage.stranger(Array.from({ length: 24 }, randomSeed)).then(s => packet = s, () => { }), nextSeed = () => { const s = packet ?? randomSeed(); packet = null; return s; };
function plantSeed(opts = {}, ready = p => p) { const pot = addPot(ready(newPot({ seed: opts.seed ?? nextSeed(), x: freeSpot(), ...opts }))); pot.growing.then(fillPacket); sounds.pot(); save(pot, true); busy(30); return pot; }

// ---------- saving ----------
let failed = 0;
/** Resolves to true when the plant is on disk. A plant that has left the garden is never written back into it. */
const save = (pot, now) => {
  if (!G.pots.includes(pot) || pot.leaving) return Promise.resolve(false); pot.dirty = true; if (!now) return; pot.dirty = pot.aged = false; pot.savedAt = performance.now();
  if (pot.view?.built) pot.p.dyed = isDyed(pot.view.built);
  return host.save(pot.p).then(ok => { if (failed > 1) hush(); failed = 0; return !!ok; }, e => {
    pot.dirty = true; console.error('save: ' + e.message); const why = /ENOSPC/.test(e.message) ? ' because the disk is full' : /EPERM|EACCES|EROFS|EBUSY/.test(e.message) ? ' because Windows won\'t let Wild write in its folder' : '';
    if (++failed % 40 === 2) say(`Your plants can't be saved right now${why}. Wild keeps trying.`, 60000); return false;
  });
};
const saveAll = window.saveAll = () => Promise.all(G.pots.map(p => save(p, true)));
// what the hand did is saved within seconds; plain growing, which is worked out again from the time anyway, every five minutes
setInterval(() => { for (const p of G.pots) if (p.dirty || (p.aged && performance.now() - p.savedAt > 300000)) save(p, true); }, 8000);
addEventListener('pagehide', () => saveAll());

// A damaged file, a cancelled picker or a failed save must leave the present garden alone.
let transferring = false;
async function transfer(copyId) {
  if (transferring || filming) return;
  transferring = true;
  let changed = false;
  try {
    if (copyId) {
      const pot = G.pots.find(q => q.p.id === copyId && !q.leaving);
      if (!pot) return say('That plant is no longer here.');
      const text = await host.keepPlant(pot.p);
      if (text) say(text, 6500);
      return;
    }
    const choice = await host.findPlant();
    if (!choice) return;
    if (choice.message) return say(choice.message, 8000);
    const others = G.pots.filter(q => q.p.id !== choice.id);
    // A pot exists only once on the shelf. Never silently change either plant's pot.
    const key = keyOf(choice.pot);
    const other = !G.one && key && others.find(q => keyOf(q.p.pot) === key);
    if (other) {
      await host.bringPlant(null);
      return say((other.p.name || 'Another plant') + ' is using that pot. Give it a different pot first, then try again.', 11000);
    }
    if (G.pots.some(p => p.leaving) || !(await saveAll()).every(Boolean)) {
      await host.bringPlant(null);
      return say('Wild couldn’t save what’s here. Please try again in a moment.', 8000);
    }
    const crowded = !G.one && others.some(q => Math.abs(q.p.x - choice.x) < .085 && Math.abs(q.p.lift - choice.lift) < .1);
    changed = await host.bringPlant(choice.id, crowded ? freeSpot() : null);
    if (!changed) say('Wild couldn’t bring your plant here. Keep its copy and try again.', 9000);
  } catch { say('Wild couldn’t finish that. Keep your copy and try again.', 8000); }
  finally { transferring = changed; }
}

// ---------- layout ----------
/** Paint at full speed for s seconds. */
const busy = s => { busyUntil = Math.max(busyUntil, performance.now() + s * 1000); if (nap) { clearTimeout(nap); nap = 0; raf = requestAnimationFrame(frame); } };
stage.changed = () => busy(1);
function deskPose(pot) {                                  // where a pot stands and how many pixels a unit is
  const W = innerWidth, H = innerHeight, b = pot.view.bounds(), S = G.settings.size * clamp(H / 900, 0.75, 1.8);
  const k = Math.min(250 * S, 470 * S / Math.max(0.1, b.top - b.low), 640 * S / Math.max(0.1, b.wide));
  return { x: pot.p.x * W, y: floorY(k) - pot.p.lift * roomUp(S), k };
}
const floorY = k => innerHeight - 8 - 0.05 * k, roomUp = S => Math.max(60, innerHeight - 500 * S);          // the pot's front edge sits a little below its middle
/** The plant stands in the middle, or as far to the left of the shelf as it needs. */
function closeX() { const s = $('#shelf'); if (closer?.first && s.hidden) return innerWidth * 0.63; return Math.min(innerWidth * 0.52, s.hidden ? 1e9 : innerWidth * 0.77 - s.offsetWidth - 40); }
function closePose(pot) {
  const b = pot.view.bounds(), H = innerHeight, k = Math.min(H * 0.66 / Math.max(0.42, b.top - b.low), innerWidth * 0.46 / Math.max(0.3, b.wide));
  const e = grownUp(pot); return { x: closer.x, y: H * mix(0.71, 0.80, e), k: k * mix(0.86, 1, e) * closer.zoom };
}

/** The spot under the pointer is held in its place while zooming, and the plant turns about it. Coming back out lets go of it. */
function holdHere(x, y) { const v = closer.pot.view, h = v.pick(x, y), depth = h?.depth ?? (closer.hold ? v.camera.project(...closer.hold.p)[2] : v.camera.D); closer.hold = { p: v.camera.spot(x, y, depth), x, y, w: 1, depth }; if (h?.point) closer.focus = closer.hold.p; closer.look = null; }
/** The lens turns to a place on the plant when the pointer has rested there for a moment, not to all it passes on its way to a button. */
function focusOn(now) { const l = closer.look; if (l && now - l.at > 250) { closer.focus = l.p; closer.look = null; busy(1); } }
function zoomBy(dt) {
  const c = closer; c.x = mix(c.x, closeX(), ease(dt, 0.12)); c.zoom = mix(c.zoom, c.wantZoom, ease(dt, c.own ? 0.5 : 0.14));
  // until somebody takes the lens in hand it is near a seedling, and draws back as the plant grows
  if (c.own) { c.wantZoom = c.first ? ($('#shelf').hidden ? 0.88 : 0.74) : $('#shelf').hidden ? nearSeedling(c.pot) : 1; const v = c.pot.view, w = clamp((c.zoom - 1) / 0.6); c.lift = mix(c.lift ?? (v.sprout || 0), v.sprout || 0, ease(dt, 0.5)); c.hold = w ? { p: [0, v.own.soil + 0.01 + c.lift * 0.5, 0], x: c.x, y: innerHeight * 0.6, w: w * w * (3 - 2 * w), depth: v.camera.D, keep: true } : null; }
  if (c.hold && c.wantZoom < 1.5 && !c.hold.keep) { c.hold.w *= Math.exp(-dt / 0.22); if (c.hold.w < 0.002) c.hold = null; }
}

// ---------- hands ----------
const at = (x, y) => { let hit = null; const list = closer ? [closer.pot] : G.pots; for (const pot of list) { const h = pot.view.pick(x, y); if (h && (!hit || h.score > hit.score)) hit = { ...h, pot }; } return hit; };
let solid = false; const solidify = v => { if (v !== solid) { solid = v; host.hit(v); } };
// an open flower at the pointer, or else the nearest one within a finger's breadth of it: plants sway, and petals are thin
function flowerNear(x, y) { let h = at(x, y); for (let r = 8; !h?.flower && r <= 24; r += 8) for (let i = 0; i < 8 && !h?.flower; i++) h = at(x + r * Math.cos(i * 0.785), y + r * Math.sin(i * 0.785)) || h; return h?.flower ? h : null; }
const onChip = (x, y) => { if ($('#chip').hidden) return false; const r = $('#chip').getBoundingClientRect(); return x > r.left - 6 && x < r.right + 6 && y > r.top - 6 && y < r.bottom + 6; };
function hover(x, y, far) {                              // far: only known from the slow poll. The pointer may be in another window that covers the plant
  hand.x = x; hand.y = y; if (hand.drag) return;
  const over = !$('#menu').hidden || !$('#ask').hidden || onChip(x, y); const hit = hand.on = over ? null : at(x, y);
  if (!closer) solidify(!!hit || over || hand.down);
  canvas.style.cursor = cursorFor(hit);
  if (closer) closer.look = hit?.point && !replay ? { p: hit.pot.view.camera.spot(x, y, hit.depth), at: performance.now() } : null;
  if (hit) { if (!far) busy(1.5); if (hand.spray) hand.wetting = hit.pot; }
  showCut(closer && !replay && hand.tool === 'snip' && hit && !hit.potBody ? hit : null);
}
const svg = (s, x, y) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='40' height='40' fill='none' stroke='#fff' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'>${s}</svg>`)}") ${x} ${y}, crosshair`;
const shade = d => `<g stroke='#111a' stroke-width='4'>${d}</g>${d}`;
const BOTTLE = shade(`<path d='M14 17h10v4l3 4v9a2 2 0 0 1-2 2H15a2 2 0 0 1-2-2v-9l2-4M16 17v-5h9v3M16 12h-4l-3 2M20 12V9h5'/>`) + `<g fill='#fff' stroke='none'><circle cx='4' cy='9' r='1.3'/><circle cx='3' cy='14' r='1'/><circle cx='5' cy='18' r='1'/></g>`;
const CUR = {
  mist: svg(BOTTLE, 4, 13), mistRight: svg(`<g transform='matrix(-1 0 0 1 40 0)'>${BOTTLE}</g>`, 35, 13),      // the bottle points the way the mist goes
  snip: svg(shade(`<path d='M6 6l17 19M6 6l19 14'/><circle cx='26' cy='30' r='4'/><circle cx='32' cy='23' r='4'/>`), 6, 6),
  pollen: svg(shade(`<path d='M33 33L16 16M16 16c-1-5-5-8-9-9 1 5 4 9 9 9z'/>`), 8, 8),
};
const bottle = h => stage.leans(h.pot.view, hand.x) > 0 ? CUR.mistRight : CUR.mist;
const cursorFor = h => closer ? (h && !h.potBody ? hand.tool === 'touch' ? 'grab' : hand.tool === 'mist' ? bottle(h) : CUR[hand.tool] : 'grab') : !h ? 'default' : h.potBody ? 'grab' : hand.carrying && h.flower ? CUR.pollen : bottle(h);

host.onPointer(p => { if (!closer) hover(p.x, p.y, true); });
canvas.addEventListener('pointermove', e => {
  busy(2); const dx = e.clientX - hand.x, dy = e.clientY - hand.y, sp = Math.hypot(dx, dy);
  if (hand.drag) {
    const d = hand.drag; d.moved += sp; hand.x = e.clientX; hand.y = e.clientY;
    if (d.kind === 'pot' && d.moved > 4) { const S = G.settings.size * clamp(innerHeight / 900, 0.75, 1.8); d.pot.p.x = clamp((e.clientX - d.ox) / innerWidth, 0.02, 0.98); d.pot.p.lift = clamp((floorY(d.pot.view.at.k) - (e.clientY - d.oy)) / roomUp(S)); if (d.pot.p.lift < 0.035) d.pot.p.lift = 0; tag(null); }
    if (d.kind === 'pan' && closer.hold) { closer.hold.x += dx; closer.hold.y += dy; }
    if (d.kind === 'orbit' && d.moved > 40) closer.focus = closer.zoom > 1.5 && closer.hold ? closer.hold.p : null;
    if (d.kind === 'orbit') { closer.yaw += dx * 0.008; closer.pitch = clamp(closer.pitch + dy * 0.005, -0.25, 1.1); }
    return;
  }
  hover(e.clientX, e.clientY);
  if (hand.on?.organ !== undefined && sp > 2 && (hand.tool === 'touch' || !hand.down)) { hand.on.pot.view.touch(hand.on.organ, dx, dy); if (sp > 14 && Math.random() < 0.12) sounds.rustle(clamp(sp / 60)); }
});
canvas.addEventListener('pointerleave', () => { if (closer) closer.look = null; });
canvas.addEventListener('pointerdown', e => {
  $('#menu').hidden = true; busy(3); if (!$('#ask').hidden) return $('#ask').dispatchEvent(new Event('cancel'));      // a click beside a question means no
  if (e.button !== 0 && !closer) return; canvas.setPointerCapture(e.pointerId); hand.down = true;
  hover(e.clientX, e.clientY); const h = hand.on; hand.at = performance.now();
  if (closer) {
    if (closer.look) focusOn(1e12);
    if (e.button !== 0) { mine(); holdHere(e.clientX, e.clientY); if (closer.hold) closer.hold.keep = true; hand.drag = { kind: 'pan', moved: 0 }; return; }
    if (!h || h.potBody || hand.tool === 'touch') { hand.drag = { kind: 'orbit', moved: 0 }; return; }
    if (hand.tool === 'mist') return startSpray(); if (hand.tool === 'snip') return snip(h); if (hand.tool === 'pollen') return pollen(flowerNear(e.clientX, e.clientY) || h); return;
  }
  const f = hand.carrying && flowerNear(e.clientX, e.clientY); if (f) return pollen(f);
  if (!h) return;
  if (h.potBody) { const s = deskPose(h.pot); hand.drag = { kind: 'pot', pot: h.pot, ox: e.clientX - s.x, oy: e.clientY - s.y, moved: 0 }; return; }
  startSpray();
});
const release = () => {
  if (hand.drag?.kind === 'pot' && hand.drag.moved > 4) { sounds.pot(); G.pots.sort((a, b) => a.p.x - b.p.x); save(hand.drag.pot); hand.drag.pot.view.jolt(0.5); }
  hand.drag = null; hand.down = false; stopSpray();
};
canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release); addEventListener('blur', release);
canvas.addEventListener('dblclick', () => { if (!closer && hand.on) openClose(hand.on.pot); });
canvas.addEventListener('wheel', e => { const n = $('#notes'), r = n.getBoundingClientRect(); if (closer && n.scrollHeight > n.clientHeight + 2 && getComputedStyle(n).opacity > .5 && e.clientX < r.right && e.clientX > r.left && e.clientY > r.top && e.clientY < r.bottom) { n.scrollTop += e.deltaY; return; } if (closer) { mine(); closer.wantZoom = clamp(closer.wantZoom * Math.exp(-e.deltaY * 0.0012), 0.8, 12); if (e.deltaY < 0 || closer.wantZoom >= 1.5) holdHere(e.clientX, e.clientY); else if (closer.hold) closer.hold.keep = false; busy(2); } }, { passive: true });
canvas.addEventListener('contextmenu', e => { e.preventDefault(); if (closer) return; hover(e.clientX, e.clientY); if (hand.on) openMenu(e.clientX, e.clientY, hand.on.pot); });

function startSpray() { hand.spray = true; hand.wetting = hand.on?.pot || closer?.pot; sounds.spray(true); }
const FILL = 6.5;                                        // seconds of spraying that fill a dry pot
/** A pot fills by how long it is sprayed, so that every plant drinks alike, however small its leaves. */
function pour(dt) { const pot = hand.wetting, b = pot?.view.box(), pad = 40; if (!b || hand.x < b.x - pad || hand.x > b.x + b.w + pad || hand.y < b.y - pad || hand.y > b.y + b.h + pad) return; mist(pot.p, dt / FILL); pot.dirty = true; }
function stopSpray() { if (hand.spray) { hand.spray = false; sounds.spray(false); if (hand.on) save(hand.on.pot); } }

async function snip(h) {
  if (h.potBody) return; if (replay) return say('This is its past. Slide to now to cut it.'); const pot = h.pot, cut = pot.view.branchAt(h);                         // { node, organs, flowers, rows, gi }
  if (!cut) return say('That is the main stem at the soil. Snip a little higher.'); showCut(h); hand.down = false; const rows = hand.cut = cut.rows.map(r => pot.view.built.id[r]), turn = shown.turn, genome = await stage.ask('genome', { id: pot.p.id, gi: cut.gi }); if (hand.cut !== rows) return; if (shown.turn !== turn || replay || hand.tool !== 'snip') { hand.cut = null; return showCut(null); }      // somebody has gone on meanwhile: to another branch, another tool, the shelf, the past or the desk
  const n = (k, w) => k ? `${k} ${k === 1 ? w[0] : w[1]}` : '', takes = [n(cut.flowers, ['flower', 'flowers']), n(cut.organs, ['leaf', 'leaves'])].filter(Boolean).join(' and ');
  const big = !G.one && cut.organs >= 4 && genome, tip = !cut.flowers && cut.organs < 4, a = await question(tip ? 'Pinch this tip? The buds below it will wake.' : `Cut here? It takes off ${takes}, and the buds below will wake.`, big ? ['Cut it and plant it', 'Just cut', 'Leave it'] : [tip ? 'Pinch it' : 'Cut it', 'Leave it']);
  showCut(null); hand.cut = null; if (a === 'Leave it' || !a) return;
  sounds.snip(); const day = pot.p.days, was = pot.view.flow.b, e = event(pot.p, 'cut', { node: cut.node }); pot.view.flow.snip = cut.node; let child = null; await regrow(pot); save(pot, true); pot.view.jolt(0.8);
  if (a === 'Cut it and plant it') {
    // a bigger piece makes a bigger young plant
    child = plantSeed({ origin: 'cutting', parents: [pot.p.id], genome }, p => asCutting(p, clamp(14 + cut.organs * 0.3, Math.min(14, day), Math.min(45, day)), pot.p)); child.p.notes.push({ day: 0, at: Date.now(), text: `Cut from ${pot.p.name || 'a seedling'} on its day ${Math.floor(day)}.` }); save(child, true);
  }
  say(child ? 'The cutting is in its own pot on your desktop.' : tip ? 'Pinched.' : 'Cut.', 9000, ['Undo', async () => { pot.p.events = pot.p.events.filter(x => x !== e); if (was && !replay) pot.view.take(was); say('Undone.'); const back = regrow(pot); save(pot, true); if (child) await retire(child, true); await back; save(pot, true); }]);
}
async function pollen(h) {
  if (G.one) return;
  if (!h.flower) return say('Pollen comes from open flowers.'); if (hand.carrying && performance.now() - hand.carrying.at < 700) return;      // a double click
  const had = hand.carrying, g = await h.pot.view.genomeAt(h); if (!g || hand.carrying !== had) return;
  if (!hand.carrying) { hand.carrying = { id: h.pot.p.id, name: h.pot.p.name, genome: g, at: performance.now() }; stage.puff(h, 0.6); carry(); return; }
  const c = hand.carrying; hand.carrying = null; carry(); stage.puff(h, 1);
  const child = plantSeed({ origin: 'cross', parents: [h.pot.p.id, c.id], genome: { mother: g, father: c.genome } });
  child.p.notes.push({ day: 0, at: Date.now(), text: c.id === h.pot.p.id ? `Seed of ${c.name}, from its own pollen.` : `${h.pot.p.name || 'Unnamed'} crossed with ${c.name || 'unnamed'}.` }); save(child, true); say('A seed set, and it is in a new pot.');
}

/** What the hand is carrying, and what to do with it. */
function carry() {
  const c = hand.carrying, e = $('#chip'); e.hidden = !c; e.classList.toggle('up', !!closer); if (!c) return;
  e.children[0].textContent = `Carrying pollen from ${c.name || 'a flower'}. ` + (closer ? 'Click a flower here, or press Back and click one on another plant.' : 'Click an open flower on any plant.'); above(e);
}
const putDown = () => { hand.carrying = null; carry(); hover(hand.x, hand.y); };
$('#chip button').onclick = putDown;

// ---------- close look ----------
const grownUp = pot => { const b = pot.view.bounds(); return clamp((b.top - b.low - 0.3) / 0.35, 0, 1); }, startPitch = pot => mix(0.62, 0.12, grownUp(pot));      // a seedling is looked down on, into its pot
/** How much closer the lens goes to a plant that is still tiny in its pot. */
const nearSeedling = pot => { const v = pot.view, h = v.sprout; return h === null ? 1 : 1 + clamp(h ? 0.38 / (h + 0.03) - 1 : 1.2, 0, 3.8) * clamp((10 - v.built.day) / 5); };
const mine = () => { if (closer.own) { closer.own = false; closer.focus ??= closer.hold?.p; } };      // from now on the hand holds the lens
function openClose(pot) {
  closer = { pot, yaw: 0, pitch: startPitch(pot), zoom: nearSeedling(pot), wantZoom: 1, own: true, x: innerWidth * 0.52, hold: null, focus: null, look: null, from: deskPose(pot) }; replay = null; host.closeLook(true); solid = false; tag(null); setTool('mist'); $('#close').hidden = false; $('#when').value = 1000; hush(); busy(4); refreshClose(); carry();
}
function leave() { if (!closer) return; filming?.abort(); if (closer.first) met(closer.pot); shelf(false); stopSpray(); replay = null; showCut(null); if (!$('#ask').hidden) $('#ask').dispatchEvent(new Event('cancel')); $('#close').hidden = true; hand.drag = null; const c = closer; closer = null; stage.leaving = c; host.closeLook(false); solid = false; G.leftAt = performance.now(); hush(); carry(); hover(hand.x, hand.y); busy(3); }
function setTool(t) { hand.tool = t; showCut(null); document.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t)); }
// ---------- the shelf of pots ----------
const shown = { of: null, turn: 0, pics: new Map() };
function shelf(open) {
  const e = $('#shelf'), on = !!(open && closer); unask(); e.hidden = !on; $('#pots').setAttribute('aria-pressed', on); $('#close').classList.toggle('pots', on); shown.turn++; if (!on) return; busy(3); if (!closer.own && closer.wantZoom > 1.4) { closer.wantZoom = 1; if (closer.hold) closer.hold.keep = false; }
  const pot = closer.pot; if (shown.of !== pot) { shown.of = pot; shown.pics.clear(); }
  const tell = key => { const s = key && shelfPot(key), h = holder(key, pot); e.querySelector('h2').textContent = s ? s.name : 'The pot it came in'; e.querySelector('header p').textContent = h ? `${h.p.name || 'A seedling'} stands in it.` : s ? s.note + '.' : 'Made for this plant.'; };
  const row = [{ key: null, name: 'The pot it came in' }, ...SHELF].map(s => {
    const b = document.createElement('button'), key = s.key; b.dataset.pot = key || 'own'; b.className = !key ? 'own' : s.set ? '' : 'one'; b.onpointerenter = b.onfocus = () => tell(key); b.onclick = () => wear(pot, key, b); const i = document.createElement('i'); i.textContent = s.name; b.append(i); return b; });
  const box = e.querySelector('div'); box.replaceChildren(...row); box.scrollTop = 0; box.onpointerleave = shown.tell = () => tell(keyOf(pot.p.pot)); tell(keyOf(pot.p.pot)); marks(); fillShelf(pot, shown.turn);
}
/** Which one it stands in, and which are in use. */
function marks() {
  if ($('#shelf').hidden || !closer) return; const pot = closer.pot, mine = keyOf(pot.p.pot);
  for (const b of $('#shelf').querySelectorAll('button')) { const key = b.dataset.pot === 'own' ? null : b.dataset.pot, h = holder(key, pot), name = key ? shelfPot(key).name : 'The pot it came in'; b.setAttribute('aria-pressed', key === mine); b.classList.toggle('with', !!h); b.querySelector('small')?.remove(); if (h) { const s = document.createElement('small'); s.textContent = h.p.name || 'Seedling'; b.append(s); } b.setAttribute('aria-label', name + (h ? `, ${h.p.name || 'a seedling'} stands in it` : '')); }
}
/** Every pot as it would look for this plant, painted one after the other while somebody looks. */
async function fillShelf(pot, turn) {
  const size = b => Math.round(clamp(Math.min(b.clientWidth, b.clientHeight), 90, 260) * Math.min(2, devicePixelRatio || 1)), L = [...$('#shelf').querySelectorAll('button')], put = b => { const c = shown.pics.get(b.dataset.pot); if (c && !b.querySelector('canvas')) b.prepend(c); }; L.forEach(put); const box = $('#shelf>div'), left = L.filter(b => !shown.pics.has(b.dataset.pot)), seen = b => b.offsetTop + b.offsetHeight > box.scrollTop + box.offsetTop && b.offsetTop < box.scrollTop + box.offsetTop + box.clientHeight;      // what is in view comes first
  stage.firePots(SHELF.map(s => s.kind));
  while (left.length) { if (shown.turn !== turn) return; const b = left.splice(Math.max(0, left.findIndex(seen)), 1)[0]; try { const c = await stage.potPicture(pot.view, b.dataset.pot === 'own' ? null : potOf(b.dataset.pot), size(b)); if (shown.of !== pot) return; if (c) { shown.pics.set(b.dataset.pot, c); put(b); } } catch (e) { console.error('shelf: ' + e.message); } }
}
/** The same before the shelf is opened, while somebody still reads, so the pots are there at once. */
async function foretaste(pot) {
  if (shown.of !== pot) { shown.of = pot; shown.pics.clear(); } stage.firePots(SHELF.map(s => s.kind)); const turn = shown.turn, w = clamp(innerWidth * 0.21, 352, 560) - 24, dots = Math.min(2, devicePixelRatio || 1);
  for (const s of [{ key: null }, ...SHELF]) { if (shown.turn !== turn || shown.of !== pot) return; const id = s.key || 'own', size = !s.key ? w / 2.5 : s.set ? w / 3 - 13 : w / 2.24 - 13; if (!shown.pics.has(id)) try { const c = await stage.potPicture(pot.view, s.key ? potOf(s.key) : null, Math.round(clamp(size, 90, 260) * dots)); if (shown.of !== pot) return; if (c) shown.pics.set(id, c); } catch (e) { console.error('shelf: ' + e.message); } }
}
/** Puts it into this pot. If another plant stands there, the two change places. */
async function wear(pot, key, button) {
  if (!$('#ask').hidden) $('#ask').dispatchEvent(new Event('cancel')); if (key === keyOf(pot.p.pot)) return; const other = holder(key, pot), was = pot.p.pot, name = other && (other.p.name || 'A seedling');
  if (other && await question(`${name} stands in this pot, and there is only one of it. Swap their pots?`, ['Swap them', 'Leave it']) !== 'Swap them') return;
  if (!G.pots.includes(pot) || other && !G.pots.includes(other)) return; pot.p.pot = potOf(key); if (other) other.p.pot = was; marks(); shown.tell?.(); button?.classList.add('busy');
  const done = await Promise.all([pot, ...other ? [other] : []].map(q => q.view.setPot(q.p.pot))); button?.classList.remove('busy');
  if (done.includes(false)) { if (keyOf(pot.p.pot) === key) { pot.p.pot = was; pot.view.setPot(was); if (other) { other.p.pot = potOf(key); other.view.setPot(other.p.pot); } marks(); say('That pot could not be made just now.'); } return; }
  if (done[0]) { sounds.pot(); pot.view.jolt(0.4); } save(pot, true); if (other) save(other, true); busy(2);
}
$('#pots').onclick = () => shelf($('#shelf').hidden);
/** The first time somebody sees the one plant that is theirs: what it is, and then the choice of its pot. It comes back at the next opening until it has been seen through. */
const HELLO = [
  ['This one is yours', ['It grows from a seed drawn just now, out of more than four billion. Nobody else has it, and nobody has ever seen what it will become.', 'It mutates as it grows. A leaf takes a new shape, a branch a new colour, and each part passes on what it became. Your care, the light and the music you play shape it too.', 'So there is no better one to look for. The longer you keep it, the more it is like nothing else.'], 'Choose its pot'],
  ['Choose its pot', ['Take your time and look at them all. Many are painted with leaves and flowers from your plant\'s own seed.', 'You can change the pot whenever you like. The plant stays.'], 'Done'],
];
function hello(pot, step = 0) {
  if (!step) { openClose(pot); closer.first = true; closer.zoom = 0.88; closer.x = closeX(); $('#close').classList.add('first'); foretaste(pot); } else shelf(true);
  const e = $('#hello'), [title, lines, go] = HELLO[step], [h, box, b] = e.children; e.hidden = false; e.classList.toggle('next', !!step); h.textContent = title; box.replaceChildren(...lines.map(t => { const p = document.createElement('p'); p.textContent = t; return p; })); b.textContent = go; b.onclick = () => step ? leave() : hello(pot, 1);
  const already = $('#already'); already.hidden = !!step || !host.findPlant; already.onclick = () => transfer();
  e.focus();
}
function met(pot) { $('#hello').hidden = true; $('#close').classList.remove('first'); pot.p.met = true; save(pot, true); setTimeout(() => say('Hold the mouse on it to water it. Double-click it to look closer, right-click it for everything else.', 20000), 900); }
const ageOf = p => p.days < 1 ? 'Just planted' : `Day ${Math.floor(p.days)}`;      // its own days, which run quickly while it is young
function planted(p) { const d = Math.round((new Date().setHours(12, 0, 0, 0) - new Date(p.planted).setHours(12, 0, 0, 0)) / 86400000); return d < 1 ? 'Planted today' : d === 1 ? 'Planted yesterday' : `Planted ${d} days ago`; }
const thirst = m => m > 0.72 ? 'well watered' : m > 0.42 ? 'happy' : m > 0.18 ? 'a little dry' : m > 0.03 ? 'thirsty' : 'very dry';
function refreshClose() {
  if (!closer) return; const p = closer.pot.p, h = $('#close h1'); if (document.activeElement !== h) h.textContent = p.name || 'Seedling';
  $('#close header p').textContent = `${planted(p)}${p.days >= 1 ? `, day ${Math.floor(p.days)} of its own life` : ''}. ${thirst(p.moisture).replace(/^./, c => c.toUpperCase())}.`; $('#play').textContent = !replay ? 'Replay' : replay.playing ? 'Pause' : 'Play';
  const box = $('#notes'), key = p.id + p.notes.length; if (box.dataset.key !== key) { box.dataset.key = key; box.replaceChildren(...p.notes.slice().reverse().map(n => { const e = document.createElement('p'), b = document.createElement('b'); b.textContent = n.day ? `Day ${Math.floor(n.day)}` : 'Beginning'; e.append(b, n.text); if (n.g !== undefined) { e.className = 'on'; e.onpointerenter = () => { hand.note = n.g; busy(1); if (!kinSpots(n.g).length) say('Nothing of that shoot can be seen on this day.'); }; e.onpointerleave = () => { hand.note = null; busy(1); }; } return e; })); }
  $('#life output').textContent = replay ? `day ${Math.floor(replay.day)}` : 'now';
  const low = $('#notes').lastElementChild; $('#notes').classList.toggle('long', !!low && low.offsetTop + low.offsetHeight > $('#side').clientHeight);      // more notes than there is room for: they fade out below
}
setInterval(refreshClose, 1000);
$('#close h1').addEventListener('focus', e => { e.target.was = e.target.textContent; setTimeout(() => getSelection().selectAllChildren(e.target), 0); });
$('#close h1').addEventListener('blur', e => { const v = e.target.textContent.replace(/\s+/g, ' ').trim().slice(0, 60); if (closer && v && v !== e.target.was) { closer.pot.p.name = v; save(closer.pot, true); } refreshClose(); });
$('#close h1').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); if (e.key === 'Escape') e.target.textContent = closer?.pot.p.name || ''; e.target.blur(); } });
document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool)); $('#back').onclick = leave;
$('#when').oninput = e => { unask(); closer.focus = closer.look = null; const v = e.target.value / 1000; replay = v >= 1 ? null : { day: closer.pot.p.days * v * v, playing: false }; busy(3); refreshClose(); };
const ease01 = v => v * v * (3 - 2 * v), unease = y => { let a = 0, b = 1; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (ease01(m) < y) a = m; else b = m; } return a; };
$('#play').onclick = () => { unask(); showCut(null); closer.focus = closer.look = null; replay = !replay ? { day: 0, t: 0, playing: true } : replay.playing ? { ...replay, playing: false } : { ...replay, t: unease(clamp(replay.day / Math.max(1e-6, closer.pot.p.days))), playing: true }; busy(30); refreshClose(); };
$('#photo').onclick = async () => { let path = null; try { const f = await stage.photo(closer.pot.view, renderList()); path = f && await host.picture(closer.pot.p.name || 'Seedling', f); } catch (e) { console.error('picture: ' + e.message); } if (path) say('The picture is saved.', 9000, host.showPicture && ['Show it', () => host.showPicture(path)]); else say('The picture could not be saved.'); };
// Only the film sees the copy. Changing a pot or stepping through a replay
// never changes the owner's history. An interrupted film never reaches disk.
let filming = null;
$('#film').onclick = async () => {
  if (filming || transferring || !closer || closer.first) return;
  const source = closer.pot, p = structuredClone(source.p);
  const dialog = $('#printing'), status = $('#printing p'), bar = $('#printing progress'), stop = $('#printing button');
  const preview = $('#printing canvas'), brush = preview.getContext('2d');
  const control = filming = new AbortController(), { signal } = control;
  let file, writer, saved = false, message = 'The film couldn’t be made. Your plant is safe.';
  try {
    stopSpray(); unask(); hush(); shelf(false);
    brush.clearRect(0, 0, preview.width, preview.height);
    brush.textAlign = 'center'; brush.fillStyle = '#f4f1ea';
    brush.font = 'italic 38px Georgia,serif';
    brush.fillText(p.name || 'Seedling', preview.width / 2, preview.height / 2 + 12, preview.width * .85);
    bar.value = 0; stop.disabled = false; status.textContent = 'Getting ready…';
    dialog.oncancel = e => { e.preventDefault(); if (!stop.disabled) control.abort(); };
    stop.onclick = () => control.abort();
    dialog.showModal();
    const [{ filmWriter }, { paintLife }] = await Promise.all([import('./stage/mp4.js'), import('./stage/portrait.js')]);
    signal.throwIfAborted();
    writer = await filmWriter(1080, 1080, 30, {signal});
    let count = 0;
    await paintLife(p, {
      signal,
      async add(canvas) {
        signal.throwIfAborted();
        if (count % 4 === 0 || count === 359) brush.drawImage(canvas, 0, 0, preview.width, preview.height);
        await writer.add(canvas); count++;
      },
      progress(value) {
        const frame = Math.round(value * 360);
        bar.value = frame;
        status.textContent = 'Painting the film · ' + Math.floor(100 * value) + '%';
      }
    });
    if (count !== 360) throw Error('Incomplete film');
    status.textContent = 'Finishing the film…';
    const bytes = await writer.finish();
    signal.throwIfAborted();
    stop.disabled = true;
    message = 'The film couldn’t be saved. Check the space in your pictures folder.';
    file = await host.film(p.name || 'Seedling', bytes);
    saved = !!file;
  } catch (e) {
    if (e.name === 'NotSupportedError') message = 'This computer can’t make a film. You can still save a picture.';
    else if (!signal.aborted) console.error('film: ' + e.message);
  } finally {
    writer?.close();
    dialog.close(); filming = null; busy(1);
    if (closer?.pot === source) {
      if (saved) say('The film is saved.', 9000, host.showPicture && ['Show it', () => host.showPicture(file)]);
      else if (!signal.aborted) say(message, 6500);
    }
  }
};
addEventListener('keydown', e => { if (filming) return; if (e.key === 'Escape') { if (!$('#ask').hidden) $('#ask').dispatchEvent(new Event('cancel')); else if (hand.carrying) putDown(); else if (!$('#shelf').hidden && !closer?.first) shelf(false); else leave(); } const t = { 1: 'mist', 2: 'touch', 3: 'snip', 4: G.one ? null : 'pollen' }[e.key]; if (closer && t) setTool(t); });

/** A short line across the stem, where the scissors would close. */
function showCut(h) {
  const e = $('#cut'), c = h && h.pot.view.branchAt(h), m = c && h.pot.view.cutLine(c.node); if (!m) { e.hidden = true; return; }
  e.hidden = false; e.style.width = m.w + 'px'; e.style.transform = `translate(${m.x - m.w / 2}px,${m.y - 1}px) rotate(${m.a}rad)`; e.dataset.n = c.organs + c.flowers;
}

/** Where on the screen everything stands that grew from this change. */
function kinSpots(g) {
  const v = closer?.pot.view, b = v?.built, L = []; if (!b || !closer.pot.record) return L;
  const kin = new Set([g]), d = b.organs; for (const x of closer.pot.record.genomes) if (kin.has(x.parent)) kin.add(x.id);
  for (const rows of [b.leaf, b.petal]) for (const r of rows) { const k = r * 64; if (kin.has(d[k + 47]) && d[k + 3] <= b.day) L.push(v.camera.project(d[k], d[k + 1], d[k + 2]).slice(0, 2)); } return L;
}
const spots = rows => { const v = closer.pot.view, d = v.built?.organs; return d ? rows.map(id => v.slotOf(id)).filter((r, i) => r >= 0 && v.built.id[r] === rows[i]).map(r => v.camera.project(d[r * 64], d[r * 64 + 1], d[r * 64 + 2]).slice(0, 2)) : []; };
/** Point at a note, and a ring shows which shoot it means. While it asks about a cut, it shows what would come off. */
function ring() {
  const e = $('#where'), L = !closer ? [] : hand.cut ? spots(hand.cut) : hand.note != null && closer.zoom < 1.45 ? kinSpots(hand.note) : []; if (!L.length) { e.hidden = true; return; }
  const x = L.reduce((s, p) => s + p[0], 0) / L.length, y = L.reduce((s, p) => s + p[1], 0) / L.length, off = L.map(p => Math.hypot(p[0] - x, p[1] - y)), r = hand.cut ? Math.max(...off) + 16 : Math.sqrt(off.reduce((s, d) => s + d * d, 0) / L.length) * 1.5 + 24;
  e.hidden = false; e.style.width = e.style.height = 2 * r + 'px'; e.style.transform = `translate(${x - r}px,${y - r}px)`;
}

// ---------- small words ----------
function tag(pot) { const t = $('#tag'); if (!pot || closer) return t.classList.remove('on'); const b = pot.view.box(); t.children[0].textContent = pot.p.name || 'Seedling'; t.children[1].textContent = `${ageOf(pot.p)}, ${thirst(pot.p.moisture)}`; const w = t.offsetWidth, h = t.offsetHeight; t.style.transform = `translate(${clamp(b.x + b.w / 2 - w / 2, 6, innerWidth - w - 6)}px,${Math.max(6, b.y - h - 10)}px)`; t.classList.add('on'); }
/** Words on the desk stand above the plants in the middle of it, never on them. */
function above(e) {
  if (closer) return e.style.bottom = ''; const w = e.offsetWidth / 2 + 10, m = innerWidth / 2; let y = innerHeight - 30;
  for (const p of G.pots) { const b = p.view.box(); if (b && b.x < m + w && b.x + b.w > m - w) y = Math.min(y, b.y); } const c = $('#chip'); if (e !== c && !c.hidden) y = Math.min(y, c.getBoundingClientRect().top); e.style.bottom = clamp(innerHeight - y + 14, 16, innerHeight - 60) + 'px';
}
let sayT; const hush = () => $('#say').classList.remove('on');
/** act: [word on the button, what it does]. Only while the close look is open, where buttons can be reached. */
function say(t, stay = 4200, act = null) { const e = $('#say'); e.textContent = t; e.classList.toggle('near', !!closer); above(e); if (act && closer) { const b = document.createElement('button'); b.textContent = act[0]; b.onclick = () => { hush(); act[1](); }; e.append(b); } e.classList.add('on'); clearTimeout(sayT); sayT = setTimeout(hush, stay); }
/** On the desk it opens at the click, in the close look beside the plant and never over it. */
function question(text, options, spot) { return new Promise(ok => { const d = $('#ask'); d.children[0].textContent = text; const end = v => { d.hidden = true; d.removeEventListener('cancel', no); ok(v); if (!closer) hover(hand.x, hand.y); }, no = () => end(null); d.children[1].replaceChildren(...options.map(o => { const b = document.createElement('button'); b.textContent = o; b.onclick = () => end(o); return b; })); d.addEventListener('cancel', no); d.hidden = false; const w = d.offsetWidth, h = d.offsetHeight, x = closer ? $('#shelf').hidden ? innerWidth - w - 28 : 28 : (spot?.[0] ?? innerWidth / 2) - w / 2, y = closer ? (innerHeight - h) / 2 : (spot?.[1] ?? (innerHeight + h) / 2) - h;
  d.style.left = clamp(x, 6, innerWidth - w - 6) + 'px'; d.style.top = clamp(y, 6, innerHeight - h - 6) + 'px'; if (!closer) solidify(true); d.children[1].children[0].focus(); }); }
/** Somebody does something else instead of answering: that means no. */
const unask = () => { if (!$('#ask').hidden) $('#ask').dispatchEvent(new Event('cancel')); };
/** How strongly they dance to music, from off to wild. It works while it is being moved, so that the plants show what it does. */
function musicRow() {
  const L = G.music, near = v => L.reduce((a, b, i) => Math.abs(b[1] - v) < Math.abs(L[a][1] - v) ? i : a, 0), e = document.createElement('label'), r = document.createElement('input'); e.className = 'slide'; e.innerHTML = '<span>Dancing to music</span><output></output>';
  Object.assign(r, { type: 'range', min: 0, max: L.length - 1, step: 1, value: near(G.settings.hear ? G.settings.reaction : 0) }); const show = () => { e.children[1].textContent = L[r.value][0]; r.setAttribute('aria-valuetext', L[r.value][0]); };
  r.oninput = () => { show(); host.music(L[r.value][1]); }; show(); e.append(r); return e;
}
function openMenu(x, y, pot) {
  const m = $('#menu'), item = (t, f) => { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { m.hidden = true; f(); hover(hand.x, hand.y); }; return b; };
  const f = !G.one && flowerNear(x, y);
  m.replaceChildren(item('Look closer', () => openClose(pot)), item('Change its pot', () => { openClose(pot); shelf(true); }), ...(hand.carrying ? [item('Put the pollen down', putDown)] : f ? [item('Take pollen from this flower', () => pollen(f))] : []), ...(G.one ? [] : [item('Plant a new seed', () => plantSeed())]), document.createElement('hr'), musicRow(), document.createElement('hr'), G.one ? item('Hide it', () => host.hide()) : item('Put this one away', async () => { if (await question(`Put ${pot.p.name || 'this seedling'} away? You can bring it back from the flower by the clock.`, ['Put it away', 'Keep it'], [x, y]) === 'Put it away') await retire(pot); }), item(G.one ? 'Settings' : 'Garden settings', () => host.menu()));
  m.hidden = false; m.style.left = clamp(x, 6, innerWidth - m.offsetWidth - 6) + 'px'; m.style.top = clamp(y - m.offsetHeight, 6, innerHeight - m.offsetHeight - 6) + 'px'; solidify(true); hand.on = null; tag(null);
}
async function retire(pot, quiet) {
  let ok = false; try { ok = await save(pot, true); if (pot.leaving) return; pot.leaving = ok; ok = ok && await host.retire(pot.p.id); } catch (e) { console.error('put away: ' + e.message); ok = false; } if (!ok) { pot.leaving = false; return say('It could not be put away just now, so it is still here.'); }
  if (!quiet) say(`${pot.p.name || 'The seedling'} is put away. To bring it back, right-click the flower by the clock.`, 8000);
  G.pots.splice(G.pots.indexOf(pot), 1); stage.remove(pot.view); hand.on = null; if (!closer) solidify(false); tag(null);
}
/** Back from where plants are put away. The time it was away doesn't count. */
function bringBack(tries) {
  const p = tries.map(revive).find(Boolean); if (!p || G.pots.some(q => q.p.id === p.id)) return say('That plant could not be brought back.'); p.seen = Date.now(); p.lift = 0; if (G.pots.some(q => Math.abs(q.p.x - p.x) < 0.07)) p.x = freeSpot();
  const taken = holder(keyOf(p.pot)), pot = addPot(waken(p)); sounds.pot(); save(pot, true); busy(5); say(`${p.name || 'Your seedling'} is back${taken ? `, in the pot it came in. ${taken.p.name || 'A seedling'} has its old one` : ''}.`);
}

// ---------- the clock ----------
/** Live on by the time that really passed, taken from a clock that nobody can set. heard: what played, if that is known for all of it. */
function age(pot, heard = null) {
  const t = performance.now(), now = Date.now(); let ms = t - pot.t; if (G.slept) ms = Math.max(ms, Math.min(now - pot.wall, 60 * 86400000)); pot.t = t; pot.wall = now; if (!(ms > 0)) return;
  pot.p.pace = G.settings.pace || 1; const n = pot.p.log.length, gain = live(pot.p, ms, now, ms < 5000 ? heard : null, here); if (gain > 0) pot.aged = true;
  if (pot.p.log.length > n) pot.dirty = true;      // a finished day holds what was heard, which can't be worked out again
  if (grownTo(pot.p) > pot.to && !pot.growing) regrow(pot); if (gain) noticeSports(pot);
}
let lastLive = -1e9; const water = () => { for (const pot of G.pots) { const got = pot.view.takeWater(); if (got) { mist(pot.p, got); pot.dirty = true; } } };
function ageAll(heard) { for (const pot of G.pots) try { age(pot, heard); } catch (e) { console.error('age ' + pot.p.id + ': ' + e.message); } G.slept = false; }

let last = performance.now(), due = 0, raf = 0, nap = 0, frames = 0;
function renderList() {
  return G.pots.map(pot => {
    const d = deskPose(pot), isC = closer?.pot === pot, wasC = stage.leaving?.pot === pot, t = isC || wasC ? closeness : 0; let pose = d, yaw = 0, pitch = 0.1, hold = null;
    if (t > 0) { const c = isC ? closePose(pot) : stage.leaving.pose, e = t * t * (3 - 2 * t); if (isC) closer.pose = c; pose = { x: mix(d.x, c.x, e), y: mix(d.y, c.y, e), k: Math.exp(mix(Math.log(d.k), Math.log(c.k), e)) }; const s = isC ? closer : stage.leaving; yaw = s.yaw * e; pitch = mix(0.1, s.pitch, e); if (s.hold) hold = { ...s.hold, w: s.hold.w * e }; }
    return { view: pot.view, x: pose.x, y: pose.y, k: pose.k, yaw, pitch, near: t, day: isC && replay ? replay.day : pot.p.days, playing: isC && !!replay, moisture: pot.p.moisture, hidden: closeness > 0.98 && !isC, focus: isC ? closer.focus || closer.own && closer.hold?.p : null, hold };
  });
}
function frame(now) {
  if (graphics.paused) return;
  raf = 0; if (!G.awake) return;
  const active = now < busyUntil || hand.down || (closer ? closeness < 1 : closeness > 0) || replay?.playing, music = ears.presence > 0.05, wet = stage.air.n > 0 || now - (hand.wetAt ?? -1e9) < 40000;
  const wanted = filming ? 4 : active ? 120 : closer ? (G.away > 90 ? 10 : 60) : music || wet || stage.views.some(v => v.roam) ? 60 : G.away > 240 ? 4 : 12;      // what still swings after the music settles smoothly
  const fps = rate(now, wanted, closer || closeness);
  if (fps >= 30) raf = requestAnimationFrame(frame); else nap = setTimeout(() => { nap = 0; raf = requestAnimationFrame(frame); }, 1000 / fps - 3);      // really sleep between frames when nothing is going on
  if (now < due - 1 && fps >= 30) return; due = Math.max(now, due + 1000 / fps); if (due - now > 1000 / fps + 4) due = now + 1000 / fps;
  const dt = Math.min(0.1, (now - last) / 1000); last = now; frames++;
  ears.update(dt); if (hand.spray) { stage.spray(hand.x, hand.y, dt, closer ? [closer.pot.view] : G.pots.map(p => p.view)); pour(dt); if (sounds.on) ears.notMe(3); hand.wetAt = now; busy(1); }
  closeness = clamp(closeness + (closer ? dt / 0.75 : -dt / 0.55)); if (!closeness && stage.leaving) stage.leaving = null;
  if (!closer && !closeness && stage.draw.big && now - (G.leftAt || 0) > 30000) stage.draw.letGo();
  if (closer) { focusOn(now); zoomBy(dt); $('#close').classList.toggle('deep', closer.zoom > 1.45 && !closer.own); $('#close').classList.toggle('sprout', closer.zoom > 1.45 && closer.own); ring(); } else if (!$('#where').hidden) { hand.note = null; $('#where').hidden = true; }
  if (replay?.playing && closer) { replay.t += dt / 26; const v = clamp(replay.t); replay.day = closer.pot.p.days * v * v * (3 - 2 * v); $('#when').value = Math.sqrt(replay.day / Math.max(1e-6, closer.pot.p.days)) * 1000; if (v >= 1) { replay = null; $('#when').value = 1000; } busy(2); refreshClose(); }
  if (now - lastLive > (G.pots.some(p => p.p.days < 8) ? 250 : 2000)) { lastLive = now; const heard = ears.takeHeard(); water(); ageAll(music ? heard : null); }
  const s = G.sky && now - G.skyAt < 20000 ? G.sky : (G.skyAt = now, G.sky = sky(new Date(), here));
  let drops;
  try { drops = stage.render({ dt, time: now / 1000, sky: s, ears, reaction: G.settings.hear ? G.settings.reaction : 0, list: renderList(), closeness }); }
  catch (e) { return graphics.fail(e); }
  for (const d of drops || []) sounds.drop(d.size, d.pan);
  if (now - hand.at < 250 || hand.drag || hand.down || closer) tag(null); else tag(hand.on?.pot);
}
const run = () => { if (!raf && !nap && G.awake) { last = performance.now(); raf = requestAnimationFrame(frame); } };
// Awake when Windows says so and something of the garden can be seen. Behind a full window nothing is painted, and after a minute the sound is let go too.
const canHear = () => G.settings.hear && G.awake && open;
let deafT; function wake() { G.awake = G.up && !document.hidden; clearTimeout(deafT); if (G.awake) { if (canHear()) ears.open(); run(); } else { saveAll(); deafT = setTimeout(() => { ears.close(); sounds.rest(); }, G.up ? 60000 : 0); } }
document.addEventListener('visibilitychange', wake);
addEventListener('resize', () => { stage.resize(); busy(1); });

host.onAwake(v => { if (v && !G.up) G.slept = true; G.up = v; wake(); });
host.onAway(s => { G.away = s; if (canHear()) ears.setAway(s); if (s > 30) sounds.rest(); });
host.onCommand(c => { if (c === 'bring' || c?.copy) return transfer(c?.copy); if (c === 'seed') { plantSeed(); if (closer) say('A new seed is planted on your desktop.'); } else if (c === 'leave') leave(); else if (c?.back) bringBack(c.back); });
host.onSettings(s => { if (open) ageAll(); G.settings = { ...G.settings, ...s }; sounds.on = G.settings.sounds; if (canHear()) ears.open(); else ears.close(); busy(2); });

(async function begin() {
  const slow = setTimeout(() => { if (graphics.paused) return; host.ready(true); say(G.one ? 'Waking your plant up.' : 'Waking the garden up.', 1e6); }, 1800);
  const got = await host.load(); G.one = !!got.one; $('[data-tool=pollen]').hidden = G.one; G.settings = { ...G.settings, ...got.settings }; G.music = got.music; sounds.on = G.settings.sounds; const broken = [], alive = [];
  // the last good copy of a file is used when the newer one can't be read; the time it was closed is lived before it is grown
  for (const { f, tries } of got.plants) try { const p = tries.map(revive).find(Boolean); if (!p) throw new Error('no plant in it'); const now = Date.now(); p.pace = G.settings.pace || 1; live(p, missed(p, now), now, null, here); alive.push([f, waken(p)]); } catch (e) { broken.push(f); console.error(f + ': ' + e.message); }
  // each is shown at once as it looked last, and moves on to today when it has been grown again behind that
  const looks = await Promise.all(alive.map(([, p]) => stage.ask('look', { id: p.id, v: p.v, seed: p.seed, events: p.events, genome: p.genome }).catch(() => null)));
  alive.forEach(([f, p], i) => { try { const pot = addPot(p), look = looks[i]; if (look && look.day <= p.days) pot.view.take(look); } catch (e) { broken.push(f); console.error(f + ': ' + e.message); } });
  // what these plants are drawn with is prepared first; the rest follows when there is time
  const kinds = new Set(G.pots.map(({ p }) => p.dyed)), warm = stage.warm(kinds.size === 1 && !kinds.has(undefined) ? kinds.has(true) : 'both').catch(graphics.fail);
  if (got.fresh) await (G.one ? onePlant() : firstGarden());
  await Promise.all(G.pots.map(p => p.view.built ? 0 : p.growing));
  await warm; if (graphics.paused) return; await openingNight(); clearTimeout(slow); if (graphics.paused) return; hush(); stage.resize(); run(); host.ready();
  await new Promise(r => { requestAnimationFrame(() => requestAnimationFrame(r)); setTimeout(r, 700); });      // words find their place above the plants once these have been drawn
  if (broken.length) say(broken.length > 1 ? `${broken.length} plant files could not be read. They are still in the garden folder.` : `${G.one ? 'Your plant\'s file' : 'One plant file'} could not be read. It is still in the ${G.one ? 'plant' : 'garden'} folder.`, 15000);
  else if (!G.pots.length) say('The garden is empty. Right-click the flower by the clock to plant a seed or bring a plant back.', 15000);
  else if (got.brought) say('Your plant is here.', 6500);
  else if (got.fresh && !G.one) say('Your garden is planted. Hold the mouse on a plant to water it, right-click it for more.', 25000);
  open = true; if (canHear()) ears.open(); fillPacket(); const first = G.one && G.pots.find(({ p }) => !p.met && p.days < 5); if (first) { await closeReady; if (!closer && G.pots.includes(first)) hello(first); }
})().catch(e => { console.error(e.stack); say((G.one ? 'Your plant' : 'The garden') + ' could not open: ' + e.message); host.ready(); });

/** Build every plant, then draw the fullest one unseen, so the first look doesn't hang. The close look is made ready the same way once the plants are showing. */
async function openingNight() {
  const full = p => p.view.built?.n || 0, L = G.pots; for (const p of L) p.view.see(p.p.days);
  for (let i = 0; i < 400 && !L.every(p => p.view.built || !p.record); i++)      // a pot can be bare: a seed, or a plant cut to the soil
    await new Promise(r => setTimeout(r, 25));
  // one with markings and one without: they are drawn by different programs
  const by = L.slice().sort((a, b) => full(b) - full(a)).map(p => p.view), V = [by[0], by.find(v => v.built && isDyed(v.built) !== isDyed(by[0].built))].filter(Boolean), go = async close => { for (const v of V) if (!v.gone) await stage.rehearse(v, close).catch(e => console.error('rehearse: ' + e.message)); }; await go(0);
  closeReady = (async () => { await stage.draw.later; await new Promise(r => setTimeout(r, 200)); await go(1); busy(1); inTime(V); })();
}
/** What nobody needs yet, one after the other in quiet moments: the first leaf with markings, or the first without, and the wild part. */
async function inTime(V) { await stage.draw.idle; await calm(); if (V.length === 1) await stage.rehearseOther(V[0]).catch(e => console.error('rehearse: ' + e.message)); await stage.draw.rehearse(calm); }
/** A moment when a second of standing still would not be seen: no music, nothing in the hand, nobody close. It does not wait for ever, and not at all for what the music asks for right now. */
async function calm() { for (let i = 0; i < 2400; i++) { if (stage.draw.wanted && !stage.draw.rehearsed || !closer && !hand.down && !hand.on && !(ears.presence > .02) && performance.now() > busyUntil) return; await new Promise(r => setTimeout(r, 500)); } }
/** One plant already grown, so the shelf isn't empty, and two seeds that are new. */
async function firstGarden() {
  const now = Date.now(), old = (await fillPacket(), newPot({ seed: nextSeed(), x: 0.78, now: now - 336 * 3600000 }));
  for (let h = 0; h < 336; h += 12) { const t = old.planted + (h + 12) * 3600000; live(old, 12 * 3600000, t, null, here); if (old.moisture < 0.6) mist(old, 0.4); }
  old.origin = 'gift'; old.notes.push({ day: 0, at: old.planted, text: 'Already grown when the garden opened. The other two are yours from seed.' });
  await addPot(waken(old)).growing; for (const x of [0.62, 0.93]) { await fillPacket(); await addPot(newPot({ seed: nextSeed(), x })).growing; } saveAll();
}
/** The whole garden is one seed, drawn the first time it opens, so nobody else has it. */
async function onePlant() { await fillPacket(); await addPot(newPot({ seed: nextSeed(), x: 0.8 })).growing; saveAll(); }
