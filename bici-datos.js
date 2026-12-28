// Lee el archivo Activities.csv de Garmin Connect (en español). Lo usan la página de bici y las preguntas a Oaky.
export const plain = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const day = (iso, o = { day: 'numeric', month: 'short', year: 'numeric' }) => new Intl.DateTimeFormat('es-ES', o).format(new Date(iso + 'T12:00'));
export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const WEEK = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const n0 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' });

// ---------- Archivo de Garmin ----------
function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
// Garmin escribe "1,055" y "84.63", "--" cuando no hay dato y "'-79" en los negativos.
const number = s => (s == null || !/\d/.test(s) ? null : Number(s.replace(/[,']/g, '')));
const minutes = s => (s == null || !/\d/.test(s) ? null : s.split(':').reduce((t, x) => t * 60 + Number(x), 0) / 60);
const band = (v, cuts, unit) => { if (v == null) return ''; const i = cuts.findIndex(c => v < c); return i === 0 ? `Menos de ${n0.format(cuts[0])} ${unit}` : i < 0 ? `Más de ${n0.format(cuts.at(-1))} ${unit}` : `${n0.format(cuts[i - 1])}–${n0.format(cuts[i])} ${unit}`; };
export function read(text) {
  const [head, ...rows] = parseCsv(String(text || '').replace(/^\ufeff/, ''));
  if (!head) return null;
  const col = name => head.findIndex(h => plain(h).trim() === plain(name)), at = {
    kind: 'Tipo de actividad', when: 'Fecha', title: 'Título', km: 'Distancia', kcal: 'Calorías', time: 'Tiempo', hr: 'Frecuencia cardiaca media', hrMax: 'FC máxima', speed: 'Velocidad media', top: 'Velocidad máxima',
    up: 'Ascenso total', down: 'Descenso total', tMin: 'Temperatura mínima', tMax: 'Temperatura máxima', breath: 'Ritmo respiratorio medio', moving: 'Tiempo en movimiento', total: 'Tiempo transcurrido', low: 'Altura mínima', high: 'Altura máxima',
  };
  for (const k in at) at[k] = col(at[k]);
  if ([at.kind, at.when, at.title, at.km, at.time].some(i => i < 0)) return null;
  const list = rows.filter(r => /^\d{4}-\d\d-\d\d/.test(r[at.when] || '') && /cicl|bici|bmx/i.test(r[at.kind])).map(r => {
    const g = k => r[at[k]], d = { date: g('when').slice(0, 10), clock: g('when').slice(11, 16), kind: g('kind') };
    for (const k of ['km', 'kcal', 'hr', 'hrMax', 'speed', 'top', 'up', 'down', 'tMin', 'tMax', 'breath', 'low', 'high']) d[k] = number(g(k));
    for (const k of ['time', 'moving', 'total']) d[k] = minutes(g(k));
    // "Málaga Ciclismo en ruta" es el nombre automático de Garmin: se deja solo el lugar.
    d.title = (g('title') || '').replace(/\s+/g, ' ').trim();
    const auto = d.title.endsWith(d.kind) ? d.title.slice(0, -d.kind.length).trim() : null;
    d.name = auto == null ? d.title || 'Sin nombre' : auto || 'Sin lugar';
    d.type = /gravel/i.test(d.kind) ? 'Gravel' : /monta/i.test(d.kind) ? 'Montaña' : /ruta/i.test(d.kind) ? 'Carretera' : /sala|interior|virtual/i.test(d.kind) ? 'Interior' : 'Otras';
    const w = new Date(d.date + 'T12:00'), h = Number(d.clock.slice(0, 2));
    d.year = d.date.slice(0, 4); d.month = MONTHS[w.getMonth()]; d.month = d.month[0].toUpperCase() + d.month.slice(1); d.week = WEEK[w.getDay()];
    d.part = h < 12 ? 'Mañana' : h < 16 ? 'Mediodía' : 'Tarde';
    d.kmBand = band(d.km, [25, 50, 75, 100], 'km'); d.upBand = band(d.up, [250, 500, 1000, 1500], 'm');
    d.steep = d.km >= 1 && d.up != null ? d.up / d.km : null;
    d.text = plain([d.title, d.type, d.date, day(d.date, { month: 'long' }), d.week].join(' '));
    return d;
  }).sort((a, b) => (b.date + b.clock).localeCompare(a.date + a.clock));
  list.forEach((d, i) => { d.n = list.length - i; });
  return list.length ? list : null;
}
