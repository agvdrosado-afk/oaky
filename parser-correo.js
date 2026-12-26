// Intérprete de las órdenes de correo. Devuelve null si la frase no trata del correo.
import { Text, UserError, STOP, N, num, V_CREATE, V_DELETE, V_UPDATE, V_READ, fold, addDays, atMinutes, midnight, monday, normalize, takeDate, takeWhen } from './parser.js';

const NOUN = '(?:correos?(?: electronicos?)?|e[- ]?mails?|mails?|mensajes?)';
const RE_NOUN = new RegExp(`\\b${NOUN}\\b`);
const LEAD = `(?:(?:el|los|la|las|un|algun|este|ese|estos|esos|mis?|tod[oa]s?|ultim[oa]s?|nuevos?|${N}) )*`;
const NOUN_FIRST = new RegExp(`^${LEAD}${NOUN}\\b(?! (?:a|para) )`);
const LAST_FIRST = new RegExp(`^(?:lee|leer|leeme|abre|abrir|abreme) (?:(?:el|la|los|las) )?(?:${N} )?ultim[oa]s?\\b`);
const V_FIND = /^(?:busca|encuentra|abre)(?:r|me|rme)?\b|^(?:encontrar|abreme|leerme|quien|si|han?|recibi|algun|oir|escuchar)\b/;
const WROTE = /\b(?:me )?(?:(?:han?|he) (?:escrito|mandado|enviado|contestado|respondido|llegado|recibido)|escribio|mando|envio)\b/;
const V_TRASH = /^(?:mueve|pasa|manda|envia|tira|mete|pon|lleva)(?:r|me)?\b/;   // solo con "a la papelera"
const NOT_ALLOWED = { type: 'error', message: 'Con el correo puedo leer, buscar y borrar. No puedo enviar, responder, archivar ni marcar correos.' };

const MAIL_STOP = new Set(('correo correos electronico electronicos email emails mail mails mensaje mensajes quien quienes alguien si ha han he busca buscar buscame ' +
  'encuentra encontrar abre abrir abreme leer leerme bandeja entrada hotmail outlook recibido recibidos recibi llegado dice dicen pone ponia cuantos cuantas ultimo ultimos ultima ultimas ' +
  'nuevo nuevos tienes sido fue mas reciente recientes aquel aquellos esos estos e te llego llegaron oir escuchar desde fecha').split(' '));
const words = s => (s.match(/[\p{L}\p{N}]+/gu) || []).filter(w => !STOP.has(fold(w)) && !MAIL_STOP.has(fold(w)));

export function interpretMail(phrase, now = new Date()) {
  try { return run(phrase, now); } catch (e) {
    if (e instanceof UserError) return { type: 'error', message: e.message };
    throw e;
  }
}

function run(phrase, now) {
  const t = normalize(phrase);
  const f = t.f;
  const noun = RE_NOUN.test(f);
  const place = /\b(?:hotmail|outlook|bandeja de entrada)\b/.test(f);
  const del = noun && takeDelete(t);
  if (!del && forbidden(f, noun, now)) return NOT_ALLOWED;
  if (!del && (V_CREATE.test(f) || V_UPDATE.test(f) || V_DELETE.test(f) || /\btengo que\b/.test(f) || /^(?:a que hora|cuando) (?:es|tengo|era)\b/.test(f))) return null;
  const wrote = WROTE.test(f) && (noun || /(?:^|\bme )(?:han?|escribio|mando|envio)\b/.test(f));
  if (!del && !wrote && !LAST_FIRST.test(f) && !((noun || place) && (V_READ.test(f) || V_FIND.test(f) || NOUN_FIRST.test(f)))) return null;

  const range = takeRange(t, now);
  if (range && range.from > now) throw new UserError('Esa fecha todavía no ha llegado.');
  let unread = !!t.take(/\b(?:que )?(?:(?:no|sin) (?:he |haya )?(?:leidos?|leer|abrir)|por leer|pendientes?(?: de leer)?|nuev[oa]s?)\b/);
  const last = t.take(new RegExp(`\\b(?:(?<a>${N}) )?(?<l>ultim[oa]s?)(?: (?<b>${N}))?\\b`));
  // "borra los 3 correos de Marta"
  const amount = del && !last && new RegExp(`^(?:(?:el|los|las|mis|estos|esos) )*(${N}) (?=${NOUN})`).exec(t.f);
  if (amount && num(amount[1]) > 1) t.s = t.s.slice(amount[0].length);
  const several = last ? last.groups.a || last.groups.b : amount && num(amount[1]) > 1 && amount[1];
  const count = /\bcuant[oa]s\b/.test(f);
  const singular = last ? /[oa]$/.test(last.groups.l) : /\b(?:correo|e[- ]?mail|mail|mensaje)\b/.test(f) && !/\b(?:algun|en (?:el|mi)) (?:correo|e[- ]?mail|mail|mensaje)\b/.test(f);
  const open = !count && singular && /^(?:lee|leer|leeme|leerme|abre|abrir|abreme|escuchar|oir)\b|\b(?:dice|pone|ponia|decia)\b/.test(f);

  // De quién es y de qué trata.
  let about = '';
  const before = t.s;
  const topic = t.take(/\b(?:sobre|acerca de|que hablen? de|que traten? de|relacionad[oa]s? con|con (?:el |la )?(?:asunto|palabra|texto|titulo)|que (?:digan?|contengan?|mencionen?|pongan?)|con)\b (.+)$/);
  if (topic) about = before.slice(before.length - topic[1].length);
  t.take(/\b(?:en|del?) (?:el |la |mi )?(?:correo|e[- ]?mail|mail|hotmail|outlook|bandeja(?: de entrada)?)$/);
  t.take(/\ben (?:(?:el |mi )(?:correo|e[- ]?mail|mail)|hotmail|outlook|(?:la |mi )?bandeja(?: de entrada)?)\b(?! del? )/);
  let from = '';
  const isWrote = t.take(WROTE);
  const some = /\balgo del? (.+)$/.exec(t.f);
  const k = RE_NOUN.exec(t.f);
  if (k) {
    about = `${t.s.slice(0, k.index)} ${about}`;
    from = t.s.slice(k.index + k[0].length);
  } else if (some) from = t.s.slice(some.index + some[0].length - some[1].length);
  else if (isWrote || last) from = t.s;
  else about = `${t.s} ${about}`;
  const q = { type: 'mail', from: words(from), about: words(about), range, count, open };
  if (del) {
    const any = q.from.length || q.about.length || range || unread || last || several;
    if (!any && !singular) throw new UserError('Son demasiados. Dime de quién son o de qué fechas, por ejemplo «borra los correos del banco de ayer».');
    // here: "borra este correo", el que está abierto. one: hay que elegir uno solo.
    return { ...q, type: 'mail-delete', unread, open: false, count: false, here: !any, one: singular, limit: several ? Math.min(num(several), 20) : last && singular ? 1 : singular ? 5 : 20 };
  }
  // "¿Tengo correos?" pregunta por los que faltan por leer.
  if (!q.from.length && !q.about.length && !range && !last && (/^(?:tengo|hay|han?|si|quien|algun)\b/.test(f) || (count && !/\btotal\b/.test(f)))) unread = true;
  return { ...q, unread, limit: open ? 1 : several ? Math.max(1, Math.min(num(several), 20)) : last && singular ? 1 : 20 };
}

// Si es una orden de borrar correos, quita el verbo del texto y devuelve true.
function takeDelete(t) {
  const verb = V_DELETE.exec(t.f) || (/ a la papelera$/.test(t.f) && V_TRASH.exec(t.f));
  if (!verb || !NOUN_FIRST.test(t.f.slice(verb[0].length).trim().replace(/ a la papelera$/, ''))) return false;
  t.s = t.s.slice(verb[0].length).trim();
  t.take(/ (?:a|de) la papelera$/);
  return true;
}

function forbidden(f, noun, now) {
  if (/^(?:responde|contesta|reenvia|archiva)(?:le|les|lo|la|los|las|me)?\b/.test(f)) return true;
  if (/^marca(?:r|lo|la|los|las)?\b.*\b(?:leid[oa]s?|spam|no desead[oa]s?)\b/.test(f)) return true;
  if (!noun) return false;
  if (/^(?:envia|manda|escribe|redacta)(?:le|les|me|selo)?\b/.test(f)) return true;
  if (/^(?:enviar|mandar|escribir|redactar|responder|contestar|reenviar|archivar)(?:le|les)?\b/.test(f)) {
    const w = takeWhen(new Text(f), now);
    return !w.date && w.start == null;   // con día u hora es un evento: "enviar correo a Ana mañana a las 10"
  }
  const verb = V_UPDATE.exec(f);
  return !!verb && NOUN_FIRST.test(f.slice(verb[0].length).trim()) && /\b(?:carpeta|spam|archivo|archivados)\b/.test(f);
}

// Fechas ya pasadas. Devuelve { from, to } con "to" exclusivo, o null.
function takeRange(t, now) {
  const today = midnight(now);
  const end = addDays(now, 1);
  let m = t.take(new RegExp(`\\b(?:(?:de|en|desde) )?(?:l[oa]s )?(?:ultim[oa]s(?: (${N}))?|(${N}) ultim[oa]s) (dias|semanas|meses|horas)\\b`));
  if (m) {
    const n = m[1] || m[2] ? num(m[1] || m[2]) : m[3] === 'dias' ? 7 : 2;
    if (m[3] === 'horas') return { from: new Date(now.getTime() - n * 3600e3), to: end };
    return { from: m[3] === 'meses' ? new Date(now.getFullYear(), now.getMonth() - n, now.getDate()) : addDays(now, m[3] === 'dias' ? 1 - n : -7 * n), to: end };
  }
  m = t.take(/\b(?:(?:de|en|desde) )?(?:la ultima (semana)|el ultimo mes)\b|\bdel ultimo mes\b/);
  if (m) return { from: addDays(now, m[1] ? -7 : -30), to: end };
  if (t.take(/\b(?:(?:de|en) )?la semana pasada\b/)) return { from: addDays(monday(now), -7), to: monday(now) };
  if (t.take(/\b(?:(?:de|en) )?el mes pasado\b|\bdel mes pasado\b/)) return { from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: new Date(now.getFullYear(), now.getMonth(), 1) };
  if (t.take(/\b(?:(?:de|en) )?esta semana\b/)) return { from: monday(now), to: end };
  if (t.take(/\b(?:(?:de|en) )?este mes\b/)) return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: end };
  m = t.take(new RegExp(`\\b(?:de )?hace (${N}) (dias?|semanas?)\\b`));
  if (m) { const d = addDays(now, -num(m[1]) * (/^s/.test(m[2]) ? 7 : 1)); return { from: d, to: addDays(d, 1) }; }

  const slots = { manana: [0, 840], tarde: [720, 1260], noche: [1200, 1440] };
  m = t.take(/\b(?:de )?esta (manana|tarde|noche)\b/);
  if (m) return { from: atMinutes(today, slots[m[1]][0]), to: atMinutes(today, slots[m[1]][1]) };
  const since = !/\b(?:al|hasta)\b/.test(t.f) && t.take(/\bdesde (?=(?:el|ayer|hoy|anteayer|antes)\b)/);
  const part = t.take(/\b(?:por|de) la (manana|tarde|noche)\b/);
  const d = takeDate(t, now, true);
  if (!d) return null;
  let { from, to } = d;
  if (from > now && d.vague) { from = new Date(from.getFullYear() - 1, from.getMonth(), from.getDate()); to = new Date(to.getFullYear() - 1, to.getMonth(), to.getDate()); }
  if (since) return { from, to: end };
  if (part && +to - +from < 26 * 3600e3) return { from: atMinutes(from, slots[part[1]][0]), to: atMinutes(from, slots[part[1]][1]) };
  return { from, to };
}
