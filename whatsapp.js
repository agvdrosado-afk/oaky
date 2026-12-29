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
// Contactos que encajan con lo dicho: el nombre entero o, si no, por palabras ("Ana" → "Ana López").
export function findContacts(who, list = contacts()) {
  const w = bare(who);
  if (!w) return [];
  const same = list.filter(c => bare(c.name) === w);
  return same.length ? same : list.filter(c => w.split(' ').every(x => bare(c.name).split(' ').includes(x)));
}

// ---------- Entender la orden ----------
const WA = '(?:whats? ?app?|whats|wh?atsap+|w[ha]*[st]+s?ap+|guasap+|wasa)';
const VERB = /^(escrib(?:e|ir)(?:le|les|me)?|mand(?:a|ar)(?:le|les)?|envi(?:a|ar)(?:le|les)?|di(?:le|les)?|decir(?:le|les)|avis(?:a|ar)(?:le|les)?|contest(?:a|ar)(?:le|les)?|respond(?:e|er)(?:le|les)?|pregunt(?:a|ar)(?:le|les)?|pas(?:a|ar)(?:le|les)|record?(?:ar|a)?(?:le|les)|recuerda(?:le|les)|pon(?:le|les)|prepara(?:le)?|haz(?:le)?)\b/;
const LEAD = /^(?:(?:oye|oaky|a ver|bueno|pues|por favor|quiero|puedes|podrias|me gustaria|necesito) )+/;
const THAT = /^(?:que|diciendo(?:le|les)?(?: que)?|para decir(?:le|les)?(?: que)?|con el (?:texto|mensaje)|[,:])\s*/;

// → { who, text, ask } o null si no va de WhatsApp. who puede ser '' (se elige en WhatsApp).
export function interpretWhats(phrase, list = contacts()) {
  let s = phrase.normalize('NFC').replace(/[«»"¿?¡!]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.,;]+$/, ''), m;
  const take = re => { const x = re.exec(fold(s)); if (!x) return null; const t = s.slice(x.index, x.index + x[0].length); s = (s.slice(0, x.index) + ' ' + s.slice(x.index + x[0].length)).replace(/\s+/g, ' ').trim(); return { f: x[0], t, 1: x[1] }; };
  take(LEAD);
  take(/ por favor$/);
  const noun = new RegExp(`^(?:un |nuevo )?${WA} (?=(?:a|al|para) )`);
  const verb = take(VERB);
  if (!verb && !noun.test(fold(s))) return null;
  let named = !!take(noun) || !!take(new RegExp(`^(?:por|en) ${WA}\\b`));
  let message = false;
  if (!named) {
    if (take(new RegExp(`^(?:un |el |otro )?(?:mensaje|mensajito) (?:de|por|en) ${WA}\\b`)) || take(new RegExp(`^(?:un |el |otro )?${WA}\\b`))) named = true;
    else message = !!take(/^(?:un |otro )?(?:mensaje|mensajito)\b/);
  }
  if (/^(?:un |el |los )?(?:correos?|e?-?mails?)\b/.test(fold(s))) return null;
  if (take(new RegExp(` (?:por|en) ${WA}$`))) named = true;
  const asks = verb && /^pregunt/.test(verb.f), told = verb && /le(?:s)?$/.test(verb.f);

  let who = '', text = '', that = false;
  if ((m = take(/^(?:a|al|para) /))) {
    const f = fold(s);
    if (/^(?:que|cuanto|donde|las? \d)\b/.test(f)) return null;   // "di a qué hora…"
    // Primero, un contacto guardado; si no, hasta "que"; si no, la primera palabra.
    const known = list.map(c => c.name).flatMap(n => [n, bare(n), 'mi ' + bare(n), ...(bare(n).includes(' ') ? [bare(n).split(' ')[0]] : [])]).map(fold).filter(n => f === n || f.startsWith(n + ' ') || f.startsWith(n + ',')).sort((a, b) => b.length - a.length)[0];
    const until = new RegExp(`^(.+?)(?= (?:que|diciendo\\w*|para decir\\w*|con el (?:texto|mensaje)|si|cuando|donde|como|a que|(?:por|en) ${WA})\\b|[,:])`).exec(f);
    const size = known ? known.length : until && until[1].split(' ').length <= 4 ? until[1].length : (/^(?:mi |el |la )?\S+/.exec(f) || [''])[0].length;
    who = s.slice(0, size).trim();
    s = s.slice(size).trim();
    if (take(new RegExp(`^(?:por|en) ${WA}\\b`))) named = true;
    that = !!take(THAT);
    text = s;
    if (!named && !message && !that && !asks && !(told && known)) return null;
  } else {
    // "mándale el viento de mañana a Ana"
    const end = /^(.*\S) (?:a|al|para) (.+)$/.exec(fold(s)), hit = end && findContacts(end[2], list).length;
    if (end && (hit || (named && end[2].split(' ').length <= 3))) { who = s.slice(s.length - end[2].length); s = s.slice(0, end[1].length); }
    else if (!named) return null;
    take(THAT);
    text = s;
  }
  if (!named && !message && verb && /^(?:pon|haz|prepara|recuerda|record)/.test(verb.f) && !(told && who)) return null;
  if (asks && text) text = `¿${up(text.replace(/^si /i, ''))}?`;
  return { who: who.replace(/^(?:el|la) (?=\p{Lu})/u, ''), text: up(text), ask: !!asks };
}
const up = t => (t ? t[0].toUpperCase() + t.slice(1) : '');

// Lo que Oaky puede escribir por su cuenta: el viento o una cita del calendario.
export function special(text) {
  const f = fold(text);
  if (/^(?:el |la |que )?(?:viento|prevision(?: de(?:l)? viento)?)\b/.test(f)) return 'wind';
  if (/^(?:mi |mis |la |las |el |los )(?:citas?|reunion(?:es)?|eventos?|agenda|calendario|planes)\b/.test(f)) return 'event';
  return null;
}
