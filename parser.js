// Intérprete de órdenes en español. Todo ocurre en local, sin IA ni servicios externos.
// interpret(frase, ahora) devuelve una intención: read, create, delete, update, rename o error.

// Quita tildes y mayúsculas conservando la longitud, para poder recortar el texto original.
export function fold(s) {
  return s.split('').map(c => {
    const d = c.normalize('NFD')[0].toLowerCase();
    return d.length === 1 ? d : c;
  }).join('');
}

export const NUMS = {
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17,
  dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintiun: 21, veintiuna: 21, veintidos: 22,
  veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28,
  veintinueve: 29, treinta: 30, 'treinta y uno': 31, 'treinta y cinco': 35, cuarenta: 40,
  'cuarenta y cinco': 45, cincuenta: 50, noventa: 90, primero: 1,
};
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DAYS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const NW = Object.keys(NUMS).sort((a, b) => b.length - a.length).join('|');
export const N = `(?:\\d{1,3}(?!\\d)|(?:${NW})\\b)`;
const M = `(?:${MONTHS.join('|')}|setiembre)`;
const D = `(?:${DAYS.join('|')})`;
const E = '(?:(?:para |de |en |a )?(?:el |este |la )?|del |al )';
export const num = s => (/^\d+$/.test(s) ? Number(s) : NUMS[s]);
const month = s => (s === 'setiembre' ? 8 : MONTHS.indexOf(s));

export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const midnight = d => addDays(d, 0);
export const atMinutes = (d, m) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, m);

// Une los trozos que entrega el reconocimiento de voz. En Android cada trozo suele repetir
// todo lo anterior ("pon", "pon cena", "pon cena hoy"); en ese caso solo cuenta el más largo.
export function joinSpeech(parts) {
  let out = '';
  const key = s => fold(s).replace(/[.,;!?¡¿]/g, '').replace(/\s+/g, ' ').trim();
  for (const part of parts) {
    if (!key(part)) continue;
    out = key(part).startsWith(key(out)) ? part.trim() : `${out} ${part.trim()}`;
  }
  return out;
}

export class UserError extends Error {}

export class Text {
  constructor(s) { this.s = s.replace(/\s+/g, ' ').trim(); }
  get f() { return fold(this.s); }
  // Busca un patrón, lo elimina del texto y devuelve la coincidencia.
  take(re) {
    const m = re.exec(this.f);
    if (m) this.s = (this.s.slice(0, m.index) + ' ' + this.s.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
    return m;
  }
}

// ---------- Horas ----------
const clock = p =>
  `(?<${p}h>${N})(?:\\s?[:.h]\\s?(?<${p}m>\\d{2})(?!\\d)| y (?<${p}y>media|cuarto|${N})| menos (?<${p}n>cuarto|${N}))?` +
  `(?:\\s?h(?:oras)?\\b)?(?: en punto)?` +
  `(?: (?:de|por|en) la (?<${p}p>manana|tarde|noche|madrugada)\\b| del (?<${p}md>mediodia)\\b|\\s?(?<${p}a>[ap])\\.?\\s?m\\b\\.?)?(?!\\w)`;
const LAS = '(?:las |la (?=una\\b|1\\b))';

const RE_RANGE = new RegExp(`\\b(?:de|desde|entre) (?:${LAS}|(?!un[oa]?\\b))${clock('s')} (?:a|hasta|y) ${LAS}?${clock('e')}`);
const RE_UNTIL = new RegExp(`\\bhasta ${LAS}${clock('e')}`);
const RE_AT = new RegExp(`\\b(?:a|de|sobre|para|desde) ${LAS}${clock('s')}`);

const periodOf = (g, p) => g[p + 'p'] || g[p + 'md'] || g[p + 'a'];

function minutes(g, p, period) {
  let h = num(g[p + 'h']);
  let m = g[p + 'm'] ? Number(g[p + 'm']) : 0;
  const part = x => (x === 'media' ? 30 : x === 'cuarto' ? 15 : num(x));
  if (g[p + 'y']) m = part(g[p + 'y']);
  if (g[p + 'n']) m = -part(g[p + 'n']);
  if (h > 24 || Math.abs(m) > 59) throw new UserError('No he entendido bien la hora.');
  switch (period) {
    case 'a': h %= 12; break;
    case 'p': h = (h % 12) + 12; break;
    case 'tarde': if (h < 12) h += 12; break;
    case 'noche': if (h === 12) h = 24; else if (h >= 6 && h < 12) h += 12; break;
    case 'madrugada': if (h === 12) h = 0; break;
    case 'mediodia': if (h <= 4) h += 12; break;
    case 'manana': break;
    // Sin más datos, de 1 a 7 se entiende por la tarde ("07:00" se respeta).
    default: if (h >= 1 && h <= 7 && !/^0/.test(g[p + 'h'])) h += 12;
  }
  return h * 60 + m;
}

const DUR = `(?:(?<half>media hora)|(?<tq>tres cuartos de hora)|(?<hm>(?:una )?hora y media)|(?<dh>${N}) horas?(?: y (?<dx>media|cuarto|${N})(?: minutos)?)?|(?<dm>${N}) min(?:utos?)?)\\b`;
const RE_DUR = new RegExp(`\\b(?:(?:durante|que dure|con duracion de|de|por) )?${DUR}`);
const RE_IN = new RegExp(`\\b(?:dentro de|en) (?:${DUR}|(?<dd>${N}) (?<du>dias?|semanas?)\\b)`);

function duration(g) {
  if (g.half) return 30;
  if (g.tq) return 45;
  if (g.hm) return 90;
  if (g.dm) return num(g.dm);
  if (!g.dh) return null;
  return num(g.dh) * 60 + (g.dx ? (g.dx === 'media' ? 30 : g.dx === 'cuarto' ? 15 : num(g.dx)) : 0);
}

// ---------- Fechas ----------
function makeDate(day, mon, year, now, past) {
  const build = (y, m) => {
    const d = new Date(y, m, day);
    return d.getDate() === day ? d : null;
  };
  const today = midnight(now);
  let d = null;
  if (year != null) d = build(year < 100 ? 2000 + year : year, mon);
  else if (mon != null) {
    d = build(now.getFullYear(), mon);
    if (past ? d && d > today : !d || d < today) d = build(now.getFullYear() + (past ? -1 : 1), mon);
  } else {
    for (let i = 0; i < 4 && !d; i++) {
      const c = build(now.getFullYear(), now.getMonth() + (past ? -i : i));
      if (c && (past ? c <= today : c >= today)) d = c;
    }
  }
  if (!d) throw new UserError('Esa fecha no existe en el calendario.');
  return d;
}

function nextWeekday(name, now, allowToday) {
  const diff = (DAYS.indexOf(name) - now.getDay() + 7) % 7;
  return addDays(now, diff || (allowToday ? 0 : 7));
}

export const monday = d => addDays(d, -((d.getDay() + 6) % 7));

// Devuelve { from, to, vague } con "to" exclusivo, o null.
export function takeDate(t, now, past) {
  const one = d => ({ from: d, to: addDays(d, 1) });
  let m;
  m = t.take(new RegExp(`\\b(?:del|desde el) (?:dia )?(${N})(?: de (${M}))? (?:al|hasta el) (?:dia )?(${N})(?: de (${M}))?(?: del? (\\d{4}))?`));
  if (m) {
    const m2 = m[4] ? month(m[4]) : null;
    const m1 = m[2] ? month(m[2]) : m2;
    const y = m[5] ? Number(m[5]) : null;
    const from = makeDate(num(m[1]), m1, y, now, past);
    const end = num(m[3]);
    let to = m2 != null ? new Date(from.getFullYear(), m2, end) : new Date(from.getFullYear(), from.getMonth(), end);
    if (to < from) to = m2 != null ? new Date(from.getFullYear() + 1, m2, end) : new Date(from.getFullYear(), from.getMonth() + 1, end);
    if (to.getDate() !== end) throw new UserError('Esa fecha no existe en el calendario.');
    return { from, to: addDays(to, 1), multi: true };
  }
  m = t.take(new RegExp(`\\bdel? (${D}) al? (${D})\\b`));
  if (m) {
    const from = nextWeekday(m[1], now, true);
    return { from, to: addDays(nextWeekday(m[2], from, false), 1), multi: true };
  }
  m = t.take(/(?<!(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo) (?:de )?)\b(?:(?:de|en|para) )?(?:(esta semana)|la semana que viene|la proxima semana|la semana proxima)\b(?! (?:el|los) )/);
  if (m) {
    const from = m[1] ? midnight(now) : addDays(monday(now), 7);
    return { from, to: addDays(monday(from), 7), vague: true };
  }
  m = t.take(/\b(?:(?:de|en|para) )?(?:este |el |del )?(?:proximo )?fin de semana(?: que viene)?\b/);
  if (m) {
    const from = now.getDay() === 0 ? midnight(now) : nextWeekday('sabado', now, true);
    return { from, to: addDays(from, now.getDay() === 0 ? 1 : 2), vague: true };
  }
  m = t.take(/\b(?:(?:de|en|para) )?(?:(este mes)|el mes que viene|el proximo mes)\b/) || t.take(/\bdel mes que viene\b/);
  if (m) {
    const k = m[1] ? 0 : 1;
    return {
      from: k ? new Date(now.getFullYear(), now.getMonth() + 1, 1) : midnight(now),
      to: new Date(now.getFullYear(), now.getMonth() + k + 1, 1), vague: true,
    };
  }
  m = t.take(new RegExp(`\\b(?:(?:de|en|para) )?(?:los )?proximos (${N}) dias\\b`));
  if (m) return { from: midnight(now), to: addDays(now, num(m[1])), vague: true };

  m = t.take(new RegExp(`\\b${E}(proximo )?(${D})\\b(?: (de la semana que viene|de la proxima semana|que viene|proximo)\\b)?(?: (?:dia )?(${N})(?: de (${M})(?: del? (\\d{4}))?)?)?`));
  if (m) {
    if (m[4]) return one(makeDate(num(m[4]), m[5] ? month(m[5]) : null, m[6] ? Number(m[6]) : null, now, past));
    if (/semana/.test(m[3] || '')) return one(addDays(monday(now), 7 + ((DAYS.indexOf(m[2]) + 6) % 7)));
    if (past) {
      const back = (now.getDay() - DAYS.indexOf(m[2]) + 7) % 7;
      return one(addDays(now, -(back || 7)));
    }
    return one(nextWeekday(m[2], now, /\beste /.test(m[0])));
  }
  m = t.take(new RegExp(`\\b${E}(?:dia )?(${N}) de (${M})\\b(?: del? (?:ano )?(\\d{4}))?`));
  if (m) return one(makeDate(num(m[1]), month(m[2]), m[3] ? Number(m[3]) : null, now, past));
  m = t.take(new RegExp(`\\b${E}(?:dia )?(\\d{1,2})(?:/| del )(\\d{1,2})(?:/(\\d{4}|\\d{2}))?(?!\\d)`));
  if (m) {
    if (Number(m[2]) < 1 || Number(m[2]) > 12) throw new UserError('Esa fecha no existe en el calendario.');
    return one(makeDate(Number(m[1]), Number(m[2]) - 1, m[3] ? Number(m[3]) : null, now, past));
  }
  m = t.take(new RegExp(`\\b(?:(?:para |de |a )?el |del |al )(?:dia )?(${N})(?!\\w)`));
  if (m) return one(makeDate(num(m[1]), null, null, now, past));

  if (t.take(/\b(?:para |de |a )?pasado manana\b/)) return one(addDays(now, 2));
  if (t.take(/\b(?:para |de |a )?hoy\b/)) return one(midnight(now));
  if (t.take(/\b(?:de )?(?:anteayer|antes de ayer)\b/)) return one(addDays(now, -2));
  if (t.take(/\b(?:de )?ayer\b/)) return one(addDays(now, -1));
  if (t.take(/\b(?:para |de |a )?(?<!\bla )manana\b/)) return one(addDays(now, 1));
  m = t.take(new RegExp(`\\ben (${M})\\b(?: del? (\\d{4}))?`));
  if (m) {
    const from = m[2] ? new Date(Number(m[2]), month(m[1]), 1)
      : new Date(now.getFullYear() + (month(m[1]) < now.getMonth() ? 1 : 0), month(m[1]), 1);
    return { from, to: new Date(from.getFullYear(), from.getMonth() + 1, 1), vague: true };
  }
  return null;
}

// Extrae todo lo temporal de t; lo que queda en t es el título.
export function takeWhen(t, now, past = false) {
  const w = { date: null, start: null, end: null, dur: null, period: null, exact: false };
  let m = t.take(RE_IN);
  if (m) {
    const g = m.groups;
    if (g.dd) {
      const d = addDays(now, num(g.dd) * (/^sem/.test(g.du) ? 7 : 1));
      w.date = { from: d, to: addDays(d, 1) };
    } else {
      const d = new Date(now.getTime() + duration(g) * 60000);
      w.date = { from: midnight(d), to: addDays(d, 1) };
      w.start = d.getHours() * 60 + d.getMinutes();
      w.exact = true;
    }
  }
  const floating = () => {
    let p = t.take(/\besta (manana|tarde|noche)\b/);
    if (p) { w.date = w.date || { from: midnight(now), to: addDays(now, 1) }; return p[1]; }
    p = t.take(/\b(?:por|en|a) la (manana|tarde|noche)\b/);
    return p && p[1];
  };
  if (w.start == null) {
    const r = t.take(RE_RANGE);
    const u = !r && t.take(RE_UNTIL);
    const a = !r && t.take(RE_AT);
    w.period = floating();
    if (r) {
      const ep = periodOf(r.groups, 'e');
      const sp = periodOf(r.groups, 's');
      w.start = minutes(r.groups, 's', sp || ep || w.period);
      w.end = minutes(r.groups, 'e', ep || sp || w.period);
      if (!sp && ep && w.start >= w.end) w.start = minutes(r.groups, 's', 'manana');
      w.exact = !!(sp || ep || w.period);
    }
    if (a) {
      const p = periodOf(a.groups, 's') || w.period;
      w.start = minutes(a.groups, 's', p);
      w.exact = !!p;
    }
    if (u) w.end = minutes(u.groups, 'e', periodOf(u.groups, 'e') || w.period);
    if (w.start == null) {
      if (t.take(/\b(?:al|a) mediodia\b/)) { w.start = 720; w.exact = true; }
      else if (t.take(/\ba medianoche\b/)) { w.start = 1440; w.exact = true; }
    }
    if (w.start != null && w.end != null && w.end <= w.start) w.end += w.end + 720 > w.start ? 720 : 1440;
  }
  m = t.take(RE_DUR);
  if (m) w.dur = duration(m.groups);
  if (w.end != null && w.start != null) w.dur = w.end - w.start;
  const d = takeDate(t, now, past);
  if (d) w.date = d;
  return w;
}

const hasWhen = w => w.date || w.start != null;

// ---------- Colores ----------
// Los 11 colores de evento de Google. "alias" son los nombres que usa Google Calendar:
// solo se aceptan junto a la palabra "color" o en órdenes de cambiar el color.
export const COLORS = {
  11: { name: 'rojo', hex: '#d50000', words: ['rojo', 'roja'], alias: ['tomate'] },
  4: { name: 'rosa', hex: '#e67c73', words: ['rosa'], alias: ['flamenco'] },
  6: { name: 'naranja', hex: '#f4511e', words: ['naranja', 'anaranjado'], alias: ['mandarina'] },
  5: { name: 'amarillo', hex: '#f6bf26', words: ['amarillo', 'amarilla'], alias: ['platano'] },
  2: { name: 'verde claro', hex: '#33b679', words: ['verde claro', 'verde clarito'], alias: ['salvia'] },
  10: { name: 'verde', hex: '#0b8043', words: ['verde', 'verde oscuro'], alias: ['albahaca'] },
  7: { name: 'azul claro', hex: '#039be5', words: ['azul claro', 'azul clarito', 'azul cielo', 'celeste', 'turquesa'], alias: ['pavo real'] },
  9: { name: 'azul', hex: '#3f51b5', words: ['azul', 'azul oscuro', 'azul marino'], alias: ['arandano'] },
  1: { name: 'lila', hex: '#7986cb', words: ['lila', 'lavanda'], alias: [] },
  3: { name: 'morado', hex: '#8e24aa', words: ['morado', 'morada', 'violeta', 'purpura'], alias: ['uva'] },
  8: { name: 'gris', hex: '#616161', words: ['gris'], alias: ['grafito'] },
};
const COLOR_ID = { normal: null, 'por defecto': null, predeterminado: null, original: null };
const COMMON = [];
for (const [id, c] of Object.entries(COLORS)) {
  COMMON.push(...c.words);
  for (const w of [...c.words, ...c.alias]) COLOR_ID[w] = id;
}
const longest = list => [...list].sort((a, b) => b.length - a.length).join('|');
const ANY_COLOR = `(${longest(Object.keys(COLOR_ID))})\\b`;
const RE_COLOR = new RegExp(`\\b(?:(?:en|de|con|a|al|por) )?(?:el |un )?color (?:de |al? |por )?${ANY_COLOR}`);
const RE_IN_COLOR = new RegExp(`\\ben (${longest(COMMON)})\\b`);

// Devuelve el número de color, null para "color normal" o undefined si no se menciona ninguno.
function takeColor(t, extra = []) {
  let m = t.take(RE_COLOR) || t.take(RE_IN_COLOR);
  for (const re of extra) m = m || t.take(re);
  return m ? COLOR_ID[m[1]] : undefined;
}

// Reconoce las órdenes de cambiar el color de un evento que ya existe; si no lo es, devuelve null.
function recolor(phrase, now) {
  const t = new Text(phrase);
  const finish = color => {
    t.take(/^(?:al?|del?) /);
    const g = target(t.s, now);
    if (!g.words.length && !g.next && !hasWhen(g.when)) return err('Dime de qué evento cambio el color, por ejemplo "pon el dentista en rojo".');
    return { type: 'recolor', ...g, color };
  };
  if (t.take(/^(?:quita|borra|elimina)(?:r|le|rle)? (?:el )?color (?=(?:al?|del?) )/)) return finish(null);
  if (/\b(?:nombre|titulo)\b/.test(t.f)) return null;

  const atEnd = preps => new RegExp(`\\b(?:${preps}) ${ANY_COLOR}$`);
  // Al decir "cena a azul" las dos aes se juntan y se transcribe "cena azul": basta con que la frase
  // acabe en un color, salvo que sea parte del nombre ("la cita con Rosa").
  const bare = new RegExp(`(?<!\\b(?:con|de|y|para)) ${ANY_COLOR}$`);
  const atStart = new RegExp(`^(?:de |en |al? )?${ANY_COLOR} (?=(?:al?|del?|el|la|los|las) )`);
  let color;
  if (t.take(/^(?:pinta|colorea|marca|ponle|ponerle)(?:r|le|rle|me)?\b/)) color = takeColor(t, [atEnd('en|de|a|al'), atStart, bare]);
  else if (t.take(/^(?:cambia|modifica|pasa|cambies|modifiques)(?:r|le|rle|me)?\b/)) {
    const dropWord = () => t.take(new RegExp(`(?:\\b(?:el|de) |^)color (?=(?:al?|del?|el|la) (?!${ANY_COLOR}))`));
    dropWord();
    color = takeColor(t, [atEnd('en|a|al|por'), atStart, bare]);
    dropWord();
  } else if (t.take(/^(?:pon|poner|ponme|pongas)\b/)) {
    color = takeColor(t);
    // "pon una cena..." y "pon cena mañana a las 9 en rojo" crean; "pon la cena de mañana en rojo" cambia el color.
    const existing = new RegExp(`^(?:el|la) .+ (?:de (?:hoy|manana|pasado manana)|del (?:${D}|dia|${N}))`).test(t.f);
    if (/^una? /.test(t.f) || (/\ba (?:las|la una|la 1) ?/.test(t.f) && !existing)) return null;
    if (color === undefined) color = takeColor(t, [atEnd('a|al'), atStart, bare]);
  } else return null;
  if (color !== undefined) return finish(color);
  return /\bcolor\b/.test(fold(phrase))
    ? err('No he entendido el color. Puedo usar ' + Object.values(COLORS).map(c => c.name).join(', ') + ', o el color normal.') : null;
}

// ---------- Títulos y búsqueda ----------
function cleanTitle(s) {
  const t = new Text(s);
  t.take(/\b(?:en|a|de) (?:el |mi |la )?(?:google )?(?:calendario|calendar|agenda)\b/);
  t.take(/^(?:(?:un |una |el |la )?(?:nuevo |nueva )?evento(?: (?:llamado|titulado|que se llame|de|para|con el nombre(?: de)?))?\b ?)/);
  t.take(/^para (?=(?:el|la|los|las|un|una) )/);
  t.take(/^(?:un|una|unos|unas|el|la|los|las|que|de|para)\b(?! (?:un|una)$)/);
  for (let i = 0; i < 3; i++) t.take(/ (?:el|la|de|del|a|al|para|en|y|con|por)$/);
  return t.s ? t.s[0].toUpperCase() + t.s.slice(1) : '';
}

export const STOP = new Set(('a al algo algun alguna alguno agenda calendario con cual cuales cuando cuanto de del dia dime el en es esa ese esta ' +
  'este evento eventos citas reuniones planes plan compromisos compromiso hay la las lee leeme lo los me mi mis mostrar muestra muestrame ' +
  'ensename ensename para por que se ser sera si tengo tenia tuve hice tiene todo todos toda todas un una unos unas y yo hora consulta consultar ' +
  'ver mira libre ocupado ocupada estoy disponible como hacer cosas pendiente nada proximo proxima siguiente google cosa nombre titulo empieza cae tenemos teniamos era eran presenta quedado quedamos he hemos mucho mucha lio jaleo ocupacion toca fecha acaba termina').split(' '));
export const GENERIC = new Set(['cita', 'reunion', 'llamada']);
export const keywords = s => (fold(s).match(/[a-z0-9]+/g) || []).filter(w => !STOP.has(w));

export function filterEvents(events, words) {
  if (!words.length) return events;
  const has = (e, w) => (fold(e.title).match(/[a-z0-9]+/g) || []).some(x => x === w || (w.length > 3 && x.startsWith(w)));
  const strict = events.filter(e => words.every(w => has(e, w)));
  if (strict.length) return strict;
  const specific = words.filter(w => !GENERIC.has(w));
  return specific.length ? events.filter(e => specific.every(w => has(e, w))) : [];
}

function target(s, now) {
  const t = new Text(s);
  const when = takeWhen(t, now);
  const next = !!t.take(/\b(?:proxim[oa]|siguiente)\b/);
  return { next, words: keywords(t.s).filter(w => !next || !GENERIC.has(w)), label: cleanTitle(t.s), when };
}

// ---------- Intenciones ----------
const POLITE = /^(?:(?:oye|hola|por favor|porfa|quiero que|quiero|quisiera|necesito que|necesito|puedes|podrias|me|vale|venga)\s+)+/;
export const V_CREATE = /^(?:(?:crea|anade|pon|apunta|agenda|programa|agrega|anota|reserva|mete|recuerda)(?:r|me|rme)?|anadir(?:me)?|recordar(?:me)?|crees|anadas|pongas|poner|ponerme|apuntes|agendes|programes|agregues|anotes|reserves|metas|meter|recuerdes)\b/;
export const V_DELETE = /^(?:(?:borra|elimina|cancela|quita|anula|suprime)(?:r|me|rme)?|suprimir|borres|elimines|canceles|quites|anules)\b/;
export const V_UPDATE = /^(?:(?:mueve|cambia|pasa|aplaza|retrasa|adelanta|reprograma|modifica)(?:r|me|rme)?|mover|muevas|cambies|pases|aplaces|retrases|adelantes|reprogrames|modifiques)\b/;
export const V_READ = /^(?:que|cuando|cual|cuales|dime|lee|leer|leeme|muestra|muestrame|mostrar|ensename|hay|tengo|estoy|a que hora|como|consulta|consultar|mira|ver|mis?|proxim[oa]|siguiente|tuve|cuantos|cuantas)\b/;

const HELP = 'Prueba con: "qué tengo mañana", "añade dentista el viernes a las 5" o "mueve dentista al lunes a las 10".';
const err = message => ({ type: 'error', message });

export function interpret(phrase, now = new Date()) {
  try { return run(phrase, now); } catch (e) {
    if (e instanceof UserError) return err(e.message);
    throw e;
  }
}

// Quita signos y fórmulas de cortesía.
export function normalize(phrase) {
  // Al hacer pausas, el reconocimiento puede meter puntos en medio; se quitan salvo en "p. m.".
  const t = new Text(phrase.normalize('NFC').replace(/(?<!(?<!\p{L})[ap]|(?<!\p{L})[ap]\.? ?m)\.(?=\s|$)/giu, ' ').replace(/[¿?¡!,;"«»]/g, ' ').replace(/\.\s*$/, ''));
  t.take(/ por favor$/);
  t.take(POLITE);
  return t;
}

function run(phrase, now) {
  const t = normalize(phrase);
  if (!t.s) return err('No he oído nada. ' + HELP);

  const paint = recolor(t.s, now);
  if (paint) return paint;
  if (t.take(V_DELETE)) {
    const g = target(t.s, now);
    if (!g.words.length && !g.next && !hasWhen(g.when)) return err('Dime qué evento quieres borrar, por ejemplo "borra dentista del viernes".');
    return { type: 'delete', ...g };
  }
  if (V_UPDATE.test(t.f) || /^renombra/.test(t.f)) return update(t, now);
  const verb = t.take(V_CREATE);
  if (verb) {
    const probe = new Text(t.s);
    const w = takeWhen(probe, now);
    // "agenda de mañana" es una consulta, no una orden de crear.
    if (verb[0] === 'agenda' && !cleanTitle(probe.s) && w.date) return read(t, now);
    return create(t, now);
  }
  if (V_READ.test(t.f)) {
    if (/^tengo\b/.test(t.f)) {
      const probe = new Text(t.s.replace(/^\S+ ?/, ''));
      const w = takeWhen(probe, now);
      if (w.start != null && keywords(probe.s).length) return create(new Text(t.s.replace(/^\S+ (?:que )?/i, '')), now);
    }
    return read(t, now);
  }
  const probe = new Text(t.s);
  const w = takeWhen(probe, now);
  if (hasWhen(w)) return keywords(probe.s).length ? create(t, now) : read(t, now);
  return err('No he entendido la orden. ' + HELP);
}

function read(t, now) {
  const past = /\b(?:tuve|tenia|hice|hubo|pasado (?!manana))/.test(t.f);
  const free = /\b(?:libre|disponible|ocupad[oa])\b/.test(t.f);
  const next = /\b(?:proxim[oa]|siguiente) (?:cita|evento|reunion|compromiso|cosa)\b|\bque tengo (?:ahora|despues|luego)\b/.test(t.f);
  const w = takeWhen(t, now, past);
  const words = keywords(t.s).filter(x => !/^(?:ahora|despues|luego|cuantos|cuantas)$/.test(x));
  if (next) {
    return { type: 'read', from: w.date ? w.date.from : now, to: w.date ? w.date.to : addDays(now, 365), words: words.filter(x => !GENERIC.has(x)), limit: 1, next: true };
  }
  if (words.length && !w.date) return { type: 'read', from: now, to: addDays(now, 365), words, limit: 5 };
  const date = w.date || { from: midnight(now), to: addDays(now, 1) };
  let { from, to } = date;
  if (+to - +from < 26 * 3600e3) {
    const slots = { manana: [360, 840], tarde: [840, 1260], noche: [1200, 1440] };
    const slot = w.start != null ? [w.start, w.start + (w.dur || 60)] : w.period ? slots[w.period] : null;
    if (slot) { to = atMinutes(from, slot[1]); from = atMinutes(from, slot[0]); }
  }
  return { type: 'read', from, to, words, free };
}

function create(t, now) {
  if (/\b(?:todos los|todas las|cada) /.test(t.f)) return err('Todavía no sé crear eventos que se repiten. Puedo crear uno suelto si me dices un día.');
  const color = takeColor(t);
  const w = takeWhen(t, now);
  const title = cleanTitle(t.s);
  if (!hasWhen(w)) return err('Me falta el día o la hora. Por ejemplo: "añade dentista el viernes a las 5".');
  if (!title) return err('Me falta el nombre del evento. Por ejemplo: "añade dentista el viernes a las 5".');
  if (w.date && w.date.vague) return err('Dime un día concreto para crear el evento.');
  if (w.start == null) {
    if (w.dur || w.period || w.end != null) return err('Me falta la hora de inicio. Por ejemplo: "a las 5 de la tarde".');
    return { type: 'create', title, color, allDay: true, start: w.date.from, end: w.date.to };
  }
  if (w.date && w.date.multi) return err('No puedo combinar varios días con una hora. Dime un solo día, o no digas la hora.');
  let day = w.date ? w.date.from : midnight(now);
  if (!w.date && atMinutes(day, w.start) <= now) day = addDays(day, 1);
  return { type: 'create', title, color, allDay: false, start: atMinutes(day, w.start), end: atMinutes(day, w.start + (w.dur || 60)) };
}

function update(t, now) {
  const rn = /^(?:(?:cambia|modifica)(?:r|le|me)? (?:el )?(?:nombre|titulo) (?:a|al|del|de)|renombra(?:r)?) (.+?) (?:a|por|como) (.+)$/.exec(t.f);
  if (rn) {
    const endNew = t.s.length;
    const startNew = endNew - rn[2].length;
    const startOld = rn[0].indexOf(rn[1], rn[0].length - rn[2].length - rn[1].length - 6);
    const g = target(t.s.slice(startOld, startOld + rn[1].length), now);
    const title = t.s.slice(startNew);
    return { type: 'rename', ...g, title: title[0].toUpperCase() + title.slice(1) };
  }
  const verb = t.take(V_UPDATE);
  if (!verb) return err('Dime el nombre actual y el nuevo: "renombra dentista a revisión dental".');
  t.take(/^(?:la hora|el dia|la fecha) (?=del? )/);

  // El destino es el primer "a / al / para ..." cuyo resto se entiende entero como fecha u hora.
  for (const m of t.f.matchAll(/ (?=(?:a|al|para) )/g)) {
    const right = new Text(t.s.slice(m.index));
    const to = takeWhen(right, now);
    if (right.s || !hasWhen(to)) continue;
    if (to.date && (to.date.vague || to.date.multi)) return err('Dime un día concreto al que mover el evento.');
    const g = target(t.s.slice(0, m.index), now);
    if (!g.words.length && !g.next && !hasWhen(g.when)) break;
    if (to.period && to.start == null) return err('Dime también la hora a la que lo muevo.');
    return { type: 'update', ...g, to };
  }
  const v = verb[0];
  if (/^(?:retras|aplaz|adelant)/.test(v)) {
    const m = t.take(new RegExp(`(?: |^)${DUR}$`)) || t.take(new RegExp(`(?: |^)(?<days>${N}) (?<unit>dias?|semanas?)$`));
    if (m) {
      const min = m.groups.days ? num(m.groups.days) * (/^sem/.test(m.groups.unit) ? 7 : 1) * 1440 : duration(m.groups);
      const g = target(t.s, now);
      if (g.words.length || g.next || hasWhen(g.when)) return { type: 'update', ...g, shift: /^adelant/.test(v) ? -min : min };
    }
  }
  return err('Dime qué evento y a cuándo lo muevo. Por ejemplo: "mueve dentista al lunes a las 10".');
}

// ---------- Aplicación a eventos ----------
// Comprueba si un evento coincide con la hora mencionada ("la cita de las 5").
export function matchesTime(e, when) {
  if (when.start == null) return true;
  if (e.allDay) return false;
  const m = e.start.getHours() * 60 + e.start.getMinutes();
  return when.exact ? m === when.start % 1440 : m % 720 === when.start % 720;
}

// Calcula el nuevo inicio y fin de un evento.
export function reschedule(e, intent) {
  const days = Math.round((Date.UTC(e.end.getFullYear(), e.end.getMonth(), e.end.getDate()) -
    Date.UTC(e.start.getFullYear(), e.start.getMonth(), e.start.getDate())) / 864e5);
  if (intent.shift != null) {
    if (e.allDay) {
      if (intent.shift % 1440) return null;
      return { allDay: true, start: addDays(e.start, intent.shift / 1440), end: addDays(e.end, intent.shift / 1440) };
    }
    const mv = d => (intent.shift % 1440
      ? new Date(d.getTime() + intent.shift * 60000)
      : new Date(d.getFullYear(), d.getMonth(), d.getDate() + intent.shift / 1440, d.getHours(), d.getMinutes()));
    return { allDay: false, start: mv(e.start), end: mv(e.end) };
  }
  const { date, start, dur } = intent.to;
  const day = date ? date.from : midnight(e.start);
  if (start == null && e.allDay) return { allDay: true, start: day, end: addDays(day, days) };
  const from = start != null ? atMinutes(day, start) : atMinutes(day, e.start.getHours() * 60 + e.start.getMinutes());
  const length = dur ? dur * 60000 : e.allDay ? 3600e3 : e.end - e.start;
  return { allDay: false, start: from, end: new Date(from.getTime() + length) };
}
