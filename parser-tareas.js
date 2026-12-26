// Intérprete de las órdenes de tareas. Devuelve null si la frase no trata de las tareas.
import { Text, UserError, NUMS, V_CREATE, V_DELETE, V_READ, fold, keywords, normalize, takeDate, takeWhen } from './parser.js';

const LIST = '(?:(?:mis?|las?|los|una|google|lista|de) )*(?:tareas?|tasks?|taskes)(?: de google)?';
const ORDINALS = { primera: 1, primero: 1, segunda: 2, segundo: 2, tercera: 3, tercero: 3, cuarta: 4, cuarto: 4, quinta: 5, quinto: 5, sexta: 6, sexto: 6, septima: 7, septimo: 7, octava: 8, octavo: 8, novena: 9, noveno: 9, decima: 10, decimo: 10 };
const LAST = /^ultim[oa]$/;
const ONLY = 'Con las tareas puedo leerlas, añadir nuevas, marcarlas como hechas y borrarlas. No puedo cambiarlas.';
const V_DONE = /^(?:marca|completa|termina|finaliza|acaba|tacha)(?:r|me)?\b|^(?:ya )?(?:he |esta )?(?:hecho|hecha|terminado|terminada|completado|completada|acabado|acabada)\b/;
export const DONE = / ?\bcomo (?:ya )?(?:hech|completad|terminad|realizad|finalizad|acabad)[oa]s?\b/;

// "segunda", "2" o "dos" → 2; "última" → -1; si no es un número, null.
export function ordinal(word) {
  if (LAST.test(word)) return -1;
  return /^\d{1,3}$/.test(word) ? Number(word) : ORDINALS[word] || NUMS[word] || null;
}
// Palabras para buscar una tarea; si todas son demasiado comunes, se usan tal cual.
export function taskWords(s) {
  const w = keywords(s).filter(x => !/^(?:tareas?|tasks?|dice|llama|llamada)$/.test(x));
  return w.length ? w : fold(s).match(/[a-z0-9]+/g) || [];
}

export function interpretTask(phrase, now = new Date()) {
  try { return run(phrase, now); } catch (e) {
    if (e instanceof UserError) return { type: 'error', message: e.message };
    throw e;
  }
}

function run(phrase, now) {
  const t = normalize(phrase);
  if (!/\b(?:tareas?|tasks?|taskes)\b/.test(t.f)) return null;

  if (/^(?:cambia|modifica|renombra|mueve|edita)(?:r|me)?\b/.test(t.f)) {
    return new RegExp(`^\\S+ (?:(?:la|mi|esta|esa|\\S+) )?tarea\\b|\\bde ${LIST}$`).test(t.f) ? { type: 'error', message: ONLY } : null;
  }

  // ---------- Marcar como hecha y borrar ----------
  const done = V_DONE.exec(t.f);
  if (done) {
    const r = new Text(t.s.slice(done[0].length));
    const said = r.take(DONE);
    const which = target(r);
    if (which && /^marca/.test(done[0]) && !said) return { type: 'error', message: ONLY };
    return which && { type: 'task-done', ...which };
  }
  const del = V_DELETE.exec(t.f);
  if (del) {
    const which = target(new Text(t.s.slice(del[0].length)));
    return which && { type: 'task-delete', ...which };
  }
  // ---------- Añadir ----------
  const verb = V_CREATE.exec(t.f);
  const c = new Text(verb ? t.s.slice(verb[0].length) : t.s);
  const lead = c.take(/^(?:(?:una|la|otra|mi|nueva) )*tarea(?: nueva)?\b(?: (?:llamada|titulada|que diga|que ponga|que se llame|de que|de(?!l)|para(?= [a-z]+[aei]r(?:l[aeo]s?|me|se|te)?\b)))?/)
    || (verb && (c.take(new RegExp(`^(?:a|en) ${LIST} `)) || c.take(new RegExp(` (?:a|en|como) ${LIST}$`))));
  if (lead && (verb || !/^(?:mi|la) tarea/.test(lead[0]))) {
    const { title, due } = splitDue(c.s.replace(/^[\s:.-]+/, ''), now);
    if (!title) throw new UserError('No he oído qué tarea quieres añadir. Por ejemplo: «añade la tarea comprar pan».');
    return { type: 'task-create', title: title[0].toUpperCase() + title.slice(1), due };
  }
  if (verb) return null;

  // ---------- Leer ----------
  const first = t.take(/^(?:(?:que|cual|cuales|cuantas|dime|di|lee|leer|leeme|muestra|muestrame|mostrar|ensename|abre|ver|consulta|consultar|tengo|hay|son|es|mis?|las?|lista|de|tod[oa]s|alguna|google|en|si) )*(?:tareas?|tasks?|taskes)\b/)
    || (V_READ.test(t.f) && t.take(new RegExp(`\\b(?:en|de) ${LIST}$`)));
  if (!first) return null;
  const w = takeWhen(t, now);
  if (w.start != null) return null;   // con hora es un evento: "tareas de casa mañana a las 5"
  const words = keywords(t.s).filter(x => !/^(?:pendientes?|queda|quedan|faltan?|sobre|sin|terminar|google|actual(?:es)?|cuantas)$/.test(x));
  return { type: 'task-read', range: w.date, words, count: /\bcuantas\b/.test(first[0]) };
}

// De qué tarea se habla: { index } por su número o { words, label } por su nombre; null si no es una tarea.
function target(r) {
  if (/^(?:todas )?(?:(?:las|mis|estas|esas) )?tareas\b/.test(r.f)) throw new UserError('Dime cuál, de una en una. Por ejemplo: «la segunda tarea».');
  const byName = label => ({ index: null, words: label ? taskWords(label) : [], label });
  const byIndex = index => ({ index, words: [], label: '' });
  const m = /^(?:(?:la|mi|esta|esa) )?(?:(\S+) )?tarea\b ?/.exec(r.f);
  if (m && (!m[1] || ordinal(m[1]))) {
    const label = r.s.slice(m[0].length).replace(/^(?:de|del|llamada|que dice|que pone)\s+/i, '');
    const n = m[1] ? ordinal(m[1]) : ordinal(fold(label).replace(/^numero /, ''));
    return n ? byIndex(n) : byName(label);
  }
  if (!r.take(new RegExp(` (?:de|en) ${LIST}$`))) return null;
  const label = r.s.replace(/^(?:el|la|los|las|lo de)\s+/i, '');
  const n = ordinal(fold(label));
  return n ? byIndex(n) : byName(label);
}

// Separa el día si está al final ("comprar pan para mañana") o al principio. Si hay hora, se queda
// en el título, porque Google no guarda la hora de las tareas.
function splitDue(s, now) {
  const cuts = [...s.matchAll(/(?:^|\s)(?=\S)/g)].map(m => m.index + m[0].length);
  const day = part => {
    if (/^(?:del?|al?|y|con) /.test(fold(part))) return null;
    const whole = new Text(part);
    let w;
    let rest;
    try {
      w = takeWhen(whole, now);
      rest = new Text(part);
      takeDate(rest, now);
    } catch (e) { if (e instanceof UserError) return null; throw e; }
    return whole.s || !w.date || w.date.vague || w.date.multi ? null : { due: w.date.from, hour: w.start != null ? rest.s : '' };
  };
  for (const i of cuts) {
    if (/(?:^|\s)(?:del?|al?|el|la)\s$/i.test(s.slice(0, i))) continue;   // `la factura del lunes`
    const d = day(s.slice(i));
    if (d) return { title: `${s.slice(0, i).trim()} ${d.hour}`.trim(), due: d.due };
  }
  for (const i of cuts.slice(1).reverse()) {
    const d = day(s.slice(0, i).trim());
    if (d) return { title: `${s.slice(i)} ${d.hour}`.trim(), due: d.due };
  }
  return { title: s, due: null };
}
