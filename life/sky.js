// Where the sun and moon are, and what season it is, worked out from the clock alone.
// No location is looked up. The time zone gives a rough longitude and which half of the world we are in.
const D = Math.PI / 180, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const SOUTH = /^(Australia|Antarctica|Pacific\/(Auckland|Fiji|Tongatapu|Noumea|Port_Moresby|Efate|Apia|Chatham)|Africa\/(Johannesburg|Harare|Maputo|Lusaka|Windhoek|Gaborone|Maseru|Mbabane|Luanda|Lubumbashi)|America\/(Sao_Paulo|Buenos_Aires|Argentina|Santiago|Montevideo|Asuncion|La_Paz|Lima|Bahia|Punta_Arenas)|Indian\/(Mauritius|Reunion|Antananarivo))/;
const NORTHERN_LAT = 42, SOUTHERN_LAT = -33.5;

export function place(tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '') {
  return { lat: SOUTH.test(tz) ? SOUTHERN_LAT : NORTHERN_LAT, tz };
}

/** Standard-time offset in hours (without daylight saving), used as longitude / 15. */
function standardOffset(date) {
  const y = date.getFullYear();
  return Math.min(-new Date(y, 0, 1).getTimezoneOffset(), -new Date(y, 6, 1).getTimezoneOffset()) / 60;
}

export function sky(date = new Date(), where = place()) {
  const jd = date.getTime() / 86400000 + 2440587.5, n = jd - 2451545;
  const g = (357.529 + 0.98560028 * n) * D, q = 280.459 + 0.98564736 * n;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D, e = 23.439 * D;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24, lon = standardOffset(date) * 15;
  const H = (gmst * 15 + lon) * D - ra, lat = where.lat * D;
  const alt = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H));
  // Moon: mean elongation from the sun with the largest correction terms. Good to about a degree.
  const Mm = (134.963 + 13.064993 * n) * D, Dm = (297.850 + 12.190749 * n) * D, F = (93.272 + 13.229350 * n) * D;
  const mlon = (218.316 + 13.176396 * n + 6.289 * Math.sin(Mm) + 1.274 * Math.sin(2 * Dm - Mm) + 0.658 * Math.sin(2 * Dm) - 0.186 * Math.sin(g)) * D;
  const mlat = 5.128 * Math.sin(F) * D;
  const elong = Math.acos(clamp(Math.cos(mlat) * Math.cos(mlon - L), -1, 1));
  const mra = Math.atan2(Math.sin(mlon) * Math.cos(e) - Math.tan(mlat) * Math.sin(e), Math.cos(mlon));
  const mdec = Math.asin(Math.sin(mlat) * Math.cos(e) + Math.cos(mlat) * Math.sin(e) * Math.sin(mlon));
  const mH = (gmst * 15 + lon) * D - mra;
  const malt = Math.asin(Math.sin(lat) * Math.sin(mdec) + Math.cos(lat) * Math.cos(mdec) * Math.cos(mH));
  // Day of the plant's own year: 0 midwinter, 0.25 spring, 0.5 midsummer, 0.75 autumn.
  let year = ((L / D % 360 + 360) % 360 + 90) % 360 / 360; if (where.lat < 0) year = (year + 0.5) % 1;
  const day = clamp((alt / D + 5) / 14), noon = clamp(Math.sin(Math.max(0, alt)));
  return {
    sun: alt / D, hour: ((((H / D / 15) + 12) % 24) + 24) % 24,       // solar time
    day,                                                             // 0 night .. 1 full daylight
    golden: clamp(1 - Math.abs(alt / D - 3) / 11) * (alt / D > -8),    // low warm light
    noon, moon: (1 - Math.cos(elong)) / 2, moonUp: clamp((malt / D + 2) / 12), waxing: Math.sin(mlon - L) > 0,
    year, season: ['winter', 'spring', 'summer', 'autumn'][Math.floor(((year + 0.125) % 1) * 4)],
    // light comes from the left in the morning and the right in the evening
    side: clamp(Math.sin(H), -1, 1),
  };
}
export function moonName(s) {
  const p = s.moon;
  return p > 0.985 ? 'full moon' : p < 0.015 ? 'new moon' : Math.abs(p - 0.5) < 0.06 ? (s.waxing ? 'first quarter' : 'last quarter') : (s.waxing ? 'waxing ' : 'waning ') + (p > 0.5 ? 'gibbous' : 'crescent');
}
