// Diario de wing: los días reales que cuenta el usuario, y cómo corrigen la previsión de cada sitio.
// Se guarda en este aparato (y en el Drive del usuario, si lo comparte). Nunca en la página publicada.
import { fold } from './parser.js';

const KEY = typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo') ? 'wing_demo' : 'wing_diario';   // la demostración no toca los días de verdad
const empty = () => ({ days: [], spots: [] });
export const validDiary = d => !!d && Array.isArray(d.days) && Array.isArray(d.spots) && d.days.every(x => x && x.id && x.at) && d.spots.every(x => x && x.name && x.at);
export function readDiary() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); return validDiary(d) ? d : empty(); } catch { return empty(); }
}
export const writeDiary = d => localStorage.setItem(KEY, JSON.stringify(d));

// Une los diarios de dos aparatos: de cada día o sitio vale lo último que se cambió, también si fue borrarlo.
export function mergeDiary(a, b) {
  const join = (x, y, id) => {
    const all = new Map();
    for (const e of [...x, ...y]) { const old = all.get(e[id]); if (!old || e.at > old.at) all.set(e[id], e); }
    return [...all.values()].sort((p, q) => (p[id] < q[id] ? -1 : 1));
  };
  return { days: join(a.days, b.days, 'id'), spots: join(a.spots, b.spots, 'name') };
}
export const days = (d = readDiary()) => d.days.filter(x => !x.gone).sort((a, b) => (b.date + String(b.from).padStart(2, '0')).localeCompare(a.date + String(a.from).padStart(2, '0')));
export const mySpots = (d = readDiary()) => d.spots.filter(x => !x.gone);

const stamp = () => new Date().toISOString();
// Un día del mismo sitio y a la misma hora sustituye al que ya había.
export const sameDay = (x, list = days()) => list.find(o => o.place === x.place && o.date === x.date && o.from < x.to && x.from < o.to);
export function saveDay(day, spot) {
  const d = readDiary(), old = sameDay(day, days(d));
  const entry = { ...day, id: old?.id || `${day.date}-${Math.random().toString(36).slice(2, 10)}`, at: stamp() };
  d.days = [...d.days.filter(x => x.id !== entry.id), entry];
  if (spot) d.spots = [...d.spots.filter(x => x.name !== spot.name), { ...spot, at: stamp() }];
  writeDiary(d);
  return entry;
}
export function saveSpot(spot) { const d = readDiary(); d.spots = [...d.spots.filter(x => x.name !== spot.name), { ...spot, at: stamp() }]; writeDiary(d); }
// Completa un día antiguo con datos que antes no se guardaban.
export function enrichDay(id, hours) { const d = readDiary(); d.days = d.days.map(x => (x.id === id && !x.gone ? { ...x, hours, at: stamp() } : x)); writeDiary(d); }
export function dropDay(id) { const d = readDiary(); d.days = d.days.map(x => (x.id === id ? { id, at: stamp(), gone: true } : x)); writeDiary(d); }
export function dropSpot(name) { const d = readDiary(); d.spots = d.spots.map(x => (x.name === name ? { name, at: stamp(), gone: true } : x)); writeDiary(d); }

// ---------- Tamaño y viento ----------
export const wingArea = (wind, weight) => 5 * (17.5 / wind) ** .8 * (weight / 75) ** .7;
export const windForWing = (wing, weight) => Math.min(40, Math.max(10, 17.5 * (5 * (weight / 75) ** .7 / wing) ** 1.25));

// Viento que hubo de verdad: el que se midió o el que corresponde al wing. h es la previsión de esa hora.
export function realWind(day, h) {
  if (day.result === 'poco') return Math.min(h.wind, day.knots || 8);
  if (day.result === 'mucho') return Math.max(h.wind, day.knots || 36);
  return day.knots || (day.wing ? windForWing(day.wing, day.weight || 75) : Math.max(h.wind, 16));
}

// ---------- Aprendizaje ----------
const turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
// Cuánto se parecen dos horas de previsión: 1 = iguales, 0 = nada.
export function alike(a, b) {
  let d = ((a.wind - b.wind) / 5) ** 2 + ((a.hour - b.hour) / 2.5) ** 2;
  // Casi sin viento la dirección no dice nada. Si se conoce el viento en el mar, manda ese: el del embalse apenas lo refleja.
  const sea = Number.isFinite(a.swind) && Number.isFinite(b.swind), [x, y] = sea ? ['swind', 'sdir'] : ['wind', 'dir'];
  d += (turn(a[y], b[y]) / 60) ** 2 * Math.min(1, Math.min(a[x], b[x]) / 5);
  if (sea) d += ((a.swind - b.swind) / 12) ** 2;
  if (Number.isFinite(a.rise) && Number.isFinite(b.rise)) d += ((a.rise - b.rise) / 5) ** 2;
  if (Number.isFinite(a.temp) && Number.isFinite(b.temp)) d += ((a.temp - b.temp) / 9) ** 2;
  if (Number.isFinite(a.cloud) && Number.isFinite(b.cloud)) d += ((a.cloud - b.cloud) / 50) ** 2;
  return Math.exp(-d);
}
// Corrige una hora de previsión con los días parecidos de ese sitio. Con menos de 3, avisa de que aún sabe poco.
export function teach(h, list) {
  let sum = 0, weight = 0, best = 0, near = 0;
  for (const day of list) {
    let s = 0, gap = 0;
    for (const x of day.hours || []) { const k = alike(h, x); if (k > s) { s = k; gap = realWind(day, x) - x.wind; } }
    sum += s * s * gap; weight += s * s; best = Math.max(best, s);
    if (s > .5) near++;
  }
  if (best < .3) return h;
  const shift = sum / weight * Math.min(1, best * 1.25);
  // Si resulta menos viento de lo previsto, las rachas previstas se conservan: es lo prudente.
  return { ...h, base: h.wind, wind: Math.max(0, h.wind + shift), gust: h.gust + Math.max(0, shift), taught: Math.max(1, near), guess: shift > 2 && near < 3 };
}

// ---------- Reglas de un sitio ----------
// Añade a cada hora el viento en el mar y cuánto se calienta el día (de la mínima de la mañana a la máxima del mediodía).
export function addRegion(hours, sea) {
  const at = new Map(sea.map(h => [h.time, h])), byDay = new Map();
  for (const h of hours) { if (!byDay.has(h.day)) byDay.set(h.day, []); byDay.get(h.day).push(h); }
  const facts = new Map([...byDay].map(([day, l]) => {
    const t = (a, b) => l.filter(h => h.hour >= a && h.hour <= b).map(h => h.temp).filter(Number.isFinite), low = t(0, 10), high = t(11, 17);
    const c = l.filter(h => h.hour >= 11 && h.hour <= 16).map(h => h.cloud).filter(Number.isFinite);
    return [day, { rise: low.length && high.length ? Math.max(...high) - Math.min(...low) : undefined, sky: c.length ? c.reduce((a, b) => a + b, 0) / c.length : undefined }];
  }));
  return hours.map(h => ({ ...h, swind: at.get(h.time)?.wind, sdir: at.get(h.time)?.dir, ...facts.get(h.day) }));
}
// rule: { from, to, rise, cloud, wind }. Funciona con poniente o levante, si el día se calienta y no hay nubes; con norte, no.
export function checkRule(h, rule) {
  if (![h.swind, h.sdir, h.rise, h.sky].every(Number.isFinite)) return null;
  const side = d => ['norte', 'levante', 'sur', 'poniente'][Math.round(d / 90) % 4];
  const north = (h.swind >= 5 && side(h.sdir) === 'norte') || (h.wind >= 6 && side(h.dir) === 'norte');
  const name = north ? 'norte' : h.swind < 5 ? 'poco viento en el mar' : side(h.sdir);
  const parts = [{ ok: name === 'poniente' || name === 'levante', text: name }, { ok: Math.round(h.rise) >= rule.rise, text: `el día sube ${Math.round(h.rise)}°` }, { ok: h.sky <= rule.cloud, text: h.sky <= rule.cloud ? 'pocas nubes' : 'nubes' }];
  return { north, parts, ok: parts.every(p => p.ok) };
}
// La regla vale mientras no haya bastantes días reales parecidos: con 3 mandan ellos.
export function applyRule(h, rule) {
  const base = h.base ?? h.wind, check = checkRule({ ...h, wind: base }, rule);
  if (!check) return h;
  const known = (h.taught || 0) >= 3, r = { ...h, check };
  if (check.north && !known) return { ...r, base, wind: base, taught: 0, guess: false, blocked: true };
  // Regla confirmada por el usuario: sale en verde. El desacuerdo entre modelos no cuenta, porque el viento no sale de ellos.
  if (check.ok && !known && h.hour >= rule.from && h.hour < rule.to) {
    if (h.wind >= rule.wind) return { ...r, guess: false, spread: 0 };
    return { ...r, base, wind: rule.wind, gust: h.gust + rule.wind - h.wind, taught: 0, guess: false, spread: 0, ruled: true };
  }
  return r;
}

// ---------- Sitios ----------
const GENERIC = /^(?:(?:el|la|los|las|de|del|embalse|pantano|lago|laguna|playa|puerto) )+/;
export function spotKeys(s) {
  const f = fold(s.name), base = f.replace(/ ?\(.*/, ''), inside = /\(([^)]+)\)/.exec(f)?.[1];
  return [...new Set([base, base.replace(GENERIC, ''), inside, inside?.replace(GENERIC, ''), base.startsWith('san miguel de ') ? base.slice(14) : ''].filter(k => k && k.length > 2))];
}
// El sitio que se nombra en una frase ya sin tildes, o null. Gana el nombre más largo.
export function findSpot(f, spots) {
  const inland = /\b(?:pantano|embalse|lago)\b/.test(f);
  let best = null;
  for (const s of spots) for (const k of spotKeys(s)) {
    if ((!inland || s.inland) && (' ' + f.replace(/[^a-z0-9]+/g, ' ') + ' ').includes(' ' + k.replace(/[^a-z0-9]+/g, ' ') + ' ') && (!best || k.length > best.k)) best = { s, k: k.length };
  }
  return best?.s || null;
}
// Busca un sitio nuevo en OpenStreetMap (Photon). Solo se envía el nombre.
export async function searchSpot(name) {
  const q = name.replace(/\bpantano\b/i, 'embalse');
  let j;
  try {
    const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=15&lat=36.7&lon=-4.4`, { signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw 0;
    j = await r.json();
  } catch { throw new Error('No he podido buscar ese sitio en el mapa. Prueba dentro de un momento.'); }
  const words = fold(q).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !/^(?:del|los|las|embalse|playa|lago|puerto)$/.test(w)), seen = new Set();
  return j.features.map(x => ({ p: x.properties, c: x.geometry.coordinates }))
    .filter(({ p }) => p.name && /^(?:natural|water|waterway|place|leisure|landuse|harbour|sport)$/.test(p.osm_key) && !/^(?:tree|peak|river|stream)$/.test(p.osm_value) && words.every(w => fold(p.name + ' ' + (p.city || '')).includes(w)))
    .map(({ p, c }) => ({ name: p.name, area: [p.city, p.county || p.state].filter(Boolean)[0] || p.country || '', lat: +c[1].toFixed(4), lon: +c[0].toFixed(4), inland: /reservoir|lake|water|lagoon/.test(p.osm_value) || /^(?:embalse|pantano|lago)\b/.test(fold(p.name)) }))
    .filter(s => { const k = s.name + s.area; return !seen.has(k) && seen.add(k); }).slice(0, 4);
}

// ---------- Lo aprendido, en palabras ----------
const mean = l => l.reduce((a, b) => a + b, 0) / l.length;
const FROM = ['del norte', 'del nordeste', 'de levante', 'del sureste', 'del sur', 'del suroeste', 'de poniente', 'del noroeste'];
const skyName = c => (c < 30 ? 'despejado' : c < 70 ? 'con nubes' : 'cubierto');
const most = l => { const n = new Map(); for (const x of l) n.set(x, (n.get(x) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]; };
const num = n => String(Math.round(n * 10) / 10).replace('.', ',');
export function describeDay(d) {
  const how = d.result === 'poco' ? 'sin viento suficiente' : d.result === 'mucho' ? 'demasiado viento' : d.wing ? `wing de ${num(d.wing)} m²` : 'se navegó';
  return `${d.from}–${d.to} h · ${how}${d.knots ? ` · ${num(d.knots)} nudos` : ''}`;
}
export function lessons(place, list) {
  const mine = list.filter(d => !place || d.place === place), good = mine.filter(d => d.result === 'bien');
  if (!mine.length) return place ? `De ${place} todavía no me has contado ningún día.` : 'Todavía no me has contado ningún día de wing. Di, por ejemplo: «hoy en Rules se ha navegado con 5,5 metros de 1 a 4».';
  const n = mine.length === 1 ? '1 día apuntado' : `${mine.length} días apuntados`;
  if (!place) {
    const by = new Map(); for (const d of mine) by.set(d.place, (by.get(d.place) || 0) + 1);
    return `Tienes ${n}: ${[...by].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([p, k]) => `${p}, ${k}`).join('; ')}.`;
  }
  let t = `En ${place} tienes ${n}`;
  if (mine.length > good.length) t += `, ${good.length} con viento para navegar`;
  t += '.';
  if (good.length) {
    const w = good.map(d => d.wing).filter(Boolean);
    if (w.length) t += Math.min(...w) === Math.max(...w) ? ` Con wing de ${num(w[0])}.` : ` Con wing de ${num(Math.min(...w))} a ${num(Math.max(...w))}.`;
    t += ` Horas buenas: de ${Math.round(mean(good.map(d => d.from)))} a ${Math.round(mean(good.map(d => d.to)))}.`;
    const gaps = good.filter(d => d.hours?.length).map(d => mean(d.hours.map(h => realWind(d, h) - h.wind)));
    if (gaps.length) { const g = Math.round(mean(gaps)); t += Math.abs(g) < 2 ? ' La previsión suele acertar.' : ` Esos días había unos ${Math.abs(g)} nudos ${g > 0 ? 'más' : 'menos'} de lo previsto.`; }
    const seen = good.filter(d => d.hours?.length), dirs = seen.map(d => most(d.hours.map(h => FROM[Math.round(h.dir / 45) % 8]))[0]), skies = seen.map(d => d.hours.map(h => h.cloud).filter(Number.isFinite)).filter(l => l.length).map(l => skyName(mean(l)));
    if (dirs.length) { const [d, n] = most(dirs), k = most(skies); t += ` Lo que más se repite en la previsión de esos días: viento ${d} (${n} de ${dirs.length})${k ? ` y cielo ${k[0]} (${k[1]} de ${skies.length})` : ''}.`; }
  }
  return t;
}
