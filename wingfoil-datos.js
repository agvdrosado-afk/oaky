// Sesiones de wing foil: junta las ya guardadas (wingfoil\sesiones.json) con las que se van apuntando en Google Calendar.
// Si se cambia el nombre, el día o la hora del evento de una guardada, aquí también cambia. Si se borra, la guardada se queda.
const plain = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[ºª°]/g, ' ').replace(/\s+/g, ' ').trim();
const p = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;

export const validBook = b => !!b && Array.isArray(b.sesiones) && b.sesiones.length > 0 && b.sesiones.every(r => r.n && /^\d{4}-\d\d-\d\d$/.test(r.fecha) && r.spot && r.zona && r.minutos >= 0);
export const readBook = text => { try { const b = JSON.parse(text); return validBook(b) ? b : null; } catch { return null; } };

// Lo que se guarda del calendario en este aparato: solo los eventos que hablan de wing o de foil.
export const pick = e => !e.allDay && /\b(?:wing|foil|wingfoil)\b/.test(plain(e.title).replace(/(\d)(?=[a-z])/g, '$1 '));

const NOT = /\b(?:plazos?|tow|comprar?|vender|vendo|pagar|pago|factura|recoger|enviar|envio|pedido|reparar|taller|revision|reserva\w*|cancelad[oa]|anulad[oa]|sin ala|pump\w*)\b/;
const WINGFOIL = /\b(?:w[io]n[gd]? ?-?foil|wingfoil)\b/;   // también "wong foil" y "wind foil", que se han colado al escribir
const number = t => { const m = /^(\d{1,4})(?!\d)(?! ?(?:[.,:]\d|m\b))/.exec(t); return m ? Number(m[1]) : null; };
// next: número que tocaría. "46º foil Rules" vale si sigue la cuenta; "13 tow foil" o "12º foil Pepi" son de otra.
export function isSession(title, next = null) {
  const t = plain(title), n = number(t);
  if (NOT.test(t)) return false;
  return WINGFOIL.test(t) || (n != null && /\bwing\b/.test(t)) || (n != null && next != null && /\bfoil\b/.test(t) && Math.abs(n - next) <= 3);
}

const words = s => ' ' + plain(s).replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
const ARTICLE = /^(?:(?:el|la|los|las|embalse|pantano|playa|rio|de|del)(?: |$))+/;
function knownSpot(title, base) {
  const t = words(title);
  let best = null;
  for (const r of base) {
    const key = plain(r.spot.replace(/\(.*/, '')).replace(ARTICLE, '');
    if (key.length > 3 && t.includes(words(key)) && (!best || key.length > best.key.length)) best = { key, spot: r.spot, zona: r.zona };
  }
  return best;
}
const SIZE = /\b\d+(?:[.,'’] ?\d+)?\s*(?:m2|m²|metros|m|l|€)?(?![\wº])/gi;
function clean(title) {
  return title.replace(/^\s*\d+\s*[ºª°]?\s*/, '').replace(/w[io]n[gd]?\s*-?\s*foil|\b(?:wing|foil)\b/gi, ' ').replace(/^[\s.,:;-]+/, '').replace(/\s+/g, ' ').trim();
}
function hito(title) {
  const t = clean(title), m = /(?:\b1\s*[ºª]|\bprimer[oa]?s?\b)\s*[^.,;]*/i.exec(t);
  return m ? m[0].trim().replace(/^1\s*º\s*/, 'Primer ').replace(/^1\s*ª\s*/, 'Primera ').replace(/^./, c => c.toUpperCase()) : '';
}

const zone = s => (s.area === 'Málaga' ? 'Costa de Málaga' : s.area);
// events: [{ id, title, start, end }]. place(título) → { name, area } o null: otros sitios que Oaky conoce.
export function join(base, events, now = new Date(), place = () => null) {
  const mine = new Map(base.filter(r => r.id).map(r => [r.id, r])), seen = new Set(events.map(e => e.id).filter(Boolean)), fixed = new Map();
  const left = new Map(), last = base.reduce((a, r) => (r.fecha > a ? r.fecha : a), ''), extra = [];
  // Por el día solo se buscan las guardadas sin evento conocido o cuyo evento ya no está (borrado y vuelto a crear).
  for (const r of base) if (!r.id || !seen.has(r.id)) left.set(r.fecha, (left.get(r.fecha) || 0) + 1);
  const list = events.map(e => ({ ...e, start: new Date(e.start), end: new Date(e.end) })).filter(e => e.end > e.start && e.end <= now).sort((a, b) => a.start - b.start);
  for (const e of list) {
    const fecha = isoDay(e.start), saved = mine.get(e.id);
    if (saved) {
      const r = { ...saved, fecha, minutos: Math.round((e.end - e.start) / 60000) };
      if (e.title !== saved.titulo) {
        const spot = knownSpot(e.title, base), other = !spot && place(e.title);
        r.nota = e.title.trim(); r.hito = saved.hito || hito(e.title);
        if (spot) Object.assign(r, { spot: spot.spot, zona: spot.zona }); else if (other) Object.assign(r, { spot: other.name, zona: zone(other) });
      }
      fixed.set(saved, r);
      continue;
    }
    const next = left.get(fecha) ? base.find(r => r.fecha === fecha && !seen.has(r.id)).n : fecha > last ? base.length + extra.length + 1 : null;
    if (!isSession(e.title, next)) continue;
    if (left.get(fecha)) { left.set(fecha, left.get(fecha) - 1); continue; }   // ya estaba guardada
    const known = knownSpot(e.title, base), other = !known && place(e.title);
    const rest = clean(e.title).replace(/\(.*?\)/g, ' ').split(/[.;]\s|,/)[0].replace(SIZE, ' ').replace(/\s+/g, ' ').replace(/[\s.]+$/, '').trim();
    extra.push({
      fecha, at: +e.start, spot: known?.spot || other?.name || (rest ? rest[0].toUpperCase() + rest.slice(1) : 'Sin sitio'),
      zona: known?.zona || (other ? zone(other) : 'Otros sitios'),
      minutos: Math.round((e.end - e.start) / 60000), nota: e.title.trim(), hito: hito(e.title), nueva: true,
    });
  }
  return [...base.map(r => ({ ...(fixed.get(r) || r), at: 0 })), ...extra].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.at - b.at || a.n - b.n).map(({ at, ...r }, i) => ({ ...r, n: i + 1 }));
}

// Las etapas guardadas y, a partir de ahí, una por temporada con los mismos cortes.
export function stages(saved, rows) {
  const out = saved.map(([name, from, to]) => ({ name, from, to })), end = out.reduce((a, s) => (s.to > a ? s.to : a), '');
  for (const r of rows) {
    if (r.fecha <= end || out.some(s => r.fecha >= s.from && r.fecha <= s.to)) continue;
    const y = r.fecha.slice(0, 4), m = Number(r.fecha.slice(5, 7));
    out.push(m < 7 ? { name: `Primavera ${y}`, from: `${y}-01-01`, to: `${y}-06-30` } : m < 9 ? { name: `Verano ${y}`, from: `${y}-07-01`, to: `${y}-08-31` } : { name: `Otoño ${y}`, from: `${y}-09-01`, to: `${y}-12-31` });
  }
  const total = rows.reduce((t, r) => t + r.minutos, 0);
  return out.map(s => { const v = rows.filter(r => r.fecha >= s.from && r.fecha <= s.to), min = v.reduce((t, r) => t + r.minutos, 0); return { etapa: s.name, ses: v.length, min, media: v.length ? Math.round(min / v.length) : 0, pct: total ? min / total : 0 }; });
}
