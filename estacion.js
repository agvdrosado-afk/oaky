// Estación de Bayacas (Órgiva) frente a la previsión de Salobreña. Los datos los recoge GitHub cada media hora (recoger-bayacas.mjs).
const CSV = 'https://raw.githubusercontent.com/agvdrosado-afk/oaky/main/bayacas.csv';
export const STATION_DAYS = 30;
const num = v => (v === 'NA' || v === '' || v == null ? NaN : Number(v)), has = Number.isFinite;
const mean = l => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : NaN), turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const f1 = n => (has(n) ? String(Math.round(n * 10) / 10).replace('.', ',') : '—');
const COMPASS = ['norte', 'nordeste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'], side = d => COMPASS[Math.round(d / 45) % 8];

export function parseStation(text) {
  const [head, ...lines] = text.trim().split(/\r?\n/), names = head.split(',');
  if (names[0] !== 'timestamp_cet') return [];
  return lines.map(l => { const v = Object.fromEntries(l.split(',').map((x, i) => [names[i], x])); return { at: v.timestamp_cet, f: num(v.forecast_wind_kmh), fg: num(v.forecast_gust_kmh), fd: num(v.forecast_dir), seen: v.actual_timestamp === 'NA' ? null : v.actual_timestamp, a: num(v.actual_wind_kmh), ad: num(v.actual_dir), day: num(v.actual_gust_day_max_kmh) }; });
}
let cache = null;
export async function loadStation() {
  if (cache && Date.now() - cache.at < 5 * 60000) return cache.rows;
  const r = await fetch(CSV, { signal: AbortSignal.timeout(10000) });
  if (r.status === 404) return [];
  if (!r.ok) throw new Error('No he podido leer los datos de Bayacas. Prueba dentro de un rato.');
  cache = { at: Date.now(), rows: parseStation(await r.text()) };
  return cache.rows;
}
// La última medida, si es de hace menos de dos horas.
export function latest(rows, now = Date.now()) {
  const r = rows.filter(x => has(x.a)).at(-1);
  return r && now - Date.parse(r.seen) < 2 * 3600000 ? r : null;
}
export const latestText = r => `${Math.round(r.a / 1.852)} nudos (${f1(r.a)} km/h)${has(r.ad) && r.a > 0 ? ` del ${side(r.ad)}` : ''}, a las ${r.seen.slice(11, 16)}`;

export function stats(rows) {
  const both = rows.filter(r => has(r.a) && has(r.f)), d = both.map(r => r.a - r.f);
  // Con el viento casi parado la dirección no significa nada.
  const turns = both.filter(r => r.a >= 5 && r.f >= 5 && has(r.ad) && has(r.fd)).map(r => turn(r.ad, r.fd));
  // Rachas: la estación solo da la máxima del día, así que se comparan máximas diarias de los días casi completos.
  const byDay = new Map();
  for (const r of rows) { const k = r.at.slice(0, 10); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(r); }
  const gusts = [...byDay].map(([k, l]) => { const own = l.filter(r => has(r.day) && r.seen?.slice(0, 10) === k); return own.length >= 40 && l.filter(r => has(r.fg)).length >= 40 ? Math.max(...own.map(r => r.day)) - Math.max(...l.map(r => r.fg).filter(has)) : NaN; }).filter(has);
  const profile = Array.from({ length: 48 }, (_, i) => { const t = `${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}`, l = both.filter(r => r.at.slice(11, 16) === t); return { t, n: l.length, f: mean(l.map(r => r.f)), a: mean(l.map(r => r.a)) }; });
  return { slots: rows.length, both: both.length, missing: rows.filter(r => !has(r.a)).length, days: rows.length ? (Date.parse(rows.at(-1).at) - Date.parse(rows[0].at)) / 864e5 : 0, mae: mean(d.map(Math.abs)), rmse: Math.sqrt(mean(d.map(x => x * x))), bias: mean(d), dir: mean(turns), dirN: turns.length, gust: mean(gusts), gustMae: mean(gusts.map(Math.abs)), gustN: gusts.length, delay: mean(both.filter(r => r.seen).map(r => (Date.parse(r.at) - Date.parse(r.seen)) / 60000)), profile };
}
export function reportText(s) {
  if (!s.slots) return 'Todavía no hay datos. La recogida empieza cuando se active en GitHub.';
  if (!s.both) return 'La recogida ha empezado, pero aún no hay ninguna medida que se pueda comparar.';
  const done = s.days >= STATION_DAYS - .1, p = s.profile.filter(x => x.n), top = k => p.reduce((a, b) => (b[k] > a[k] ? b : a));
  let t = done ? 'Informe final de 30 días. ' : `Día ${Math.floor(s.days) + 1} de ${STATION_DAYS}. ${s.days < 7 ? 'Aún son pocos datos para sacar conclusiones. ' : ''}`;
  t += Math.abs(s.bias) < 1 ? 'De media, en Bayacas sopla casi lo mismo que lo previsto en Salobreña' : `De media, en Bayacas sopla ${f1(Math.abs(s.bias))} km/h ${s.bias > 0 ? 'más' : 'menos'} de lo previsto en Salobreña`;
  t += `, y la diferencia habitual es de ${f1(s.mae)} km/h.`;
  const noon = p.filter(x => x.t >= '12:00' && x.t <= '17:00'), n = noon.reduce((a, x) => a + x.n, 0), gap = noon.reduce((a, x) => a + (x.a - x.f) * x.n, 0) / n;
  if (s.days >= 1 && n) t += Math.abs(gap) < 1 ? ' En las horas de wing, de 12 a 17, casi no hay diferencia.' : ` En las horas de wing, de 12 a 17, sopla ${f1(Math.abs(gap))} km/h ${gap > 0 ? 'más' : 'menos'} de lo previsto.`;
  if (s.days >= 1) t += ` En Bayacas el viento es más fuerte hacia las ${top('a').t}; en la previsión de Salobreña, hacia las ${top('f').t}.`;
  return t;
}

// ---------- Pantalla ----------
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const svg = (tag, at) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in at) e.setAttribute(k, at[k]); return e; };
function table(head, rows) {
  const t = el('table'), h = el('tr');
  h.append(...head.map(x => el('th', '', x)));
  t.append(h, ...rows.map(r => { const tr = el('tr'); tr.append(...r.map(x => el('td', '', x))); return tr; }));
  return t;
}
function chart(profile) {
  const W = 560, H = 210, L = 34, B = 24, T = 10, R = 8, top = Math.max(10, Math.ceil(Math.max(...profile.flatMap(p => [p.f, p.a]).filter(has)) / 5) * 5);
  const x = i => L + i * (W - L - R) / 47, y = v => H - B - v * (H - B - T) / top, box = el('div', 'plot');
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Viento medio a cada hora del día: previsión de Salobreña y medida de Bayacas. Los mismos datos están en la tabla.' });
  for (let v = 0; v <= top; v += top > 30 ? 10 : 5) { const l = svg('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }); l.textContent = v; g.append(svg('line', { class: 'grid', x1: L, x2: W - R, y1: y(v), y2: y(v) }), l); }
  for (let i = 0; i < 48; i += 8) { const l = svg('text', { x: x(i), y: H - 6, 'text-anchor': 'middle' }); l.textContent = profile[i].t; g.append(l); }
  for (const k of ['f', 'a']) {
    let d = '', pen = false;
    profile.forEach((p, i) => { if (!has(p[k])) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[k]).toFixed(1)}`; pen = true; if (!has(profile[i - 1]?.[k]) && !has(profile[i + 1]?.[k])) g.append(svg('circle', { class: k, cx: x(i), cy: y(p[k]), r: 4 })); });
    g.append(svg('path', { class: k, d }));
  }
  const cross = svg('line', { class: 'cross', y1: T, y2: H - B, visibility: 'hidden' }), tip = el('p', 'tip', 'Pasa el dedo o el ratón por el gráfico para ver cada hora.');
  g.append(cross);
  g.onpointermove = g.onpointerdown = ev => {
    const r = g.getBoundingClientRect(), i = Math.max(0, Math.min(47, Math.round(((ev.clientX - r.left) * W / r.width - L) / ((W - L - R) / 47)))), p = profile[i];
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    tip.textContent = p.n ? `${p.t} · Bayacas ${f1(p.a)} · previsión ${f1(p.f)} km/h (${p.n} ${p.n === 1 ? 'día' : 'días'})` : `${p.t} · sin datos`;
  };
  const key = el('div', 'key');
  key.append(el('span', 'a', 'Bayacas (Rules), medido'), el('span', 'f', 'Salobreña, previsto'));
  box.append(el('strong', '', 'Viento medio según la hora (km/h)'), key, g, tip);
  return box;
}
export function drawStation(box, rows) {
  const s = stats(rows), now = latest(rows), out = [];
  if (now) out.push(el('p', 'nowWind', `Ahora en Bayacas (Rules): ${latestText(now)}.`));
  out.push(el('p', '', reportText(s)));
  if (s.both) {
    out.push(table(['Medida', 'Resultado'], [
      ['Error medio (MAE)', `${f1(s.mae)} km/h`], ['Error cuadrático (RMSE)', `${f1(s.rmse)} km/h`], ['Diferencia media (medido − previsto)', `${s.bias > 0 ? '+' : ''}${f1(s.bias)} km/h`],
      ['Desvío de la dirección', s.dirN ? `${Math.round(s.dir)}° (${s.dirN} tramos con viento)` : 'Sin datos suficientes'],
      ['Racha máxima del día (medida − prevista)', s.gustN ? `${s.gust > 0 ? '+' : ''}${f1(s.gust)} km/h (${s.gustN} ${s.gustN === 1 ? 'día' : 'días'})` : 'Falta un día completo'],
      ['Tramos comparados', `${s.both} de ${s.slots}`], ['Tramos sin medida (NA)', String(s.missing)], ['Retraso medio de la estación', `${Math.round(s.delay)} min`],
    ]), chart(s.profile));
    const more = el('details');
    more.append(el('summary', '', 'Ver la tabla por horas'), table(['Hora', 'Bayacas (Rules)', 'Previsión', 'Días'], s.profile.filter(p => p.n).map(p => [p.t, f1(p.a), f1(p.f), String(p.n)])));
    out.push(more);
  }
  if (s.slots) { const p = el('p', 'note'), a = el('a', '', 'Descargar todos los datos (CSV)'); a.href = CSV; a.target = '_blank'; a.rel = 'noopener'; p.append(a); out.push(p); }
  out.push(el('p', 'note', 'Es una estación de medida, no un sitio para navegar: sirve de referencia para Rules. Está a 680 m, en la montaña, y Salobreña en la costa: la diferencia mezcla el error de la previsión con lo distintos que son los dos sitios. Todavía no cambia la predicción de Rules. Previsión: ICON-EU, por horas; a las medias, interpolada.'));
  const src = el('p', 'note', 'Medidas: '), link = el('a', '', 'Meteoclimatic, estación Órgiva - Bayacas'); link.href = 'https://www.meteoclimatic.net/perfil/ESAND1800000018410A'; link.target = '_blank'; link.rel = 'noopener';
  src.append(link, ' (CC BY-NC-ND 3.0).');
  out.push(src);
  box.replaceChildren(...out);
}
