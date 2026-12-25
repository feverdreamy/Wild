// A botanical name for each plant, made from what it is actually like, in the style of real Latin names.
// Fixed the first time the plant shows its character, and it can always be changed.
function rng(s) { return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const GENUS = {
  rosette: ['Echinella', 'Rosularia', 'Sempera', 'Lapidea', 'Coronilla', 'Aeonis'], spiral: ['Helicopsis', 'Volutaria', 'Cochlis', 'Spirella', 'Turbinia'], tree: ['Arborella', 'Silvestra', 'Dendriopsis', 'Nanodendron', 'Cratella'],
  spike: ['Spicaria', 'Thyrsella', 'Virgularia', 'Hastula'], frond: ['Pteridella', 'Filicopsis', 'Plumatella', 'Crosiera'], trail: ['Pendularia', 'Catenaria', 'Ampelis', 'Cascadia'], column: ['Columnaria', 'Cereopsis', 'Torulus', 'Pilaria'], fractal: ['Romanella', 'Fractaria', 'Turricula', 'Iterata'], herb: ['Florabella', 'Anemopsis', 'Primavera', 'Campanella', 'Viridaria'],
};
const COLOUR = { green: ['viridis', 'smaragdina', 'frondosa'], yellow: ['aurea', 'citrina', 'flavescens'], orange: ['aurantia', 'crocea', 'fulva'], red: ['rubra', 'coccinea', 'sanguinea'], pink: ['rosea', 'incarnata', 'carnea'], purple: ['purpurea', 'violacea', 'atropurpurea'], blue: ['caerulea', 'azurea', 'cyanea'], white: ['alba', 'nivea', 'candida', 'eburnea'], dark: ['nigra', 'nocturna', 'umbrosa'], grey: ['glauca', 'pruinosa', 'argentea', 'cinerea'] };
const TRAIT = { spots: ['maculata', 'guttata', 'punctata'], stripes: ['striata', 'zebrina', 'lineata'], edge: ['marginata', 'limbata', 'picta'], vein: ['venosa', 'reticulata'], sector: ['variegata', 'bicolor', 'versicolor'], ruffle: ['undulata', 'crispa'], hairs: ['tomentosa', 'velutina'], fat: ['crassa', 'turgida'], thin: ['tenuis', 'gracilis'], iridescence: ['iridescens', 'opalina'], twist: ['contorta', 'tortilis'], tiny: ['minutissima', 'pusilla'], big: ['grandis', 'magnifica'] };
/** traits: { habit, colour, strong: [trait names, strongest first] } */
export function nameFor(seed, { habit = 'herb', colour = 'green', strong = [] }) {
  const r = rng(seed ^ 0x5bd1e995), pick = a => a[Math.floor(r() * a.length)];
  const genus = pick(GENUS[habit] || GENUS.herb), s = strong.filter(k => TRAIT[k]);
  return `${genus} ${s.length && r() < 0.62 ? pick(TRAIT[s[0]]) : pick(COLOUR[colour] || COLOUR.green)}`;
}
