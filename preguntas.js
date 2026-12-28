// Preguntas sobre las rutas en bici (Garmin) y las inmersiones (PADI). Todo se calcula en este aparato.
// askLog(frase, ahora, anterior) → { domain, ... } o null si no va de esto; answerLog(pregunta, lista) → { text, items }.
import { fold, NUMS, STOP, V_CREATE, V_DELETE, V_UPDATE } from './parser.js';
import { MONTHS, WEEK, day } from './bici-datos.js';

const nf = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' });
const n0 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' });
const span = min => { const m = Math.round(min), h = Math.floor(m / 60), r = m % 60, H = h === 1 ? '1 hora' : `${n0.format(h)} horas`; return !h ? `${m} minutos` : h >= 24 || !r ? H : `${H} y ${r} minutos`; };
const unit = u => v => `${nf.format(v)} ${u}`;
const long = d => day(d, { day: 'numeric', month: 'long', year: 'numeric' });

const BIKE = {
  km: { re: /\b(?:kilometr\w*|km|distancia|larg[oa]s?|cort[oa]s?|lejos)\b/, name: 'la distancia', fmt: unit('kilómetros'), sum: true },
  top: { re: /\bvelocidad (?:maxima|punta)|\bmaxima velocidad|\bmas rapido\b/, name: 'la velocidad máxima', fmt: unit('km por hora') },
  speed: { re: /\b(?:velocidad|rapid\w+|lent\w+|ritmo)\b/, name: 'la velocidad media', mean: 'tu velocidad media', fmt: unit('km por hora') },
  hr: { re: /\b(?:pulso|pulsaciones|frecuencia|corazon)\b/, name: 'el pulso medio', mean: 'tu pulso medio', fmt: unit('pulsaciones') },
  kcal: { re: /\bcalorias\b/, name: 'las calorías', fmt: v => `${n0.format(v)} calorías`, sum: true },
  tMin: { re: /\bfri[oa]\b/, name: 'la temperatura mínima', fmt: unit('grados'), low: true },
  tMax: { re: /\b(?:calor|calurosa|caliente|temperatura)\b/, name: 'la temperatura máxima', fmt: unit('grados') },
  high: { re: /\b(?:altitud|altura|alt[oa]s?)\b/, name: 'la altura máxima', fmt: v => `${n0.format(v)} metros de altura` },
  up: { re: /\b(?:desnivel|sub\w+|escalad\w*|dur[oa]s?|metros|ascenso)\b/, name: 'el desnivel', fmt: v => `${n0.format(v)} metros de subida`, sum: true },
  time: { re: /\b(?:horas?|minutos|tiempo|duracion|dura\w*)\b/, name: 'el tiempo', fmt: span, sum: true },
};
const DIVE = {
  depth: { re: /\b(?:profund\w+|hond\w+|metros)\b/, name: 'la profundidad máxima', fmt: unit('metros') },
  bottom: { re: /\b(?:temperatura|fri[oa]|calient\w+|calid\w+|grados)\b/, name: 'la temperatura del fondo', fmt: unit('grados') },
  sac: { re: /\bconsum\w+\b/, name: 'el consumo', mean: 'tu consumo medio', fmt: unit('litros por minuto') },
  used: { re: /\b(?:aire|bares)\b/, name: 'el aire gastado', fmt: unit('bares') },
  visM: { re: /\b(?:visibilidad)\b/, name: 'la visibilidad', fmt: unit('metros') },
  weight: { re: /\b(?:lastre|plomos?|kilos)\b/, name: 'el lastre', fmt: unit('kilos') },
  time: { re: /\b(?:horas?|minutos|tiempo|duracion|dura\w*|larg[oa]s?|cort[oa]s?)\b/, name: 'la duración', fmt: span, sum: true },
};
const clean = t => (t || '').replace(/[\p{Extended_Pictographic}\u{1f1e6}-\u{1f1ff}\ufe0f\u200d]/gu, '').replace(/\.?\s{2,}/g, ' ').trim();   // sin dibujos, que la voz los lee
const DOMAINS = {
  bike: { fields: BIKE, main: 'km', one: 'salida', many: 'salidas', title: d => clean(d.name), missing: 'Todavía no tengo tus rutas en este aparato. Pulsa el ciclista y carga el archivo de Garmin.' },
  dive: { fields: DIVE, main: 'time', one: 'inmersión', many: 'inmersiones', title: d => clean(d.title), missing: 'Todavía no tengo tus inmersiones en este aparato. Pulsa el buzo y carga el archivo.' },
};
const IS_DIVE = /\b(?:inmersion(?:es)?|buce\w*|bajo el agua|submarinismo|logbook)\b|\bmas (?:profund|hond)\w+/;
const IS_BIKE = /\b(?:bicis?|bicicletas?|rutas?|pedale\w+|ciclis\w+|salidas?|desnivel)\b|\bcuantos (?:kilometros|km)\b/;
const GROUPS = {
  year: { re: /\b(?:que|cual)(?: \w+){0,2} anos?\b/, of: d => [d.date.slice(0, 4)], say: v => v },
  month: { re: /\bque mes(?:es)?\b/, of: d => [d.date.slice(0, 7)], say: v => `${MONTHS[Number(v.slice(5)) - 1]} de ${v.slice(0, 4)}` },
  week: { re: /\bque dias?(?: de la semana)?\b/, of: d => [WEEK[new Date(d.date + 'T12:00').getDay()].toLowerCase()], say: v => v },
  country: { re: /\bque pais(?:es)?\b/, of: d => [d.country], only: 'dive' },
  center: { re: /\bque centros?\b/, of: d => [d.centerName], only: 'dive' },
  buddy: { re: /\bcon quien(?:es)?\b/, of: d => d.buddies || [], only: 'dive' },
  place: { re: /\b(?:donde|que (?:sitios?|lugar(?:es)?|zonas?))\b/, of: d => [d.zone || d.name] },
};
const SKIP = new Set(('he has hecho hice hizo hago hacer hecha fui ido estado estuve he hemos llevo llevamos salido sali buceado bucee buceo bucear inmersion inmersiones buceos bici bicis bicicleta bicicletas ruta rutas salida salidas ciclismo ' +
  'pedaleado pedalee pedaleo cuantas cuantos cuanta cual cuales mas menos mayor menor maxima maximo minima minimo media medio promedio total totales mejor peor record veces vez ultima ultimo ultimas ultimos primera primero ' +
  'metros kilometros km horas hora minutos tiempo larga largo larga corta corto profunda profundo profundidad desnivel subida subido subidos subi dura duro duracion rapida rapido lenta lento fria frio caliente calor temperatura grados alta alto altura altitud velocidad pulso ' +
  'pulsaciones calorias consumo consumido consumi aire bares visibilidad lastre plomo kilos distancia agua bajo sobre sitio sitios lugar lugares zona zonas pais paises centro centros quien quienes donde ano anos mes meses semana dias suelo soler durado duro tuvo tenia ' +
  'fue fueron era eran buceando pedaleando salgo salir salimos bucear gastado gasto gaste quemado visto vi vimos habia hubo cuando cuanto media medias llegue llegado alcanzado recorrido recorri montado monte cuentame resumen resumeme datos estadisticas logbook garmin padi oaky fecha hasta ahora ya sido mis mi han son esa ese esta en y e o fondo velocidades record ritmo reciente recientes punta ascenso duraba dura duran estar hacia hacen hace nunca alguna vez largas largos cortas cortos duras duros rapidas rapidos lentas lentos frias profundas profundos hondas honda altas mejores mayores menores peores recientemente primeras primeros lista listado todas todos').split(' '));

function number(s) { return /\d/.test(s) ? Number(s.replace(/\.(?=\d{3})/g, '').replace(',', '.')) : { cien: 100, ciento: 100, doscientos: 200, quinientos: 500, mil: 1000, 'dos mil': 2000 }[s] ?? NUMS[s]; }
const NUMBER = `(\\d+(?:[.,]\\d+)?|dos mil|mil|cien|ciento|doscientos|quinientos|${Object.keys(NUMS).sort((a, b) => b.length - a.length).join('|')})`;
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Saca del texto las fechas: devuelve { from, to, say } o null.
function period(t, now) {
  const y = now.getFullYear(), take = re => { const m = re.exec(t.f); if (m) t.f = t.f.replace(m[0], ' ').replace(/\s+/g, ' ').trim(); return m; };
  const year = (n, say = `en ${n}`) => ({ from: `${n}-01-01`, to: `${n}-12-31`, say });
  const month = (n, m) => ({ from: iso(new Date(n, m, 1)), to: iso(new Date(n, m + 1, 0)), say: `en ${MONTHS[m]} de ${n}` });
  let m;
  if ((m = take(new RegExp(`\\b(?:en |de |del )?(?:el )?(?:mes de )?(${MONTHS.join('|')}|setiembre)(?: (?:de |del )?(?:(20\\d\\d)|(este ano)|(ano pasado)))?\\b`)))) {
    const k = m[1] === 'setiembre' ? 8 : MONTHS.indexOf(m[1]);
    return month(m[2] ? Number(m[2]) : m[3] ? y : m[4] ? y - 1 : k > now.getMonth() ? y - 1 : y, k);
  }
  if ((m = take(/\b(?:entre|desde|de) (?:el )?(20\d\d) (?:y|a|hasta) (?:el )?(20\d\d)\b/))) return { from: `${m[1]}-01-01`, to: `${m[2]}-12-31`, say: `entre ${m[1]} y ${m[2]}` };
  if ((m = take(/\bdesde (?:el )?(?:ano )?(20\d\d)\b/))) return { from: `${m[1]}-01-01`, to: '9999', say: `desde ${m[1]}` };
  if ((m = take(/\b(?:en |de |del )?(?:el )?(?:ano )?(20\d\d)\b/))) return year(m[1]);
  if (take(/\b(?:en |de |del )?este ano\b/)) return year(y, 'este año');
  if (take(/\b(?:en |de |del )?(?:el )?ano pasado\b/)) return year(y - 1, 'el año pasado');
  if (take(/\b(?:en |de |del )?este mes\b/)) return { ...month(y, now.getMonth()), say: 'este mes' };
  if (take(/\b(?:en |de |del )?(?:el )?mes pasado\b/)) return { ...month(y, now.getMonth() - 1), say: 'el mes pasado' };
  const back = n => iso(new Date(y, now.getMonth(), now.getDate() - n));
  const monday = (now.getDay() + 6) % 7;
  if (take(/\b(?:en |de )?esta semana\b/)) return { from: back(monday), to: '9999', say: 'esta semana' };
  if (take(/\b(?:en |de )?la semana pasada\b/)) return { from: back(monday + 7), to: back(monday + 1), say: 'la semana pasada' };
  if ((m = take(new RegExp(`\\b(?:en |de )?l[oa]s ultim[oa]s ${NUMBER} (dias|semanas|meses|anos)\\b`)))) {
    const n = number(m[1]), from = m[2] === 'dias' ? back(n) : m[2] === 'semanas' ? back(7 * n) : m[2] === 'meses' ? iso(new Date(y, now.getMonth() - n, now.getDate())) : iso(new Date(y - n, now.getMonth(), now.getDate()));
    return { from, to: '9999', say: `en ${m[2] === 'semanas' ? 'las últimas' : 'los últimos'} ${n} ${m[2] === 'dias' ? 'días' : m[2] === 'anos' ? 'años' : m[2]}` };
  }
  return null;
}

// "las últimas 10 rutas", "las 5 inmersiones más profundas", "mis tres primeras salidas"
const MANY = '(?:ultim[oa]s|recientes|primer[oa]s|mejores|rutas|salidas|inmersiones|buceos)';
const COUNTED = new RegExp(`\\b(?:(ultim[oa]s|primer[oa]s|mejores) ${NUMBER}|${NUMBER}(?= (?:mis )?${MANY}))\\b`);

export function askLog(phrase, now = new Date(), last = null) {
  let f = fold(phrase).replace(/[¿?¡!;:"«»]|[.,](?!\d)/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:(?:oye|oaky|dime|dame|di|por favor|a ver|sabes|puedes|podrias|me puedes|me podrias|quiero|quisiera|me gustaria|ver|saber|decir(?:me)?|dar(?:me)?|leer(?:me)?|lee(?:me)?|muestra(?:me)?|mostrar(?:me)?|ensena(?:me)?|ensename|ensenar(?:me)?|cuales (?:son|fueron|han sido)|haz(?:me)? una lista (?:de|con)|(?:una |la )?lista de|pon(?:me)?(?= (?:l[oa]s |mis )?(?:\w+ )?ultim)) )+/, '').replace(/ por favor$/, '');
  const follow = last && /^y /.test(f);
  if (V_CREATE.test(f) || V_DELETE.test(f) || V_UPDATE.test(f)) return null;
  const domain = IS_DIVE.test(f) ? 'dive' : IS_BIKE.test(f) ? 'bike' : follow ? last.domain : null;
  if (!domain) return null;
  // "qué rutas tengo mañana" o "cuándo tengo bici" son del calendario.
  if (/^(?:cuando|a que hora) (?:tengo|es|son)\b/.test(f) || /\b(?:hoy|manana|pasado manana|que viene|proxim[oa]s?)\b/.test(f)) return null;
  if (!follow && !/^(?:que|cual|cuales|cuant[oa]s?|cuando|donde|con quien|quien|a que|en que|he|cuentame|resum\w+|como|mi|mis|la|las|los|el|cuanto|ultim[oa]s|primer[oa]s|todas)\b/.test(f) && !COUNTED.test(f)) return null;

  const t = { f }, D = DOMAINS[domain], q = { domain, when: period(t, now), limits: [], words: [], type: '' };
  // "de más de 30 metros"
  for (let m; (m = new RegExp(`\\b(?:de |a |con |por )?(mas|menos|debajo|encima) de ${NUMBER} (kilometros|km|metros|horas?|minutos|grados)(?: de (?:desnivel|subida|profundidad|distancia))?\\b`).exec(t.f));) {
    const u = m[3], v = number(m[2]) * (/^hora/.test(u) ? 60 : 1), k = /^k/.test(u) ? 'km' : u === 'metros' ? (domain === 'dive' ? 'depth' : 'up') : u === 'grados' ? (domain === 'dive' ? 'bottom' : 'tMax') : 'time';
    if (D.fields[k]) q.limits.push({ k, min: /mas|encima|debajo/.test(m[1]) && !(m[1] === 'debajo' && k !== 'depth'), v, say: `de ${m[1] === 'menos' ? 'menos' : 'más'} de ${m[2]} ${u.replace('kilometros', 'kilómetros')}` });
    t.f = t.f.replace(m[0], ' ').replace(/\s+/g, ' ').trim();
  }
  if (domain === 'bike') { const m = /\b(?:de |por |en )?(montana|carretera|gravel)\b/.exec(t.f); if (m) { q.type = { montana: 'Montaña', carretera: 'Carretera', gravel: 'Gravel' }[m[1]]; t.f = t.f.replace(m[0], ' ').replace(/\s+/g, ' ').trim(); } }

  const counted = COUNTED.exec(t.f), n = counted ? Math.max(1, Math.min(50, Math.round(number(counted[2] || counted[3])))) : 5;
  if (counted) t.f = t.f.replace(counted[0], counted[1] || ' ').replace(/\s+/g, ' ').trim();
  const plural = counted || /\b(?:rutas|salidas|inmersiones|buceos) (?:mas|menos)\b|\bmejores\b/.test(t.f);
  if (/\b(?:ultim[oa]s|recientes|primer[oa]s)\b/.test(t.f)) q.pick = { n, first: /\bprimer[oa]s\b/.test(t.f) };

  const g = t.f, field = Object.entries(D.fields).find(([, x]) => x.re.test(g))?.[0];
  const group = Object.entries(GROUPS).find(([, x]) => x.re.test(g) && (!x.only || x.only === domain))?.[0];
  const top = /\b(?:mas|mayor|maxim[oa]|record|mejor(?:es)?)\b/.test(g), low = /\b(?:menos|menor|minim[oa]|cort[oa]s?|lent[oa]s?|poco|mas fri[oa]s?|mas facil)\b/.test(g);
  q.field = field || null;
  if (group && top) Object.assign(q, { op: 'top', group });
  else if (q.pick && !/^cuant/.test(g) && !top && !low && !/\b(?:media|promedio)\b/.test(g)) q.op = 'recent';
  else if (group && !/^cuant/.test(g)) Object.assign(q, { op: 'list', group });
  else if (/^(?:en )?que (?:inmersion|ruta|salida)(?:es|s)?\b/.test(g) && !top && !low) q.op = 'which';
  else if (/\bultim[oa]\b|\breciente\b/.test(g)) q.op = 'last';
  else if (/\bprimer[oa]?\b/.test(g)) q.op = 'first';
  else if (/^cuant[oa]s? (?:inmersion|ruta|salida|veces|buceo|dia)/.test(g)) q.op = 'count';
  else if (/\b(?:media|medio|promedio|suelo)\b/.test(g) && field) q.op = 'avg';
  else if ((top || low) && !/^cuant[oa]s? (?!dur|consum)/.test(g)) { q.op = low ? 'min' : 'max'; if (/\bcort[oa]s?\b/.test(g)) q.field = domain === 'bike' ? 'km' : 'time'; q.field ||= domain === 'bike' ? 'km' : 'depth'; }
  else if (/^(?:l[oa]s |mis |todas )/.test(g) && !field) q.op = 'which';
  else if (/^cuando\b/.test(g)) q.op = 'last';
  else if (/^cuant/.test(g)) { q.field ||= D.main; q.op = D.fields[q.field].sum ? 'sum' : 'avg'; }
  else q.op = field ? 'avg' : 'summary';

  if (plural && (q.op === 'max' || q.op === 'min')) q.n = n;

  q.with = domain === 'dive' && /\bcon (?!quien)/.test(g);   // `"con Ana"` es la compañera, no una palabra cualquiera
  q.words = g.split(' ').filter(w => w.length > 2 && !/^\d/.test(w) && !STOP.has(w) && !SKIP.has(w));
  // "¿y en 2024?" conserva la pregunta anterior y cambia solo lo que se dice ahora.
  if (follow && !q.pick && !/^y (?:cual|cuant|cuando|donde|con quien)/.test(f) && domain === last.domain) {
    return { ...last, when: q.when || last.when, type: q.type || last.type, words: q.words.length ? q.words : last.words, limits: q.limits.length ? q.limits : last.limits };
  }
  return q;
}

export function answerLog(q, all) {
  const D = DOMAINS[q.domain];
  if (!all || !all.length) return { text: D.missing, items: [] };
  const list = all.map(d => (q.domain === 'dive' && d.sac === undefined ? { ...d, used: d.start != null && d.end != null ? d.start - d.end : null } : d)).map(d => (q.domain === 'dive' ? { ...d, sac: d.used && d.cylL && d.time ? d.used * d.cylL / d.time / (1 + d.depth / 10) : null } : d));
  const text = d => fold([d.title, d.site, d.zone, d.country, d.place, d.center, d.centerName, d.buddy, (d.buddies || []).join(' '), d.note, d.suit, d.entry].filter(Boolean).join(' '));
  const people = new Set(q.with ? list.flatMap(d => (d.buddies || []).map(fold)) : []);
  const order = d => d.date + (d.clock || '') + String(d.n ?? '').padStart(5, '0');
  let found = list.filter(d => (!q.when || (d.date >= q.when.from && d.date <= q.when.to)) && (!q.type || d.type === q.type)
    && q.limits.every(l => d[l.k] != null && (l.min ? d[l.k] > l.v : d[l.k] < l.v)) && q.words.every(w => { if (q.with && people.has(w)) return (d.buddies || []).some(b => fold(b) === w); const s = text(d); return s.includes(w) || (w.length > 4 && s.includes(w.replace(/e?s$/, ''))); }));
  if (q.pick) found = found.sort((a, b) => order(a).localeCompare(order(b)) * (q.pick.first ? 1 : -1)).slice(0, q.pick.n);
  const scope = [q.type && `de ${q.type.toLowerCase()}`, ...q.limits.map(l => l.say), q.words.length && `con «${q.words.join(' ')}»`, q.when?.say, q.pick && q.op !== 'recent' && `en las ${q.pick.first ? 'primeras' : 'últimas'} ${found.length} ${D.many}`].filter(Boolean).join(' '), s = scope ? ' ' + scope : '';
  const count = n => `${n0.format(n)} ${n === 1 ? D.one : D.many}`;
  if (!found.length) return { text: `No encuentro ninguna ${D.one}${s}.`, items: [] };
  const F = D.fields[q.field], have = F ? found.filter(d => d[q.field] != null) : [], total = (l, k) => l.reduce((a, d) => a + (d[k] || 0), 0);
  const tell = d => `${D.title(d) || 'sin nombre'}, el ${long(d.date)}`;
  const facts = d => (q.domain === 'bike' ? [BIKE.km.fmt(d.km), d.up != null && BIKE.up.fmt(d.up), span(d.time)] : [`${nf.format(d.depth)} metros`, span(d.time), d.zone && `en ${d.zone}`]).filter(Boolean).join(', ');
  const up = x => x[0].toUpperCase() + x.slice(1);
  if (F && !have.length && !/count|list|top|summary/.test(q.op)) return { text: `No tengo apuntado ${F.name}${s ? ` en las ${D.many}${s}` : ''}.`, items: [] };

  // En una lista se dice lo justo de cada una; el resto está en la pantalla.
  const brief = (l, k) => l.map(d => `${D.title(d) || 'sin nombre'}, el ${long(d.date)}, ${D.fields[k].fmt(d[k])}`).join('; ');
  switch (q.op) {
    case 'recent': return { text: found.length === 1 ? `La ${q.pick.first ? 'primera' : 'última'} ${D.one}${s}: ${tell(found[0])}: ${facts(found[0])}.` : `Tus ${q.pick.first ? 'primeras' : 'últimas'} ${count(found.length)}${s}: ${brief(found, q.domain === 'bike' ? 'km' : 'depth')}.`, items: found };
    case 'count': return { text: `Has hecho ${count(found.length)}${s}.`, items: [] };
    case 'sum': return { text: `${up(F.fmt(total(found, q.field)))}${s}, en ${count(found.length)}.`, items: [] };
    case 'avg': {
      // La velocidad media de varias salidas es la distancia total entre el tiempo total.
      const mean = q.field === 'speed' ? total(have, 'km') / (total(have, 'time') / 60) : total(have, q.field) / have.length;
      return { text: `De media, ${F.mean || F.name}${s} es de ${F.fmt(mean)}${have.length < found.length ? `, con datos de ${count(have.length)}` : ''}.`, items: [] };
    }
    case 'which': {
      const some = [...found].sort((a, b) => b.date.localeCompare(a.date));
      return { text: `En ${count(found.length)}${s}: ${some.slice(0, 3).map(tell).join('; ')}${some.length > 3 ? `; y ${some.length - 3} más` : ''}.`, items: some.slice(0, 50) };
    }
    case 'max': case 'min': {
      const dir = q.op === 'max' ? -1 : 1, usable = q.op === 'min' && q.domain === 'bike' ? have.filter(d => d[q.field] > 0 && d.km >= 3) : have, d = [...(usable.length ? usable : have)].sort((a, b) => (a[q.field] - b[q.field]) * dir);
      if (q.n > 1 && d.length > 1) { const l = d.slice(0, q.n); return { text: `${count(l.length)}, de ${q.op === 'max' ? 'más a menos' : 'menos a más'}, por ${F.name.replace(/^el |^la |^las /, '')}${s}: ${brief(l, q.field)}.`, items: l }; }
      return { text: `${up(F.fmt(d[0][q.field]))}${s}: ${tell(d[0])}.`, items: [d[0]] };
    }
    case 'last': case 'first': {
      const sorted = [...found].sort((a, b) => (a.date + (a.clock || '') + String(a.n).padStart(5, '0')).localeCompare(b.date + (b.clock || '') + String(b.n).padStart(5, '0'))), end = q.op === 'last' ? sorted.at(-1) : sorted[0];
      // "cuándo subí": si ese día hubo subida y bajada por separado, la de más desnivel.
      const d = q.field === 'up' ? sorted.filter(x => x.date === end.date).sort((x, y) => (y.up || 0) - (x.up || 0))[0] : end;
      return { text: `La ${q.op === 'last' ? 'última' : 'primera'}${s} fue ${tell(d)}: ${facts(d)}.`, items: [d] };
    }
    case 'top': case 'list': {
      const G = GROUPS[q.group], map = new Map(), k = F?.sum ? q.field : null;
      for (const d of found) for (const v of G.of(d).filter(Boolean)) { const e = map.get(v) || { n: 0, v: 0 }; e.n++; e.v += k ? d[k] || 0 : 1; map.set(v, e); }
      const best = [...map].sort((a, b) => b[1].v - a[1].v || b[1].n - a[1].n), name = v => (G.say ? G.say(v) : v), amount = e => (k ? `${F.fmt(e.v)} en ${count(e.n)}` : count(e.n));
      if (!best.length) return { text: `No tengo ese dato en las ${D.many}${s}.`, items: [] };
      if (q.op === 'top') return { text: `${up(name(best[0][0]))}, con ${amount(best[0][1])}${s}.${best[1] ? ` Después, ${name(best[1][0])}, con ${k ? F.fmt(best[1][1].v) : n0.format(best[1][1].n)}.` : ''}`, items: [] };
      return { text: `${up(best.slice(0, 6).map(([v, e]) => `${name(v)}, ${k ? F.fmt(e.v) : e.n}`).join('; '))}${best.length > 6 ? `, y ${best.length - 6} más` : ''}${s ? `, ${scope}` : ''}.`, items: [] };
    }
    default: return { text: q.domain === 'bike' ? `${up(count(found.length))}${s}: ${BIKE.km.fmt(total(found, 'km'))}, ${BIKE.up.fmt(total(found, 'up'))} y ${span(total(found, 'time'))}.`
      : `${up(count(found.length))}${s}: ${span(total(found, 'time'))} bajo el agua y un máximo de ${nf.format(Math.max(...found.map(d => d.depth)))} metros.`, items: [] };
  }
}
export const logTitle = (domain, d) => DOMAINS[domain].title(d);
export const logFacts = (domain, d) => (domain === 'bike' ? [`${nf.format(d.km)} km`, d.up != null && `${n0.format(d.up)} m`, span(d.time)] : [`${nf.format(d.depth)} m`, span(d.time), d.zone]).filter(Boolean).join(' · ');
