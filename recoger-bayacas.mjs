// Lo ejecuta GitHub cada media hora durante 30 días: apunta en bayacas.csv la previsión de Salobreña y la medida real de Bayacas.
// Medida: canal RSS de Meteoclimatic (CC BY-NC-ND). Previsión: ICON-EU por Open-Meteo. Windy no se usa: su API gratuita da datos de prueba.
// Nunca se inventan medidas: lo que falta queda como NA.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DAYS = 30, HALF = 30 * 60000;
export const COLUMNS = ['timestamp_cet', 'forecast_wind_kmh', 'forecast_gust_kmh', 'forecast_dir', 'forecast_model', 'actual_timestamp', 'actual_wind_kmh', 'actual_gust_kmh', 'actual_dir', 'diff_wind_kmh', 'diff_gust_kmh', 'actual_gust_day_max_kmh'];
const FEED = 'https://www.meteoclimatic.net/feed/rss/ESAND1800000018410A';
const FORECAST = 'https://api.open-meteo.com/v1/forecast?latitude=36.7355&longitude=-3.5937&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m&models=icon_eu&timezone=GMT&past_days=2&forecast_days=2&cell_selection=nearest';

const NA = 'NA', isNum = v => v !== NA && v !== '' && Number.isFinite(Number(v)), r1 = n => (Number.isFinite(n) ? String(Math.round(n * 10) / 10) : NA);
// Hora de Madrid con su desfase: 2026-12-29T20:30+01:00
export function madrid(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms).map(x => [x.type, x.value]));
  const local = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute), off = Math.round((local - Math.floor(ms / 60000) * 60000) / 3600000);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}+0${off}:00`;
}
export const parse = text => text.trim().split(/\r?\n/).slice(1).filter(Boolean).map(l => { const v = l.split(','); return Object.fromEntries(COLUMNS.map((c, i) => [c, v[i] ?? NA])); });
export const format = rows => COLUMNS.join(',') + '\n' + rows.map(r => COLUMNS.map(c => r[c]).join(',')).join('\n') + '\n';

// [[<CODIGO;(temp…);(humedad…);(presión…);(viento;máx. del día;dirección);(lluvia);nombre>]]
export function readFeed(xml) {
  const t = /Actualizado: (\d\d)-(\d\d)-(\d{4}) (\d\d):(\d\d) UTC/.exec(xml), d = /<ESAND1800000018410A;\([^)]*\);\([^)]*\);\([^)]*\);\(([^;)]*);([^;)]*);([^;)]*)\)/.exec(xml);
  if (!t || !d) return null;
  const n = s => (/^-?\d+(?:,\d+)?$/.test(s.trim()) ? Number(s.replace(',', '.')) : NaN), wind = n(d[1]), max = n(d[2]), dir = n(d[3]);
  const ok = (v, top) => (v >= 0 && v <= top ? v : NaN);   // -99 y similares: sensor sin datos
  return { at: Date.UTC(t[3], t[2] - 1, t[1], t[4], t[5]), wind: ok(wind, 250), max: ok(max, 300), dir: ok(dir, 360) };
}
// Previsión para un instante: la hora exacta o, a las medias, interpolada entre las dos horas.
export function forecastAt(h, ms) {
  const i = h.time.findIndex(t => Date.parse(t + ':00Z') === Math.floor(ms / 3600000) * 3600000), half = ms % 3600000 !== 0;
  const mix = (l, j) => (i < 0 || l[i] == null || (half && l[j] == null) ? NaN : half ? (l[i] + l[j]) / 2 : l[i]), w = h.wind_speed_10m, d = h.wind_direction_10m;
  const wind = mix(w, i + 1);
  if (!Number.isFinite(wind)) return null;
  let dir = d[i];
  if (half && d[i + 1] != null) { const k = Math.PI / 180; dir = (Math.atan2(Math.sin(d[i] * k) + Math.sin(d[i + 1] * k), Math.cos(d[i] * k) + Math.cos(d[i + 1] * k)) / k + 360) % 360; }
  return { forecast_wind_kmh: r1(wind), forecast_gust_kmh: r1(mix(h.wind_gusts_10m, i + 1)), forecast_dir: Number.isFinite(dir) ? String(Math.round(dir)) : NA, forecast_model: half ? 'ICON-EU (Open-Meteo) interpolado entre horas' : 'ICON-EU (Open-Meteo)' };
}
const blank = ms => ({ ...Object.fromEntries(COLUMNS.map(c => [c, NA])), timestamp_cet: madrid(ms) });
const slotOf = r => Date.parse(r.timestamp_cet);

// Añade el tramo actual (y como NA los que se hayan saltado). feed y hourly pueden ser null si no respondieron.
export function update(rows, now, feed, hourly) {
  const slot = Math.floor(now / HALF) * HALF, first = rows.length ? slotOf(rows[0]) : slot;
  if (slot >= first + DAYS * 864e5) return rows;
  rows = rows.map(r => ({ ...r }));
  for (let ms = rows.length ? slotOf(rows.at(-1)) + HALF : slot; ms <= slot; ms += HALF) rows.push(blank(ms));
  const row = rows.at(-1), before = rows.slice(0, -1).filter(r => r.actual_timestamp !== NA).at(-1);
  if (feed && row.actual_wind_kmh === NA) {
    row.actual_timestamp = madrid(feed.at);
    const fresh = now - feed.at < 90 * 60000 && (!before || Date.parse(before.actual_timestamp) < feed.at);
    if (fresh && Number.isFinite(feed.wind)) {
      row.actual_wind_kmh = r1(feed.wind);
      row.actual_dir = feed.wind > 0 && Number.isFinite(feed.dir) ? String(Math.round(feed.dir)) : NA;
      row.actual_gust_day_max_kmh = r1(feed.max);
      // La estación publica la racha máxima del día. Solo si acaba de subir se sabe que esa racha es de este tramo.
      const last = rows.slice(0, -1).filter(r => isNum(r.actual_gust_day_max_kmh)).at(-1);
      if (last && last.actual_timestamp.slice(0, 10) === row.actual_timestamp.slice(0, 10) && slot - slotOf(last) <= HALF && feed.max > Number(last.actual_gust_day_max_kmh)) row.actual_gust_kmh = r1(feed.max);
    }
  }
  for (const r of rows.slice(-90)) {
    if (hourly && r.forecast_wind_kmh === NA) Object.assign(r, forecastAt(hourly, slotOf(r)) || {});
    if (isNum(r.actual_wind_kmh) && isNum(r.forecast_wind_kmh)) r.diff_wind_kmh = r1(r.actual_wind_kmh - r.forecast_wind_kmh);
    if (isNum(r.actual_gust_kmh) && isNum(r.forecast_gust_kmh)) r.diff_gust_kmh = r1(r.actual_gust_kmh - r.forecast_gust_kmh);
  }
  return rows;
}

async function get(url, read) {
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw Error(r.status); return await read(r); } catch (e) { console.log(`intento ${i + 1}: ${new URL(url).hostname}: ${e.message}`); if (i < 2) await new Promise(ok => setTimeout(ok, 5000)); }
  }
  return null;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2] || 'bayacas.csv', rows = existsSync(file) ? parse(readFileSync(file, 'utf8')) : [];
  const [feed, hourly] = await Promise.all([get(FEED, async r => readFeed(new TextDecoder('iso-8859-15').decode(await r.arrayBuffer()))), get(FORECAST, async r => (await r.json()).hourly)]);
  const next = update(rows, Date.now(), feed, hourly);
  writeFileSync(file, format(next));
  console.log(next.length, 'tramos.', JSON.stringify(next.at(-1)));
}
