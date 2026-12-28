// Traduce la forma natural de hablar a las órdenes que entienden los demás intérpretes.
// natural("a ver, apúntame que mañana a las 5 tengo dentista") → "apúntame mañana a las 5 dentista"
import { fold, normalize, takeWhen, Text, COLORS, NUMS } from './parser.js';

// Aplica una regla sobre el texto sin tildes y recupera los trozos con sus tildes y mayúsculas. $1, $2… son los grupos.
function apply(s, re, to) {
  const m = new RegExp(re.source, re.flags.includes('d') ? re.flags : re.flags + 'd').exec(fold(s));
  if (!m) return null;
  const part = i => (m.indices[i] ? s.slice(...m.indices[i]) : ''), out = typeof to === 'function' ? to(part) : to.replace(/\$(\d)/g, (_, i) => part(Number(i)));
  return out == null ? null : (s.slice(0, m.index) + out + s.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
}

const DAY = '(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)';
const START = `(?:(?:el|este|para el) (?:proximo )?(?:${DAY}|dia|\\d)|(?:para )?(?:pasado )?manana|(?:para )?hoy|esta (?:manana|tarde|noche)|la semana que viene|dentro de|en \\w+ dias|a las? )`;
const MAKE = '(?:apunta|anota|anade|pon|agenda|recuerda|mete|programa|agrega|crea|reserva)(?:me|r|rme)?|recordar(?:me)?|anadir(?:me)?|poner(?:me)?';
const COLOR = Object.values(COLORS).flatMap(c => c.words).sort((a, b) => b.length - a.length).join('|');
const INF = '[a-z]{2,}(?:ar|er|ir)(?:l[aeo]s?|me|se|te|nos)?';
const MAIL = '(?:correos?(?: electronicos?)?|e?-?mails?|mensajes?|buzon|bandeja(?: de entrada)?)';
const QTY = `(?:media hora|(?:un|una|\\d+|${Object.keys(NUMS).filter(n => !/ /.test(n)).join('|')}) (?:horas?|minutos|dias?|semanas?)(?: y media)?)`;
const TODO = '(?:cosas|recados|asuntos|gestiones|pendientes)';
const PART = '[a-z]+(?:ad|id|ch|t)[oa]s?';
const el = s => s.replace(/^al\s/i, 'el ').replace(/^a\s/i, '').replace(/^del\s/i, 'el ');

// Muletillas y rodeos al empezar.
const LEAD = /^(?:oaky|oye|hola|eh+|em+|mm+|ah|bueno|pues|venga|vale|anda|escucha|a ver(?: si)?|por favor|porfa(?:vor)?|es que|me gustaria(?: que)?|gustaria(?: que)?|querria(?: que)?|quisiera(?: que)?|quiero(?: que)?|necesito(?: que)?|te importa|puedes|podrias|puede|podemos|serias capaz de|me puedes|me podrias|saber|haz el favor de|intenta)\s+/;

const RULES = [
  // Hablar
  [/^(?:recuerdame|dime|a ver) (?=(?:que (?!tengo que)|cuando |a que hora |donde )(?:tengo|tenia|es|era|hay)\b)/, ''],
  [/^(?:tienes idea de|sabes|me dices|me cuentas|miras?|mirame|comprueba|consulta|averigua) (?=(?:que|cual|cuales|cuant\w+|cuando|donde|como|a que|si|con quien)\b)/, ''],
  [/^(?:decir(?:me)?|dirias|digas|contar(?:me)?|cuentame|dime|di)\s+(?=(?:que|cual|cuales|cuant|cuando|donde|como|a que|si|con quien|hasta)\b)/, ''],
  [/^(?:ensenar(?:me)?|mostrar(?:me)?|ensenes|muestres)\b/, 'muéstrame'],
  [/^(?:leer(?:me)?|leas)\b/, 'léeme'],
  [/\bfinde\b/, 'fin de semana'],
  [/\b(?:,? ?(?:gracias|por favor|porfa|oaky))$/, ''],

  // Bici y buceo
  [/^(?:que tal|como) (?:voy|llevo|ando) (?:de|con|los|el) ?(kilometros|km|desnivel|horas)\b/, 'cuántos $1 he hecho en bici'],
  [/^a (?:que|cuanta) profundidad (?:he |habre )?(?:lleg|baj|est)\w*.*/, 'cuál fue mi inmersión más profunda'],
  [/^a (?:cuanto|que velocidad|que ritmo) (?:voy|ando|suelo ir|monto|ruedo)(?: de media)?(.*)/, 'cuál es mi velocidad media $1'],
  [/^(?:pon|ponme|abre|abreme|muestra|muestrame|ensename|ver|entra en|ve a) (?:el |la |lo de(?: la| el)? )?(?:de )?(?:buceo|buzo|submarinismo)$/, 'mis inmersiones'],
  [/^(?:pon|ponme|abre|abreme|muestra|muestrame|ensename|ver|entra en|ve a) (?:el |la |lo de(?: la| el)? )?(?:de )?(?:bici|bicicleta|ciclismo|ciclista|garmin)$/, 'mis rutas'],
  [/^hasta (?:donde|que profundidad|cuanto) (?:he )?(?:baj|buce|llegu?)\w*.*/, 'cuál fue mi inmersión más profunda'],

  // Viento
  [/^(?:hace|hara|es|sera) (?:un )?(?:buen )?(?:dia|tiempo) (?:bueno )?(?:para|de) (?:hacer )?(?:wing(?:foil)?|navegar|kite)\b(.*)/, 'qué viento hace $1'],
  [/^(?:hay|habra|tengo) (?:buenas |buen )?(?:condiciones|dia|plan) (?:para|de) (?:hacer )?(?:wing(?:foil)?|navegar|kite)\b(.*)/, 'qué viento hace $1'],
  [/^(?:cuanto|ver|consulta|consultar|comprueba|revisa) (?:el |la )?(?:prevision |prediccion )?(?:de |del )?(viento\b.*)/, 'qué $1'],
  [/^(?:(?:donde|cuando|a que playa|a donde) )?(?:puedo|podre|podria|se puede|se podra|hay para|habra para|es buen dia para|merece la pena) (?:.*\b)?(?:wing(?:foil)?|navegar|kite|vela)\b(.*)/, 'qué viento hace $1'],
  [/^(?:hay|habra|hace|hara) (?:buen |mucho |algo de |suficiente )?viento\b(.*)/, 'qué viento hace $1'],

  [/^(?:va a |vamos a |ira a )?(?:soplar|sopla|soplara|hacer (?:buen )?viento|haber viento)\b(.*)/, 'qué viento hace $1'],
  [/^(?:que|cual|donde|cuando|como|a donde|en que)\b(?!.*\b(?:tengo|cita|a las)\b).*\b(?:wing(?:foil)?|navegar|soplar|sopla)\b(.*)/, 'qué viento hace $1'],
  [/^(?:como|que tal) (?:esta|va|estara|va a estar|se presenta|viene) (?:el |de )?(viento\b.*)/, 'qué $1'],

  // Correo
  [new RegExp(`^(?:alguien )?(?:me )?(?:ha|han) escrito(?: alguien)?$`), 'tengo correos nuevos'],
  [new RegExp(`^(?:mira|revisa|comprueba|consulta|abre|chequea|ver|mirar|revisar|abrir|comprobar)(?:me)? (?:si (?:tengo|hay|me ha llegado) )?(?:el |mi |mis |los |la |algun )?${MAIL}(?: nuevos?)?$`), 'tengo correos nuevos'],
  [new RegExp(`^(?:alguna novedad|novedades|algo nuevo|que hay de nuevo) en (?:el |mi )?${MAIL}$`), 'tengo correos nuevos'],

  // Agenda: preguntar
  [/^que (?:me espera|hago|haremos|hacemos|plan hay|plan tengo|tengo previsto|hay previsto)\b/, 'qué tengo'],
  [/^(que tengo|tengo algo|hay algo|tengo|hay)(?: algo)? (?:apuntad[oa]s?|programad[oa]s?|agendad[oa]s?|previst[oa]s?|puest[oa]s?)\b/, '$1'],
  [/^(?:tengo|estoy) (?:la |el )?(manana|tarde|noche|dia|semana) (?:libre|despejad[oa]|vacio|vacia)\b(.*)/, p => `estoy libre ${p(2)} ${/manana|tarde|noche/.test(fold(p(1))) ? 'por la ' + p(1) : ''}`],
  [/^(?:como|que tal) (?:se (?:me )?presenta|pinta|viene|tengo|esta|va) (?=(?:manana|hoy|el |la |esta |este |pasado))(?!(?:la|mi|esta) semana$)/, 'qué tengo '],
  [/^(?:estoy|ando|voy) (?:muy )?(?:liad[oa]|ocupad[oa]|a tope)\b/, 'estoy ocupada'],
  [/^que (?:es lo que )?(?:me )?toca\b/, 'qué tengo'],
  [/^(?:como|que tal) (?:tengo|esta|va|viene|se presenta|se me presenta) (?:la|mi|esta) semana$/, 'qué tengo esta semana'],
  [/^(?:como|que tal) (?:tengo|esta|viene|se presenta|se me presenta) (?:la|mi) semana\b/, 'qué tengo la semana'],
  [/^(?:como|que tal) (?:tengo|esta|viene|se presenta|se me presenta) (?:el |mi )?(?:dia|agenda|calendario)\b/, 'qué tengo'],
  [/^(?:tengo|hay|me queda) (?:algun |un )?(?:hueco|rato(?: libre)?|tiempo(?: libre)?)\b/, 'estoy libre'],
  [/^(?:cual|que) es lo (?:siguiente|proximo)(?: que (?:tengo|hay|me toca))?$/, 'cuál es mi próxima cita'],
  [/^(?:que (?:tengo|viene|me toca) (?:ahora|despues|luego)|y (?:ahora|despues|luego) que)$/, 'cuál es mi próxima cita'],
  [/^(cuando|a que hora) (?:me toca|tengo que|he de|hay que) (?:ir |estar |salir )?(?:a |en |para )?(.+)/, p => `${p(1)} tengo ${p(2).replace(/^l /i, '')}`],
  [/^(?:manana|hoy|el \w+|esta \w+) (?:tengo|hay) (?:algo|alguna cosa|planes|cosas)\b.*/, null, s => `qué tengo ${s.replace(/\s(?:tengo|hay)\s.*/i, '')}`],

  // Tareas: preguntar
  [new RegExp(`^(?:que|cuant[oa]s) (?:${TODO})(?: (?:pendientes?|por hacer))?(?: (?:tengo|hay|me quedan?|me faltan?))?(?: (?:pendientes?|por hacer))?$`), 'qué tareas tengo'],
  [/^(?:que|cuales|dime|lee|leeme|muestrame)?\s?(?:son )?(?:las )?(?:cosas |tareas )?(?:que )?(?:tengo|hay|me quedan?|me faltan?|quedan?|faltan?) (?:por hacer|pendientes?|sin hacer)$/, 'qué tareas tengo'],
  [/^(?:dime |lee |leeme |muestrame )?(?:que|las cosas que|todo lo que|lo que) (?:tengo|hay|me queda|me falta) (?:que|por) hacer$/, 'qué tareas tengo'],
  [/^(?:dime|lee|leeme|muestrame|abre|abreme|ver) (?:la|mi) lista(?: de (?:la compra|cosas|pendientes))?$/, 'qué tareas tengo'],
  [/^(?:que|cosas que) (?:tengo|hay) que hacer\b/, 'qué tengo'],

  [/^(?:que|cosas) (?:hay|tengo|queda|falta) (?:apuntad[oa]s? )?en (?:la|mi) lista(?: de (?:la compra|cosas|pendientes))?$/, 'qué tareas tengo'],
  [/^(?:dime |lee |leeme |muestrame |cuales son |que )?(?:(?:mis|los|las) )?pendientes(?: tengo)?$/, 'qué tareas tengo'],
  [/^(?:que|cuantas) tareas (?:me )?(?:quedan?|faltan?)(?: por hacer)?$/, 'qué tareas tengo'],

  [/^(?:que|cosas) (?:me )?(?:falta|queda) por [a-z]+(?:ar|er|ir)$/, 'qué tareas tengo'],

  // Tareas: hechas y borrar
  [new RegExp(`^(${INF} .+?) ya esta(?: (?:hech[oa]|list[oa]))?$`), 'marca la tarea $1 como hecha'],
  [new RegExp(`^ya (?:esta|estan|queda|quedan) ${PART} (.+)`), 'marca la tarea $1 como hecha'],
  [/^ya (?:compre|llame|hice|pague|recogi|envie|mande|fui a|lleve|deje|arregle|limpie|pedi|entregue|devolvi|termine|acabe) (.+)/, 'marca la tarea $1 como hecha'],
  [/^ya hice (?:lo de |la de |el de )?(.+)/, 'marca la tarea $1 como hecha'],
  [/^(?:lo de |la de )(.+?) ya(?: esta)?$/, 'marca la tarea $1 como hecha'],
  [/^(?:ya )?he (?:terminado|acabado) (?:de |con )(?!.*\b(?:bici|buce))(.+)/, 'marca la tarea $1 como hecha'],
  [/^(?:ya )?(?:esta|queda) (?:ya )?(?:hech[oa]|list[oa]|terminad[oa]) (?:ya )?(?:lo de |la de |el de |lo )?(.+)/, 'marca la tarea $1 como hecha'],
  [/^(?:lo de |la de )(.+?) (?:ya )?(?:esta|queda) (?:ya )?(?:hech[oa]|list[oa]|terminad[oa])$/, 'marca la tarea $1 como hecha'],
  [/^ya (?:he|hemos) (?!sal|buce|mont|pedale|sub|baj)[a-z]+(?:ado|ido|cho|to) (.+)/, 'marca la tarea $1 como hecha'],
  [/^(?:tacha|tachar|completa|completar)(?:me)? (?!.*\btareas?\b)(.+?)(?: de (?:la|mi) lista)?$/, 'marca la tarea $1 como hecha'],
  [/^(?:borra|quita|elimina|saca|tacha)(?:me|r|rme)? (.+?) de (?:la|mi) lista(?: de la compra)?$/, 'borra $1 de mis tareas'],

  // Tareas: añadir
  [/^(compra|paga|llama|recoge)(?:r|me)? (?!.*\ba las?\b \d)(.+)/, 'tengo que $1r $2'],
  [new RegExp(`^(?:me falta|me queda|falta|queda|debo|deberia|he de|tengo pendiente|tendria que|tengo q|toca|no olvides|no te olvides de|acuerdame|acordarme de) (${INF}\\b.*)`), 'tengo que $1'],
  [/^(?:apunta|anota|anade|pon|mete|agrega)(?:me|r|rme)? (.+?) (?:a|en) (?:la|mi) lista(?: de (?:la compra|cosas|pendientes))?$/, 'añade la tarea $1'],
  [/^(?:apunta|anota|anade|pon|mete|agrega)(?:me|r|rme)? (?:a|en) (?:la|mi) lista(?: de (?:la compra|cosas|pendientes))? (.+)/, 'añade la tarea $1'],
  [/^(?:apunta|anota|anade|pon|mete|agrega)(?:me|r|rme)? como tarea (.+)/, 'añade la tarea $1'],

  // Agenda: avisos de que algo se cae
  [new RegExp(`^(${START}[a-z0-9 ]*?) ?(?:al final |ya )?no (?:voy a poder|puedo|podre|voy|ire|tengo|hay)(?: a)?(?: ir)? (?!nada|ningun|viento)(.+)`), p => `borra ${el(p(2))} ${p(1)}`],
  [/^(?:al final )?no (?:voy|ire|vamos) (?=al? )(?!a [a-z]+(?:ar|er|ir)\b)(.+)/, p => `borra ${el(p(1))}`],
  [new RegExp(`^no hay (?!nada|ningun|correo|viento|tarea|problema|prisa|de que|manera|forma)(.+)`), 'borra $1'],
  [/^((?:el|la|mi) .+?) se (?:cancela|anula|suspende|cae)$/, 'borra $1'],
  [/^(?:no voy a poder(?: ir)?|no podre(?: ir)?|no llego|paso de(?: ir)?|olvidate de|olvida|dejame sin) (.+)/, p => `borra ${el(p(1))}`],
  [/^olvidate del (.+)/, 'borra el $1'],
  [/^(?:ya no (?:tengo|hay|voy|ire)(?: a ir)?|al final no (?:tengo|hay|voy|ire|puedo ir)(?: a ir)?|no (?:voy a ir|puedo ir|ire)|(?:me |se )?(?:han?|ha) (?:cancelado|anulado|suspendido)|se (?:cancela|anula|suspende)|desapunta(?:me)?|descarta) (.+)/, p => `borra ${el(p(1))}`],
  [/^(.+?) (?:se ha|ha sido|esta|queda) (?:cancelad[oa]|anulad[oa]|suspendid[oa])$/, 'borra $1'],

  // Agenda: cambios
  [/^((?:el|la|mi) .+?) al final (?:es|sera) (.+)/, p => `mueve ${p(1)} ${to(p(2))}`],
  [/^(?:no )?mejor (?:pon|ponme|deja|pasa|cambia|mueve)(?:me)? /, 'mueve '],
  [/^atrasa(?:me|r)? /, 'retrasa '],
  [/^(?:pospon|posponme|posponer|traslada|trasladar) /, 'mueve '],
  [/^(?:pon|ponme|poner|deja|cambia|cambiame|mueve|pasa)(?:me)? (.+?) ((?:a|al|para) .+?) (?:en vez|en lugar) de .+/, 'mueve $1 $2'],
  [/^((?:el|la|mi) .+?) (?:es|sera|pasa) ((?:a las?|al?|el|manana|pasado|para) ?.*?) (?:en vez|en lugar) de .+/, p => `mueve ${p(1)} ${to(p(2))}`],
  [/^((?:el|la|mi) .+?) (?:ahora (?:es|sera)|es ahora|pasa a ser|se pasa|se cambia|se mueve|lo han (?:pasado|cambiado|movido)|la han (?:pasado|cambiado|movido)) (.+)/, p => `mueve ${p(1)} ${to(p(2))}`],
  [/^(?:me han|han) (?:cambiado|pasado|movido) (.+?) ((?:a|al|para) .+)/, 'mueve $1 $2'],
  [new RegExp(`^(?:mueve|pon|pasa|cambia|deja)(?:me)? (.+?) (${QTY}) (?:mas tarde|despues)$`), 'retrasa $1 $2'],
  [new RegExp(`^(?:mueve|pon|pasa|cambia|deja)(?:me)? (.+?) (${QTY}) (?:antes|mas temprano|mas pronto)$`), 'adelanta $1 $2'],
  [new RegExp(`^((?:el|la|mi) .+? (?:en|de|de color|en color) (?:${COLOR}))$`), 'pon $1'],

  // Agenda: apuntar
  [new RegExp(`^((?:el|la|mi) (?!${DAY}|dia|semana|proxim)[^,]+?) es ((?:el|manana|pasado manana|hoy|a las?)\\b.+)`), 'añade $1 $2'],
  [new RegExp(`^(${START}.*?) tenemos (?!algo|algun|nada)(.+)`), 'añade $1 $2'],
  [new RegExp(`^(?:(?:me |nos )?(?:voy|vamos)|salgo|salimos) de (viaje|vacaciones|puente|excursion|fiesta)\\b(.*)`), 'añade $1 $2'],
  [/^(?:apunta|anota|anade|pon|agenda|mete|agrega)(?:me|r|rme)? (?:al|en el|a la|en la|a mi|en mi) (?:calendario|agenda)\b/, 'añade'],
  [/^(?:me han dado|me dieron|me han puesto|han dado|he cogido|he reservado|he pedido|pide|pideme|cogeme|coge) (?=.+)/, 'añade '],
  [new RegExp(`^((?:${START}.*?) )?(?:voy|vamos|ire|iremos) (?:a )?(?:ir )?(?:al (?!final)|a la |a los |a (?=[a-z]+(?:ar|er|ir)\\b))(.+)`), 'añade $1$2'],
  [new RegExp(`^(${START}.*?) (?:es|sera|hay|toca) (?:el |la |un |una )?(.+)`), 'añade $1 $2'],
  [/^he quedado\b/, 'añade quedada'],
  [/^(?:metete|metemelo|guarda(?:me)?|agendar|apuntate|anotate|incluye|busca(?:me)? un hueco|haz(?:me)? un hueco|resérvame|reservame|bloquea(?:me)?)(?: para)?\b/, 'añade'],
  [/^(?:acuerdate de|acuerdate|avisame de|avisame|que no se me olvide|que no me olvide de|no me dejes olvidar|no (?:se )?me olvide|hazme acordar de)\b/, 'recuérdame'],
];
function to(s) { return fold(s).startsWith('el ') ? 'al ' + s.slice(3) : /^(?:a |al |para )/.test(fold(s)) ? s : 'a ' + s; }

// Decide si algo que hay que hacer va a tareas: empieza por un verbo ("comprar pan") y no lleva hora.
function asTask(s, now, dated) {
  if (!new RegExp(`^${INF}\\b`).test(fold(s)) || /\btareas?\b/.test(fold(s))) return null;
  const w = takeWhen(new Text(s), now);
  return w.start != null || (!dated && (w.period || w.date)) ? null : `añade la tarea ${s}`;
}

export function natural(phrase, now = new Date()) {
  let s;
  try { s = normalize(phrase).s; } catch { return phrase; }
  const all = s, need = /^(?:.*\b)?necesito (?!que\b)/.test(fold(phrase).replace(/[¿?¡!,.]/g, ' '));
  for (let i = 0; i < 8; i++) { const r = apply(s, LEAD, ''); if (r == null || !r) break; s = r; }
  for (const [re, text, fn] of RULES) { const r = fn ? (re.test(fold(s)) ? fn(s) : null) : apply(s, re, text); if (r) s = r; }

  try {
    // "apúntame que mañana a las 5 tengo dentista" → sin "que" ni "tengo".
    let r = apply(s, new RegExp(`^(${MAKE})(?: de)? que (?:(.*?) )?(?:tengo|hay|he de|voy|vamos)(?: que)?(?: a)? (?:ir )?(.+)`), '$1 $2 $3');
    const going = r != null && /\b(?:tengo|he) (?:que|de) ir\b/.test(fold(s));
    if (r) s = going ? apply(s, new RegExp(`^(${MAKE})(?: de)? que (?:(.*?) )?(?:tengo|he) (?:que|de) (.+)`), '$1 $2 $3') || r : r;
    r = apply(s, new RegExp(`^(${MAKE})(?: de)? que (.+)`), '$1 $2');
    if (r) s = r;
    // "mañana a las 5 tengo dentista"
    r = apply(s, new RegExp(`^(${START}.*?) (?:tengo|hay)(?: que)? (?!algo\\b|algun|nada\\b|cosas\\b)(.+)`), 'añade $1 $2');
    if (r) s = r;

    // Lo que hay que hacer y no tiene hora es una tarea.
    s = apply(s, /^(tengo que |hay que )?(?:acordarme|acordarnos|no olvidarme|no olvidar) de /, 'tengo que ') || s;
    if (need && !/^(?:mover|cambiar|borrar|quitar|cancelar|anular|eliminar|pasar|aplazar|retrasar|adelantar|renombrar|poner|anadir|apuntar|crear|agendar|programar|reservar|anotar|saber|ver|leer|abrir|buscar|consultar|mirar|marcar|enviar|mandar|responder|contestar)/.test(fold(s))) s = asTask(s, now, true) || s;
    let m = /^(?:tengo|hay) que (.+)/.exec(fold(s));
    if (m) { const what = s.slice(s.length - m[1].length); s = asTask(what, now, true) || `añade ${what}`; }
    m = /^(?:recuerda(?:me)?|recordar(?:me)?) (.+)/.exec(fold(s));
    if (m) s = asTask(s.slice(s.length - m[1].length), now, true) || s;
    m = /^(?:apunta|anota|anade|pon|mete|agrega)(?:me|r|rme)? (.+)/.exec(fold(s));
    if (m) s = asTask(s.slice(s.length - m[1].length), now, false) || s;
  } catch { return all; }   // una fecha imposible: que lo explique el intérprete de siempre
  return s || phrase;
}
