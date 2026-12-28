// Entiende lo que se cuenta sobre los días de wing:
// "hoy en el pantano de Rules se ha navegado con 5,5 metros de wing entre las 13:00 y las 16:00"
import { fold, normalize, takeWhen, Text, NUMS, UserError } from './parser.js';
import { findSpot } from './aprender.js';

const WORDS = Object.keys(NUMS).filter(n => !/ /.test(n)).sort((a, b) => b.length - a.length).join('|');
const NUM = `(\\d{1,2}(?:·\\d)?|${WORDS})((?: y medi[oa]| (?:coma |con |punto )?(?:5|cinco)(?! *(?:nudos|horas))(?= *(?:metros|m2?\\b|m²|de |$)))?)`;
const value = (a, half) => (/^\d/.test(a) ? Number(a.replace('·', '.')) : NUMS[a]) + (half ? .5 : 0);

const PAST = /\b(?:(?:ha|han|he|hemos) (?:podido )?(?:navegado|navegar|salido a navegar|hecho (?:wing|wingfoil)|hacer (?:wing|wingfoil))|navegue|navegamos|navegaron|se navego|se pudo navegar|pude navegar|pudimos navegar|(?:hice|hicimos|hicieron) wing(?:foil)?|(?:ha habido|hubo|habia|ha hecho|hizo|hacia|ha entrado|entro|ha soplado|soplo|soplaba)\b.*\b(?:viento|nudos|levante|poniente))\b/;
const NONE = /\bno (?:se |me |nos )?(?:ha|han|he|hemos|hubo|habia|navegue|navegamos|navego|entro|hizo|pudo|pude|pudimos)\b|\bsin viento\b|\bnada de viento\b|\b(?:muy )?poco viento\b|\bfalta de viento\b/;
const TOO_MUCH = /\b(?:demasiado|muchisimo|exceso de) (?:viento|levante|poniente)\b|\bpasad[oa]s? de viento\b/;
const LOG = /\b(?:dias?|sesion(?:es)?|diario|registros?|repositorio|historial) (?:(?:de|del|con|en) )?(?:wing|viento|navegacion|navegar|navegados?)\b|\b(?:has|habeis) aprendido\b/;
const ASK = /^(?:que|cual|cuales|cuant[oa]s?|cuando|donde|con que|dime|lee|leeme|muestra|muestrame|ensename|ver|abre|abreme|mis?|el|los|las|lista)\b/;

// → { type: 'wing-log', place, name, date, from, to, wing, knots, result } | 'wing-read' | 'wing-delete' | 'wing-spot' | null
export function interpretWing(phrase, now, spots) {
  try { return run(phrase, now, spots); } catch (e) { if (e instanceof UserError) return { type: 'error', message: e.message }; throw e; }
}
function run(phrase, now, spots) {
  const text = phrase.replace(/(\d)[.,](\d)(?!\d)/g, '$1·$2');
  let f = fold(text).replace(/[¿?¡!,.;:"«»](?!\d)/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:(?:oye|oaky|a ver|bueno|pues|por favor) )+/, '');
  let m = /^(?:anade|apunta|guarda|pon|incluye|mete) (.+) (?:a|en) (?:(?:los|mis) sitios(?: de(?:l)? (?:wing|viento))?|(?:la )?(?:seccion|lista) de(?:l)? (?:wing|viento)|el viento)$/.exec(f);
  if (m) return { type: 'wing-spot', place: findSpot(m[1], spots), name: original(text, m[1]) };
  const past = PAST.test(f);
  if (/^(?:borra|quita|elimina)(?:r|me)?\b/.test(f) && (LOG.test(f) || past)) return { type: 'wing-delete', place: findSpot(f, spots), date: dateOf(text, now) };
  if (ASK.test(f) && (LOG.test(f) || (past && /^(?:que|cual|cuant|cuando|donde|con que|dime)/.test(f)))) return { type: 'wing-read', place: findSpot(f, spots) };
  const size = new RegExp(`\\b${NUM} *(?:metros?(?: cuadrados)?|m2|m²|m)\\b`);
  if (!past && !((LOG.test(f) || /\bwing\b/.test(f)) && NONE.test(f)) && !(LOG.test(f) && (size.test(f) || /\bnudos\b/.test(f)))) return null;

  // Lo que se quita del texto no puede confundirse después con una hora o un sitio.
  let s = text;
  const cut = re => { const x = re.exec(fold(s)); if (x) s = s.slice(0, x.index) + ' ' + s.slice(x.index + x[0].length); return x; };
  const out = { type: 'wing-log', wing: null, knots: null };
  m = cut(new RegExp(`\\b(?:(?:con|de|entre|unos|a) )*${NUM} (?:a|o|y) ${NUM} nudos\\b`));
  if (m) out.knots = (value(m[1], m[2]) + value(m[3], m[4])) / 2;
  else if ((m = cut(new RegExp(`\\b(?:(?:con|de|unos|a) )*${NUM} nudos\\b`)))) out.knots = value(m[1], m[2]);
  m = cut(new RegExp(`\\b(?:(?:con|de|un|una|el|la|wing|ala|vela) )*${NUM} *(?:metros?(?: cuadrados)?|m2|m²|m)\\b(?: de (?:wing|ala|vela))?`))
    || cut(new RegExp(`\\bcon (?:(?:un|una|el|la|wing|ala|de) )*${NUM}(?= |$)(?! *(?:personas|amig|nudos|grados))`)) || cut(new RegExp(`\\b(?:wing|ala) (?:de |del )?${NUM}(?= |$)`));
  if (m) { const v = value(m[1], m[2]); if (v >= 2 && v <= 9) out.wing = v; else throw new UserError('No he entendido el tamaño del wing. Dímelo así: «con 5 y medio».'); }

  s = s.replace(/\b(de|desde|entre) una (?=(?:a|y|hasta)\b)/gi, '$1 la una ');
  const t = new Text(normalize(s).s), w = takeWhen(t, now, true);
  const day = w.date ? w.date.from : new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (day > now) return null;   // lo que aún no ha pasado es del calendario
  out.date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  out.from = w.start == null ? null : Math.floor(w.start / 60);
  out.to = w.end == null ? (w.start == null ? null : Math.min(24, out.from + 2)) : Math.min(24, Math.ceil(w.end / 60));
  out.result = TOO_MUCH.test(f) && !/\bno (?:hubo|habia|ha habido|hizo|ha hecho|hacia) demasiado\b/.test(f) ? 'mucho' : NONE.test(f) ? 'poco' : 'bien';
  // Un día sin viento vale para las horas centrales aunque no se diga cuáles.
  if (out.from == null && out.result !== 'bien') { out.from = w.period === 'manana' ? 10 : w.period === 'tarde' ? 14 : 12; out.to = w.period === 'manana' ? 14 : 18; }
  out.place = findSpot(f, spots);
  out.name = '';
  if (!out.place) {
    const r = /\ben (?:el |la |los |las )?((?!agua\b|casa\b|calendario\b|wing\b).+?)(?= (?:se|he|hemos|ha|han|con|de wing|no|por|pero|habia|hubo|hizo|navegu\w*|navegamos|entre|desde|y|hoy|ayer|pasado)\b|$)/.exec(t.f);
    if (r) out.name = original(t.s, r[1]);
  }
  return out;
}
// Recupera las tildes y mayúsculas de un trozo.
function original(s, part) { const f = fold(s), i = f.indexOf(part); return (i < 0 ? part : s.slice(i, i + part.length)).replace(/[¿?¡!,.;]/g, '').trim(); }
function dateOf(text, now) {
  const w = takeWhen(new Text(normalize(text).s), now, true);
  return w.date ? `${w.date.from.getFullYear()}-${String(w.date.from.getMonth() + 1).padStart(2, '0')}-${String(w.date.from.getDate()).padStart(2, '0')}` : null;
}
