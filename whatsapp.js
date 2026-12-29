// Mensajes de WhatsApp: Oaky los deja escritos y el usuario pulsa Enviar. No puede leer chats ni enviar solo.
// Los contactos se guardan solo en este aparato; no se comparten por Drive ni están en la página publicada.
import { fold } from './parser.js';

const KEY = typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo') ? 'wa_demo' : 'wa_contactos';
export function contacts() {
  try { const l = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(l) ? l.filter(c => c && c.name && c.phone).sort((a, b) => a.name.localeCompare(b.name, 'es')) : []; } catch { return []; }
}
const store = l => localStorage.setItem(KEY, JSON.stringify(l));
export const dropContact = name => store(contacts().filter(c => c.name !== name));
export function saveContact(name, phone) {
  const clean = name.replace(/\s+/g, ' ').trim(), digits = phoneDigits(phone);
  if (!clean) throw new Error('Falta el nombre.');
  if (!digits) throw new Error('Ese número no parece completo. Si no es de España, ponlo con + y el código del país.');
  store([...contacts().filter(c => fold(c.name) !== fold(clean)), { name: clean, phone: digits }]);
  return clean;
}
// WhatsApp pide el número con el código del país y sin signos. Nueve cifras sin código: España.
export function phoneDigits(text) {
  const plus = /^\s*(?:\+|00)/.test(text), d = text.replace(/\D/g, '').replace(/^00/, '');
  if (!plus && /^[6-9]\d{8}$/.test(d)) return '34' + d;
  return (plus || d.length > 9) && /^[1-9]\d{7,14}$/.test(d) ? d : null;
}
export const showPhone = d => (d.startsWith('34') && d.length === 11 ? `+34 ${d.slice(2, 5)} ${d.slice(5, 7)} ${d.slice(7, 9)} ${d.slice(9)}` : '+' + d);
// Abre la aplicación, que sigue conectada. La web (webUrl) inicia la sesión en cada pestaña nueva: solo es la alternativa.
// Sin número, WhatsApp deja elegir a quién.
export const chatUrl = (phone, text) => `whatsapp://send?${phone ? `phone=${phone}&` : ''}text=${encodeURIComponent(text)}`;
export const webUrl = (phone, text) => `https://wa.me/${phone || ''}?text=${encodeURIComponent(text)}`;

const bare = s => fold(s).replace(/^(?:mi|mis|a|al|el|la) /, '').trim();
// Letras que hay que cambiar para pasar de una palabra a otra.
function gap(a, b) {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length];
}
// Un apellido mal oído vale si el resto del nombre coincide. Un nombre solo no: "Daniel" y "Daniela" son personas distintas.
function sounds(said, name) {
  const x = said.split(' '), y = name.split(' ');
  return x.length === y.length && x.length > 1 && x.some((w, i) => w === y[i]) && x.every((w, i) => w === y[i] || (y[i].length >= 6 && gap(w, y[i]) <= 2));
}
// Contactos que encajan con lo dicho: el nombre entero o, si no, por palabras ("Ana" → "Ana López").
export function findContacts(who, list = contacts()) {
  const w = bare(who);
  if (!w) return [];
  const same = list.filter(c => bare(c.name) === w);
  if (same.length) return same;
  const some = list.filter(c => w.split(' ').every(x => bare(c.name).split(' ').includes(x)));
  return some.length ? some : list.filter(c => sounds(w, bare(c.name)));
}

// ---------- Entender la orden ----------
// Formas en que el reconocimiento de voz escribe "WhatsApp"; todas pasan a "whatsapp".
const HEARD = /\b(?:what'?s?[ -]?(?:a?pp?s?|up)|w[hu]*a[ts]*s+[ -]?ap+s?|w[hu]*ats?[ -]?ap+s?|gua[ts]*s?ap+s?|wasa)\b/;
const LEAD = /^(?:(?:oye|oaky|a ver|bueno|pues|por favor|quiero(?: que)?|quisiera|puedes|podrias|me gustaria(?: que)?|necesito(?: que)?|(?:abre|abrir|entra en|ve a) (?:el )?whatsapp y) )+/;
const VERB = new RegExp('^(?:(?:me |te |le |les )?(?:' + ['escrib(?:e|ir|as)', 'mand(?:a|ar|es)', '(?:re)?envi(?:a|ar|es)', 'di(?!me)', 'decir', 'digas', 'avis(?:a|ar|es)', 'contest(?:a|ar|es)', 'respond(?:e|er|as)', 'pregunt(?:a|ar|es)', 'pas(?:a|ar|es)', 'pon', 'poner', 'recuerda', 'prepar(?:a|ar|es)', 'haz', 'hacer', 'redact(?:a|ar|es)', 'comparte', 'compartir'].join('|') + ')(?:me|se)?(?:le|les|lo|selo)?)(?= |$)');
const NOUN = '(?:(?:un|el|este|ese|otro|nuevo) )*(?:(?:mensaje|mensajito|texto)(?: (?:(?:de|por|en|con) )?whatsapp)?|whatsapp)';
const THAT = /^(?:que diga[ns]?(?: que)?|que ponga(?: que)?|que|diciendo(?:le|les)?(?: que)?|para decir(?:le|les)?(?: que)?|con el (?:texto|mensaje)|[,:])(?: |$)/;

// → { who, text, ask } o null si no va de WhatsApp. who puede ser '' (se elige en WhatsApp).
export function interpretWhats(phrase, list = contacts()) {
  let s = phrase.normalize('NFC').replace(/’/g, "'").replace(/[«»"¿?¡!]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.,;]+$/, ''), m;
  // El micrófono a veces se come el principio: "SAP a Ana…", "app a Ana…".
  s = s.replace(/^(?:un )?(?:[gw]?u?a?[tsz]*[sz]ap+|app?|guas|was) (?=(?:a|al|para) )/i, 'whatsapp ');
  if ((m = HEARD.exec(fold(s)))) s = s.slice(0, m.index) + 'whatsapp' + s.slice(m.index + m[0].length);
  const take = re => { const x = re.exec(fold(s)); if (!x) return null; s = (s.slice(0, x.index) + ' ' + s.slice(x.index + x[0].length)).replace(/\s+/g, ' ').trim(); return x; };
  let named = false, message = false, verb;
  const noun = () => { const x = take(new RegExp(`^${NOUN}(?= |$)`)); if (x) { message = true; if (/whatsapp/.test(x[0])) named = true; } return x; };
  const by = () => { if (take(/^(?:por|en|de|con) (?:el )?whatsapp(?= |$)/)) named = true; };

  if (take(/^(?:abre|abrir|abreme) (?:el )?whatsapp$/)) return { who: '', text: '', ask: false };
  if ((m = take(/^(?:abre|abrir|abreme) (?:el )?(?:whatsapp|chat) (?:de|con) /))) return { who: s, text: '', ask: false };
  if ((m = take(LEAD)) && /whatsapp/.test(m[0])) named = true;
  take(/ por favor$/);
  if (take(/^(?:(?:en|por|con) )?(?:el )?whatsapp[,:]? (?!(?:a|al|para) )/)) { named = true; }   // "por WhatsApp dile a…"
  verb = take(VERB)?.[0] || '';
  if (!verb && !new RegExp(`^${NOUN} (?:a|al|para) `).test(fold(s))) return null;
  by();
  if (/^(?:(?:un|el|los|este|ese) )*(?:correos?|e?-?mails?)\b/.test(fold(s))) return null;
  noun();
  by();
  if (take(/ (?:por|en|con) (?:el )?whatsapp$/)) named = true;
  const asks = /pregunt/.test(verb), told = /les?$/.test(verb) || /^les? /.test(verb);

  let who = '', text = '';
  if (take(/^(?:a|al|para) /)) {
    const f = fold(s);
    // "di a qué hora…", "pasa a mañana", "responde al último correo"
    if (/^(?:que|cuanto|donde|las? \d|manana|hoy|pasado|lunes|martes|miercoles|jueves|viernes|sabado|domingo|(?:ultimo|primero?|segundo|siguiente)\b|correo|mensaje)\b/.test(f)) return null;
    // Primero, un contacto guardado; si no, hasta donde empieza el mensaje; si no, la primera palabra.
    const known = list.map(c => c.name).flatMap(n => [n, bare(n), 'mi ' + bare(n), ...(bare(n).includes(' ') ? [bare(n).split(' ')[0]] : [])]).map(fold).filter(n => f === n || f.startsWith(n + ' ') || f.startsWith(n + ',')).concat(list.map(c => { const k = bare(c.name).split(' ').length, head = f.split(' ').slice(0, k).join(' '); return sounds(head, bare(c.name)) ? head : ''; }).filter(Boolean)).sort((x, y) => y.length - x.length)[0];
    const until = new RegExp(`^(.+?)(?= (?:que|diciendo\\w*|para decir\\w*|si|cuando|donde|como|a que|con el|(?:por|en|de|con) whatsapp|${NOUN})(?: |$)|[,:])`).exec(f);
    const size = known ? known.length : until && until[1].split(' ').length <= 4 ? until[1].length : (/^(?:(?:[Mm]i|[Ee]l|[Ll]a) )?\S+(?: \p{Lu}\S*)*/u.exec(s) || [''])[0].length;   // los apellidos llegan con mayúscula
    who = s.slice(0, size).trim();
    s = s.slice(size).trim();
    by(); noun(); by();
    const that = !!take(THAT);
    text = s;
    if (!named && !message && !that && !asks && !(told && known)) return null;
  } else {
    // "mándale el viento de mañana a Ana"
    const end = /^(.*\S) (?:a|al|para) (.+)$/.exec(fold(s)), hit = end && findContacts(end[2], list).length;
    if (end && (hit || (named && end[2].split(' ').length <= 3))) { who = s.slice(s.length - end[2].length); s = s.slice(0, end[1].length); }
    else if (!named && !(message && (!s || THAT.test(fold(s))))) return null;
    take(THAT);
    text = s;
  }
  if (!named && !message && /^(?:pon|haz|hacer|prepar|recuerda)/.test(verb) && !(told && who)) return null;
  if (asks && text) text = `¿${up(text.replace(/^si /i, ''))}?`;
  return { who: who.replace(/^(?:el|la) (?=\p{Lu})/u, ''), text: up(text), ask: asks };
}
const up = t => (t ? t[0].toUpperCase() + t.slice(1) : '');

// Lo que Oaky puede escribir por su cuenta: el viento o una cita del calendario.
export function special(text) {
  const f = fold(text);
  if (/^(?:el |la |que )?(?:viento|prevision(?: de(?:l)? viento)?)\b/.test(f)) return 'wind';
  if (/^(?:mi |mis |la |las |el |los )(?:citas?|reunion(?:es)?|eventos?|agenda|calendario|planes)\b/.test(f)) return 'event';
  return null;
}
