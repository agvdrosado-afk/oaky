import { COLORS, Text, takeWhen, joinSpeech, interpret, filterEvents, matchesTime, reschedule, fold, addDays, midnight } from './parser.js';
import { GoogleCalendar, DemoCalendar, AuthNeeded } from './calendar.js';
import { GoogleTasks, DemoTasks } from './tareas.js';
import { natural } from './natural.js';
import { interpretTask, ordinal, taskWords, DONE } from './parser-tareas.js';
import { interpretMail } from './parser-correo.js';
import { OutlookMail, DemoMail, mailReturnUrl, spokenBody } from './correo.js';
import { interpretWhats, special, contacts, saveContact, dropContact, dropAll, remember, remembered, importCards, onContacts, findContacts, showPhone, chatUrl, webUrl } from './whatsapp.js';
import { loadStation, latest, latestText, stats, reportText } from './estacion.js';
import { setupWind, allSpots, pastHours, windMessage } from './viento.js';
import { interpretWing } from './parser-wing.js';
import { days as wingDays, saveDay, saveSpot, sameDay, dropDay, findSpot, searchSpot, realWind, lessons, describeDay } from './aprender.js';
import { read as readRides } from './bici-datos.js';
import { laptop, garminStatus, garminConnect, garminSync, garminForget, garminText, driveOn, driveReady, driveSync, wingSync, contactSync, spokenList } from './sincro.js';
import { pick as isFoil } from './wingfoil-datos.js';
import { askLog, answerLog, logTitle, logFacts } from './preguntas.js';
import { crearOaky } from './oaky.js';

const $ = id => document.getElementById(id);
const demo = new URLSearchParams(location.search).has('demo');
let clientId = localStorage.getItem('clientId') || '';
let cal = demo ? new DemoCalendar() : clientId ? new GoogleCalendar(clientId) : null;
let tasks = demo ? new DemoTasks() : cal ? new GoogleTasks(cal) : null;
let mailId = localStorage.getItem('mailId') || '';
let mail = demo ? new DemoMail() : mailId ? new OutlookMail(mailId) : null;
let pending = null;      // { run } a la espera de un sí o un no
let choices = null;      // { events, pick } a la espera de elegir un evento, { mails, at, del } con los correos en pantalla o { tasks, act } con las tareas (act: lo que se hará con la elegida)
let retry = null;        // orden que se repite tras conectar
let busy = false;
let voice = null;        // frase que se está diciendo en voz alta
let doneUntil = 0;       // hasta cuándo celebra Oaky un cambio hecho

const oaky = crearOaky($('mic'));
function mood() {
  oaky.estado(rec ? 'escucha' : busy ? 'piensa' : Date.now() < doneUntil ? 'hecho' : voice ? 'habla' : pending || choices?.events || choices?.del || choices?.act ? 'pregunta' : 'reposo', !!voice && !rec);
}

// ---------- Textos ----------
const dayFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const timeFmt = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' });
const same = (a, b) => midnight(a).getTime() === midnight(b).getTime();

function dayName(d) {
  const now = new Date();
  const base = dayFmt.format(d) + (d.getFullYear() !== now.getFullYear() ? ' de ' + d.getFullYear() : '');
  if (same(d, now)) return 'hoy, ' + base;
  if (same(d, addDays(now, 1))) return 'mañana, ' + base;
  return 'el ' + base;
}
function hours(e) {
  if (e.allDay) return 'todo el día';
  return `de ${timeFmt.format(e.start)} a ${timeFmt.format(e.end)}${same(e.start, e.end) ? '' : ' del día siguiente'}`;
}
function describe(e) {
  const last = addDays(e.end, -1);
  if (e.allDay && last > e.start) return `desde ${dayName(e.start)}, hasta ${dayName(last)}, todo el día`;
  return `${dayName(e.start)}, ${hours(e)}`;
}

// ---------- Voz ----------
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;          // escucha en curso: { finish(), cancel() }

// Cuánto silencio espera Oaky antes de dar la frase por terminada (milisegundos).
const PAUSE = 2500;
const PAUSE_ANSWER = 900;   // tras un simple "sí" o "no"
const NO_VOICE = 8000;      // si no se dice nada

function listen() {
  if (!Recognition) return say('Este navegador no reconoce la voz. Usa Microsoft Edge en el ordenador o Chrome en el móvil, o escribe la orden.');
  if (rec) { rec.finish(); return; }
  quiet();
  const engine = new Recognition();
  engine.lang = 'es-ES';
  engine.interimResults = true;
  engine.continuous = true;
  let before = '';       // lo dicho antes de que el navegador cortara y se reanudara
  let text = '';
  let failure = '';
  let over = false;
  let timer;
  const all = () => `${before} ${text}`.replace(/\s+/g, ' ').trim();
  const wait = ms => { clearTimeout(timer); timer = setTimeout(() => session.finish(), ms); };
  const close = use => {
    if (rec !== session) return;
    rec = null;
    over = true;
    clearTimeout(timer);
    mood();
    showHint();
    if (!use) return;
    if (failure) say(failure);
    else if (all()) handle(all());
  };
  const session = {
    finish() {
      if (over) return;
      over = true;
      engine.stop();
      // Normalmente cierra onend; esto evita quedarse escuchando si no llega.
      clearTimeout(timer);
      timer = setTimeout(() => close(true), 1500);
    },
    cancel() { close(false); engine.abort(); },
  };
  engine.onresult = ev => {
    if (rec !== session) return;
    micAllowed = true;
    text = joinSpeech([...ev.results].map(r => r[0].transcript));
    $('text').value = all();
    if (over) return;
    const f = plain(all());
    wait(pending && (YES.test(f) || NO.test(f)) ? PAUSE_ANSWER : ONLY_SILENCE.test(f) ? 500 : PAUSE);
  };
  engine.onerror = ev => {
    failure = {
      'not-allowed': 'No tengo permiso para usar el micrófono. Actívalo en el icono junto a la dirección de la página.',
      'audio-capture': 'No encuentro ningún micrófono.',
      network: 'El reconocimiento de voz necesita conexión a internet.',
    }[ev.error] || '';
  };
  engine.onend = () => {
    if (over || failure) return close(true);
    // El navegador ha cortado antes de tiempo: se sigue escuchando.
    before = all();
    text = '';
    setTimeout(() => {
      if (over) return;
      try { engine.start(); } catch { close(true); }
    }, 100);
  };
  rec = session;
  mood();
  $('hint').classList.add('on');
  $('hint').textContent = 'Te escucho… Púlsame si ya has terminado';
  wait(NO_VOICE);
  // El navegador solo admite una escucha a la vez: se espera a que se cierre la de "silencio".
  guardClosed.then(() => { if (rec === session && !over) try { engine.start(); } catch { close(true); } });
}

// ---------- "Silencio" ----------
// Mientras Oaky habla, una segunda escucha espera solo esa palabra.
const SILENCE = /\b(?:silencio|callate|calla)\b/;
const ONLY_SILENCE = /^(?:oaky )?(?:silencio|callate|calla)(?: (?:oaky|por favor))?$/;
let micAllowed = false;
navigator.permissions?.query({ name: 'microphone' }).then(p => {
  micAllowed = p.state === 'granted';
  p.onchange = () => { micAllowed = p.state === 'granted'; };
}).catch(() => {});
let guard = null;
let lastTalk = null;     // última frase enviada a la voz, haya empezado o no
let guardClosed = Promise.resolve();
function showHint() {
  if (rec) return;
  $('hint').classList.remove('on');
  $('hint').textContent = guard ? 'Di «silencio» o toca la pantalla' : 'Pulsa y habla';
}
function startGuard(spoken) {
  // Sin permiso no se pregunta aquí; y si el propio texto dice "silencio", Oaky se callaría a sí mismo.
  if (!Recognition || !micAllowed || !$('hush').checked || SILENCE.test(plain(spoken))) return;
  stopGuard();
  const g = guard = { engine: null, quick: 0 };
  const open = () => {
    if (guard !== g) return;
    const engine = g.engine = new Recognition();
    engine.lang = 'es-ES';
    engine.interimResults = true;
    engine.continuous = true;
    const began = Date.now();
    let closed;
    guardClosed = new Promise(r => { closed = r; });
    engine.onresult = ev => { if (guard === g && [...ev.results].some(r => SILENCE.test(plain(r[0].transcript)))) quiet(); };
    engine.onerror = ev => { if (/not-allowed|audio-capture|service-not-allowed|network/.test(ev.error)) g.quick = 9; };
    engine.onend = () => {
      closed();
      if (guard !== g) return;
      g.quick = Date.now() - began < 700 ? g.quick + 1 : g.quick;
      if (g.quick > 4) { guard = null; showHint(); } else setTimeout(open, 150);
    };
    try { engine.start(); } catch { closed(); guard = null; showHint(); }
  };
  guardClosed.then(open);
  showHint();
}
function stopGuard() {
  const g = guard;
  if (!g) return;
  guard = null;
  if (g.engine) {
    const closed = guardClosed;
    guardClosed = Promise.race([closed, new Promise(r => setTimeout(r, 600))]);   // por si el navegador no avisa del cierre
    g.engine.abort();
  }
  showHint();
}
// Deja de hablar al momento, sin decir ni cambiar nada más.
function quiet() {
  if (lastTalk) lastTalk.off = true;
  voice = null;
  stopGuard();
  // En Android, cancelar sin nada que cancelar puede hacer que se pierda la frase siguiente.
  if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
  mood();
}
// Voces de mejor a peor: naturales de España, otras de España, naturales de otros países.
const langOf = v => v.lang.replace('_', '-');   // Android escribe es_ES
const PREFERRED = ['Ximena', 'Elvira', 'Álvaro'];
function voices() {
  const natural = v => /natural/i.test(v.name);
  const score = v => {
    const i = PREFERRED.findIndex(n => v.name.includes(n));
    return (langOf(v) === 'es-ES' ? 0 : 100) + (natural(v) ? 0 : 50) + (i < 0 ? 10 : i);
  };
  return speechSynthesis.getVoices()
    .filter(v => langOf(v) === 'es-ES' || (v.lang.startsWith('es') && natural(v)))
    .sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name));
}
function currentVoice() {
  const all = voices();
  return all.find(v => v.name === localStorage.getItem('voice')) || all[0];
}
function fillVoices() {
  const country = new Intl.DisplayNames('es', { type: 'region' });
  const current = currentVoice();
  $('voice').replaceChildren(...voices().map(v => {
    const name = v.name.replace(/^Microsoft /, '').replace(/ Online.*| - .*/, '');
    const label = name + ' (' + country.of(v.lang.slice(-2)) + (/^Microsoft (?!.*natural)/i.test(v.name) ? ', básica)' : ')');
    return new Option(label, v.name, false, v === current);
  }));
  $('voice').disabled = !current;
}

function say(message, then, spoken = message) {
  if (rec) rec.cancel();   // para que Oaky no se oiga a sí mismo
  $('answer').textContent = message;
  mood();
  if (!$('speak').checked || !window.speechSynthesis) return;
  quiet();
  const chosen = currentVoice();
  // Las respuestas largas se dicen por trozos: algunos navegadores se callan a mitad de un texto largo.
  const parts = spoken.length > 250 ? spoken.match(/.{1,200}[.!?…](?=\s|$)|.{1,200}(?:\s|$)|\S+/gs) : [spoken];
  const talk = { parts: [] };   // guarda los trozos para que el navegador no los descarte antes de decirlos
  lastTalk = talk;
  const begin = () => {
    if (talk.off || talk.done || voice === talk) return;
    voice = talk;
    startGuard(spoken);
    mood();
  };
  const finish = ok => {
    if (talk.off || talk.done) return;
    talk.done = true;
    if (voice === talk) { voice = null; stopGuard(); mood(); }
    if (ok && then) then();
  };
  parts.forEach((part, n) => {
    const u = new SpeechSynthesisUtterance(part);
    u.lang = 'es-ES';
    if (chosen) { u.voice = chosen; u.lang = langOf(chosen); }
    u.rate = 0.95;
    u.onstart = begin;
    u.onerror = () => finish(false);
    if (n === parts.length - 1) u.onend = () => finish(true);
    talk.parts.push(u);
    speechSynthesis.speak(u);
  });
  // Algunos móviles no avisan de cuándo empieza o termina la voz: se comprueba también aquí.
  let idle = 0;
  const watch = setInterval(() => {
    if (talk.off || talk.done) return clearInterval(watch);
    if (speechSynthesis.speaking || speechSynthesis.pending) { idle = 0; begin(); } else if (++idle >= 4) finish(voice === talk);
  }, 250);
}

// ---------- Pantalla ----------
function card(e, onPick) {
  const el = document.createElement(onPick ? 'button' : 'div');
  el.className = 'event';
  const t = document.createElement('strong');
  t.textContent = e.title;
  const d = document.createElement('span');
  d.textContent = describe(e);
  const color = COLORS[e.color];
  if (color) {
    el.style.setProperty('--event', color.hex);
    d.textContent += ' · ' + color.name;
  }
  el.append(t, d);
  if (onPick) el.onclick = onPick;
  return el;
}
function reset() {
  pending = null;
  choices = null;
  $('list').replaceChildren();
  $('confirm').hidden = true;
}
// preview: un evento, o las tarjetas ya hechas. extra: { after, isMail }.
function ask(message, preview, run, extra) {
  reset();
  pending = { run, message, phrase: lastPhrase, ...extra };
  $('list').replaceChildren(...(Array.isArray(preview) ? preview : [card(preview)]));
  $('confirm').hidden = false;
  const p = pending;
  say(message + ' ¿Lo confirmo?', () => { if (pending === p && !rec && !busy) listen(); });
}

// ---------- Órdenes ----------
const YES = /^(?:(?:si|vale|ok|okay|confirma|confirmar|confirmo|confirmado|correcto|adelante|claro|hazlo|perfecto|de acuerdo)\s*)+$/;
const NO = /^(?:(?:no|cancela|cancelar|olvidalo|dejalo|nada|para)\s*)+$/;
const FOIL_OPEN = /^(?:(?:abre|abreme|abrir|muestra|muestrame|ensename|ver|quiero ver|mira) )?(?:(?:mis?|las?|el) )*(?:sesiones (?:de |del |con )?(?:wing ?foil|wing|foil)|wing ?foil)$/;
const FOIL_SYNC = /^(?:actualiza|sincroniza)(?:r|me)? (?:(?:mis?|las?|el) )*(?:sesiones (?:de |del |con )?)?(?:wing ?foil|wing|foil)$/;
const plain = s => fold(s).replace(/[.,;!?¡¿]/g, ' ').replace(/\s+/g, ' ').trim();
const ORDER = [/\b(?:1|uno|una|primer[oa]?)\b/, /\b(?:2|dos|segund[oa])\b/, /\b(?:3|tres|tercer[oa]?)\b/, /\b(?:4|cuatro|cuart[oa])\b/, /\b(?:5|cinco|quint[oa])\b/];

async function handle(heard) {
  let phrase = heard, f = plain(heard);
  if (ONLY_SILENCE.test(f)) { quiet(); $('text').value = ''; return; }
  if (busy || !f) return;
  $('text').value = phrase;
  if (pending && YES.test(f)) return confirmPending();
  if ((pending || choices?.events || choices?.del || choices?.act || choices?.draft) && NO.test(f)) { if (pending) misheard(pending.phrase, pending.message); reset(); return say('De acuerdo, no hago nada.'); }
  if (choices?.draft && YES.test(f)) return say('Pulsa el botón verde, «Abrir WhatsApp», y después Enviar. El navegador no me deja abrirlo sin que lo toques tú.');
  if (choices?.mails) {
    const gone = pickDelete(f);
    if (gone) return gone.length ? proposeTrash(gone) : say('¿Cuál borro? Di «borra el primero», por ejemplo.');
    const m = pickMail(f);
    if (m) return choices.del ? proposeTrash([m]) : openMail(m);
    if (/\b(?:siguiente|anterior)(?: correo| mensaje)?$/.test(f) && !/\b(?:cita|evento|reunion)\b/.test(f)) return say('No hay más correos en esta lista.');
  }
  if (choices?.events && f.split(' ').length <= 3) {
    const i = ORDER.findIndex(r => r.test(f));
    if (i >= 0 && choices.events[i]) return choices.pick(choices.events[i]);
  }
  // A partir de aquí se trabaja con la frase traducida a una orden conocida.
  lastPhrase = heard;
  const picked = choices?.tasks && pickTask(f);
  if (picked) return proposeTask(picked.task, choices.tasks, picked.act);
  // El cuaderno de sesiones del calendario; "mis días de wing" es lo que Oaky aprende del viento.
  if (FOIL_OPEN.test(f)) { reset(); return openLogbook('foils'); }
  if (FOIL_SYNC.test(f)) { reset(); return guarded(async () => say(await updateFoil()), () => handle(heard)); }
  // Días de wing ya navegados: "hoy en Rules se ha navegado con 5,5 de 1 a 4".
  const wing = interpretWing(heard, new Date(), allSpots());
  if (wing) { reset(); return wing.type === 'error' ? notUnderstood(wing.message) : guarded(() => runWing(wing), () => handle(heard)); }
  // Mensajes de WhatsApp. Con un correo en pantalla, "responde a…" se refiere al correo.
  const wa = !(choices?.mails && /^(?:responde|contesta)/.test(f) && !/what|wasa|guasa/.test(f)) && interpretWhats(heard);
  if (wa) { reset(); return guarded(() => runWhats(wa), () => handle(heard)); }
  phrase = natural(heard);
  f = plain(phrase);
  const chat = smallTalk(f);
  if (chat) { reset(); return say(chat); }
  const book = /^(?:(?:abre|abreme|muestra|muestrame|ensename|ver|quiero ver|mira) )?(?:(?:mis?|las?|el) )*(?:(inmersiones|inmersion|logbook|diario de buceo)|(?:rutas|salidas|sesiones|entrenamientos)(?: (?:en|de|con) (?:la )?(?:bici|bicicleta))?|bici|bicicleta|ciclismo)$/.exec(f);
  if (book) { reset(); return openLogbook(book[1] ? 'dives' : 'bikes'); }
  if (/^(?:actualiza|sincroniza)(?:r|me)?(?: (?:(?:mis?|las?|los|el|en|de|con|y) )*(?:rutas|bici|bicicleta|garmin|inmersiones|buceo|movil|telefono|datos|todo|drive))*$/.test(f)) { reset(); return guarded(async () => say(await syncAll(true)), () => handle(heard)); }
  // Preguntas sobre la bici y el buceo: "cuántos kilómetros hice en mayo", "mi inmersión más profunda"…
  const logQuestion = askLog(heard, new Date(), lastLog) || askLog(phrase, new Date(), lastLog);
  if (logQuestion) { reset(); return answerLogbook(logQuestion); }
  if (/\b(?:bayacas|orgiva)\b/.test(f) && /\b(?:ahora|estacion|miden?|medido|informe|datos)\b/.test(f)) { reset(); return guarded(tellStation, () => handle(heard)); }
  if (/\b(?:viento|spots?)\b/.test(f) && /^(?:que|como|donde|hay|hace|hara|va a|dime|dame|mira|abre|muestra|muestrame|ensename|prediccion|prevision|informe|viento|el viento)\b/.test(f)) {
    reset();
    return openWind(/\bpasado manana\b/.test(f) ? 2 : /\bmanana\b/.test(f) ? 1 : 0, (findSpot(f, allSpots()) || findSpot(plain(heard), allSpots()))?.name);
  }
  if (choices?.tasks) {
    const t = pickTask(f);
    if (t) return proposeTask(t.task, choices.tasks, t.act);
  }
  const k = interpretTask(phrase);
  if (k) {
    const shown = choices?.tasks;
    reset();
    if (k.type === 'error') return notUnderstood(k.message);
    if (!cal) { openSettings(); return say('Primero hay que configurar el acceso a Google.'); }
    return guarded(() => runTask(k, shown), () => handle(heard));
  }
  const m = interpretMail(phrase);
  if (m?.here) return say('Primero busca o abre el correo, y después di «bórralo».');
  reset();
  if (m) {
    // Sin nombrar el correo, "envía…" suele ser un mensaje de WhatsApp.
    if (m.type === 'error') return notUnderstood(/\b(?:correos?|e?-?mails?|hotmail)\b/.test(plain(heard)) || !/env|mand|escrib|respond|contest/.test(plain(heard)) ? m.message : 'Si es un mensaje de WhatsApp, dímelo así: «escribe a Ana por WhatsApp que llego a las 8».');
    if (!mail) { openSettings('mail'); return say('Primero hay que configurar el acceso al correo de Hotmail.'); }
    return guarded(() => (m.type === 'mail-delete' ? deleteMail(m) : readMail(m)), null, heard);
  }
  if (!cal) { openSettings(); return say('Primero hay que configurar el acceso a Google Calendar.'); }
  await guarded(() => execute(interpret(phrase)), () => handle(heard));
}

// Saludos y preguntas que no son órdenes.
function smallTalk(f) {
  if (/^(?:hola|buenas|buenos dias|buenas tardes|buenas noches|oaky|oye)(?: oaky)?$/.test(f)) return 'Hola. ¿Qué necesitas?';
  if (/^(?:muchas )?gracias(?: oaky)?$/.test(f)) return 'De nada.';
  if (/^(?:olvidalo|dejalo|dejalo estar|nada|da igual|ya esta|no hay problema)$/.test(f)) return 'De acuerdo.';
  if (/^(?:ayuda|que (?:puedes|sabes) hacer|que (?:te )?puedo (?:decirte|decir|pedirte|pedir)|como (?:funcionas|te hablo))$/.test(f)) return 'Puedo decirte qué tienes en el calendario, apuntar, mover y borrar citas, llevar tus tareas, leer y buscar tu correo de Hotmail, prepararte mensajes de WhatsApp, decirte el viento para wing y contarte tus rutas en bici y tus inmersiones. Por ejemplo: «qué tengo mañana», «mañana a las 5 tengo dentista» o «tengo que comprar pan».';
  if (/^(?:que|como) (?:tiempo|temperatura)\b.*\b(?:hace|hara|va a hacer|hay)\b|\b(?:va a llover|llueve|llovera)\b/.test(f)) return 'El tiempo no lo sé, solo el viento. Prueba con «qué viento hace mañana».';
  return null;
}

// ---------- Lo que Oaky no entiende ----------
// Se guarda solo en este aparato, para poder repasarlo en Ajustes.
let lastPhrase = '';
const misses = () => { try { return JSON.parse(localStorage.getItem('noEntendido')) || []; } catch { return []; } };
function misheard(phrase, answer) {
  if (!phrase || demo) return;
  const list = misses().filter(x => x.phrase !== phrase);
  list.push({ at: new Date().toISOString(), phrase, answer });
  try { localStorage.setItem('noEntendido', JSON.stringify(list.slice(-100))); } catch { /* sin sitio: no se apunta */ }
}
function notUnderstood(message) { misheard(lastPhrase, message); return say(message); }
function showMisses() {
  const list = misses().reverse();
  $('missList').replaceChildren(...list.map(x => {
    const li = document.createElement('li'), b = document.createElement('b');
    b.textContent = '«' + x.phrase + '»';
    li.append(b, ' ' + x.answer);
    return li;
  }));
  $('missState').textContent = list.length ? '' : 'Todavía no hay ninguna.';
  $('missCopy').hidden = $('missClear').hidden = !list.length;
}
$('setMiss').ontoggle = () => { if ($('setMiss').open) showMisses(); };
$('missCopy').onclick = async () => {
  const text = misses().map(x => `${clock(x.at)}: ${x.phrase}  →  ${x.answer}`).join('\n');
  try { await navigator.clipboard.writeText(text); $('missState').textContent = 'Copiadas.'; } catch { $('missState').textContent = 'No he podido copiarlas. Selecciónalas y cópialas a mano.'; }
};
$('missClear').onclick = () => { localStorage.removeItem('noEntendido'); showMisses(); };

// Con el correo se pasa la frase (o '') en lugar de la función para repetir: conectar recarga la página.
async function guarded(work, again, mailPhrase) {
  const isMail = mailPhrase !== undefined;
  busy = true;
  mood();
  document.body.classList.add('busy');
  try { await work(); } catch (e) {
    if (e instanceof AuthNeeded && isMail) {
      sessionStorage.setItem('mailRetry', mailPhrase);
      say('Necesito conectar con tu correo. Pulsa el botón Conectar correo.');
    } else if (e instanceof AuthNeeded) {
      retry = again;
      say('Necesito conectar con Google. Pulsa el botón Conectar' + (e.tasks ? ' y acepta también el permiso de las tareas.' : '.'));
    } else {
      console.error(e);
      say(e instanceof TypeError ? `No he podido contactar con ${isMail ? 'el correo' : 'Google'}. Revisa la conexión a internet.` : e.message);
    }
  } finally {
    busy = false;
    mood();
    document.body.classList.remove('busy');
    refresh();
  }
}

function confirmPending() {
  if (!pending || busy) return;
  const p = pending;
  quiet();
  if (rec) rec.cancel();
  return guarded(async () => {
    const done = await p.run();
    reset();
    if (p.after) p.after();
    doneUntil = Date.now() + 1600;
    setTimeout(mood, 1650);
    say(done);
  }, confirmPending, p.isMail ? '' : undefined);
}

async function execute(i) {
  if (i.type === 'error') return notUnderstood(i.message);
  if (i.type === 'read') return read(i);
  if (i.type === 'create') {
    return ask(`Voy a crear "${i.title}", ${describe(i)}${COLORS[i.color] ? `, en ${COLORS[i.color].name}` : ""}.`, i, async () => { await cal.insert(i); return 'Hecho. Evento creado.'; });
  }
  const from = i.when.date ? i.when.date.from : midnight(new Date());
  const to = i.when.date ? i.when.date.to : addDays(new Date(), 365);
  let found = filterEvents(await cal.list(from, to), i.words).filter(e => matchesTime(e, i.when));
  if (i.next) found = found.filter(e => e.start >= new Date()).slice(0, 1);
  if (!found.length) return say(`No encuentro ${i.label ? `"${i.label}"` : 'ningún evento'}${i.when.date ? ' en esa fecha' : ' en los próximos doce meses'}.${i.type === 'recolor' ? ' Si quieres crearlo, di «añade» y el día.' : ''}`);
  if (found.length === 1) return propose(i, found[0]);
  const events = found.slice(0, 5);
  choices = { events, pick: e => propose(i, e) };
  $('list').replaceChildren(...events.map(e => card(e, () => { if (!busy) propose(i, e); })));
  say(`He encontrado ${found.length} eventos${found.length > 5 ? ', te muestro los 5 primeros' : ''}. ¿Cuál? Tócalo o di primero, segundo…`);
}

function propose(i, e) {
  const notes = (e.recurring ? ' Se repite; solo cambiaré este día.' : '') + (e.guests ? ' Tiene invitados y no se les avisará.' : '');
  if (i.type === 'delete') {
    return ask(`Voy a borrar "${e.title}", ${describe(e)}.${notes}`, e, async () => { await cal.remove(e.id); return 'Hecho. Evento borrado.'; });
  }
  if (i.type === 'rename') {
    return ask(`Voy a cambiar el nombre de "${e.title}" a "${i.title}".${notes}`, { ...e, title: i.title },
      async () => { await cal.patch(e.id, { title: i.title }); return 'Hecho. Nombre cambiado.'; });
  }
  if (i.type === 'recolor') {
    const c = COLORS[i.color];
    return ask(`Voy a poner "${e.title}", ${describe(e)}, ${c ? `en ${c.name}` : 'con el color normal del calendario'}.${notes}`, { ...e, color: i.color },
      async () => { await cal.patch(e.id, { color: i.color }); return 'Hecho. Color cambiado.'; });
  }
  const t = reschedule(e, i);
  if (!t) { reset(); return say(`"${e.title}" dura todo el día. Dime a qué día u hora lo muevo.`); }
  return ask(`Voy a mover "${e.title}" a: ${describe(t)}.${notes}`, { ...e, ...t },
    async () => { await cal.patch(e.id, t); return 'Hecho. Evento movido.'; });
}

async function read(i) {
  let events = filterEvents(await cal.list(i.from, i.to), i.words);
  if (i.next) events = events.filter(e => e.start >= i.from);
  const total = events.length;
  if (i.limit) events = events.slice(0, i.limit);
  $('list').replaceChildren(...events.map(e => card(e)));
  const oneDay = same(i.from, new Date(i.to - 1));
  const when = oneDay ? dayName(i.from) : '';
  if (!total) {
    if (i.words.length) return say(`No encuentro nada con "${i.words.join(' ')}"${oneDay ? ' ' + when : ''}.`);
    if (i.free) return say(`Sí, estás libre ${when}.`);
    return say(oneDay ? `No tienes nada ${when}.` : 'No tienes nada en esas fechas.');
  }
  const spoken = events.slice(0, 8).map(e => (oneDay ? `${e.title}, ${hours(e)}` : `${e.title}, ${describe(e)}`)).join('. ');
  const more = events.length > 8 ? `. Y ${events.length - 8} más en pantalla` : '';
  const intro = i.next ? 'Lo próximo es: ' : i.free ? `No del todo: ${when} tienes ` : oneDay
    ? `Tienes ${total} ${total === 1 ? 'evento' : 'eventos'} ${when}: ` : `Tienes ${total} ${total === 1 ? 'evento' : 'eventos'}: `;
  say(intro + spoken + more + '.');
}

// ---------- WhatsApp ----------
async function runWhats(w) {
  let text = w.text;
  const kind = !w.ask && special(text);
  if (kind) {
    const f = plain(text), date = takeWhen(new Text(text), new Date()).date;
    if (kind === 'wind') {
      const offset = date ? Math.round((date.from - midnight(new Date())) / 864e5) : 0, spot = findSpot(f, allSpots());
      if (offset < 0 || offset > 3) return say('Del viento solo sé hoy y los tres días siguientes.');
      text = await windMessage(offset, spot?.name);
      if (!text) return say('Para ese día ya no quedan horas de luz suficientes.');
    } else {
      if (!cal) { openSettings(); return say('Primero hay que configurar el acceso a Google Calendar.'); }
      const i = interpret('qué tengo ' + f.replace(/^(?:mi|mis|la|las|el|los) /, ''));
      if (i.type !== 'read') return say('No he entendido qué cita quieres enviar.');
      // "mi cita de mañana" no busca una cita que se llame así; "la reunión de mañana" sí, y si no la hay, vale cualquiera.
      const every = await cal.list(i.from, i.to), words = i.words.filter(x => x !== 'cita' && x !== 'evento'), named = filterEvents(every, words), events = (named.length || words.join() !== 'reunion' ? named : every).slice(0, 10);
      const line = e => `${e.title}: ${describe(e).replace(/^(?:hoy|mañana), /, '')}`;
      if (!events.length) return say('No encuentro esa cita en el calendario.');
      if (events.length > 1 && /^(?:mi|la|el) (?!agenda|calendario)/.test(f)) {
        choices = { draft: true };
        $('list').replaceChildren(...events.map(e => card(e, () => { reset(); addressDraft(w.who, line(e)); })));
        return say(`Hay ${events.length} citas. Toca la que quieras enviar.`);
      }
      text = events.map(line).join('\n');
    }
  }
  // Si no se conoce a esa persona, quizá se guardó hace un momento en el otro aparato.
  if (w.who && !remembered(w.who) && !findContacts(w.who).length && !demo && driveReady(cal)) await sendContacts();
  addressDraft(w.who, text);
}
function addressDraft(who, text, again) {
  // Si ya se eligió a quién se refiere con ese nombre, no se vuelve a preguntar.
  const known = !again && remembered(who), found = known ? [known] : who ? findContacts(who) : [];
  if (found.length > 1) {
    choices = { draft: true };
    $('list').replaceChildren(...found.map(c => {
      const b = document.createElement('button'), n = document.createElement('strong'), p = document.createElement('span');
      b.className = 'event';
      n.textContent = c.name; p.textContent = showPhone(c.phone);
      b.append(n, p);
      b.onclick = () => { remember(who, c.name); reset(); showDraft(c.name, c.phone, text, who); };
      return b;
    }));
    return say(`Tengo ${found.length} contactos que se llaman así. Toca el que quieras y lo recordaré.`);
  }
  showDraft(found[0]?.name || who, found[0]?.phone, text, who);
}
// Para guardar a alguien la primera vez: su número a mano o, en Android, elegido de la agenda.
function askNumber(who, area) {
  const form = document.createElement('form'), tel = document.createElement('input'), ok = document.createElement('button'), note = document.createElement('p');
  const done = c => { remember(who, c.name); const text = area.value; reset(); showDraft(c.name, c.phone, text, who); };
  tel.type = 'tel'; tel.required = true; tel.autocomplete = 'off'; tel.placeholder = 'Teléfono de ' + who; tel.setAttribute('aria-label', tel.placeholder);
  ok.textContent = 'Recordar'; ok.className = 'plain';
  note.className = 'note'; note.setAttribute('role', 'status'); note.textContent = `Dime su número una vez y recordaré a ${who}.`;
  form.onsubmit = ev => { ev.preventDefault(); try { const name = saveContact(up(who), tel.value); done(contacts().find(c => c.name === name)); } catch (e) { note.textContent = e.message; } };
  form.append(tel, ok);
  if (navigator.contacts?.select) {
    const pick = document.createElement('button');
    pick.type = 'button'; pick.className = 'plain'; pick.textContent = 'Elegir de mis contactos';
    pick.onclick = async () => {
      try {
        const [c] = await navigator.contacts.select(['name', 'tel'], { multiple: false });
        if (!c) return;
        const name = saveContact(c.name?.[0] || up(who), c.tel?.[0] || '');
        done(contacts().find(x => x.name === name));
      } catch (e) { note.textContent = /número|nombre/.test(e.message) ? e.message : 'No he podido abrir los contactos. Escribe el número.'; }
    };
    form.append(pick);
  }
  form.append(note);
  return form;
}
const up = t => t[0].toUpperCase() + t.slice(1);
function showDraft(name, phone, text, said) {
  choices = { draft: true };
  const box = document.createElement('div'), to = document.createElement('strong'), area = document.createElement('textarea'), row = document.createElement('div'), go = document.createElement('a'), no = document.createElement('button');
  box.className = 'draft';
  to.textContent = phone ? `Para ${name} (${showPhone(phone)})` : name ? `Para ${name}: lo eliges en WhatsApp` : 'Eliges a quién en WhatsApp';
  area.value = text;
  area.setAttribute('aria-label', 'Mensaje');
  area.placeholder = 'Escribe aquí el mensaje';
  row.className = 'row';
  go.textContent = 'Abrir WhatsApp';
  const web = document.createElement('a');
  web.className = 'web';
  web.textContent = '¿No se abre? Usar WhatsApp Web';
  web.target = '_blank';
  web.rel = 'noopener noreferrer';
  const link = () => { go.href = chatUrl(phone, area.value.trim()); web.href = webUrl(phone, area.value.trim()); };
  area.oninput = link;
  link();
  no.className = 'plain'; no.textContent = 'Cancelar';
  no.onclick = () => { reset(); say('De acuerdo, no hago nada.'); };
  row.append(go, no);
  const who = document.createElement('div');
  who.className = 'who';
  who.append(to);
  if (phone && said && findContacts(said).length > 1) {
    const other = document.createElement('button');
    other.className = 'plain'; other.textContent = 'Es otra persona';
    other.onclick = () => { const t = area.value; reset(); addressDraft(said, t, true); };
    who.append(other);
  }
  box.append(who, area, row, web);
  if (name && !phone) box.insertBefore(askNumber(name, area), area);
  $('list').replaceChildren(box);
  const missing = name && !phone ? ` No tengo el número de ${name}. Ponlo una vez y lo recordaré, o elígelo en WhatsApp.` : '';
  say(`${text ? `Mensaje${name ? ` para ${name}` : ''}: «${text.replace(/\.$/, '')}».` : `¿Qué quieres decirle${name ? ` a ${name}` : ''}? Escríbelo en el recuadro.`}${missing} Pulsa «Abrir WhatsApp» y después Enviar.`);
}
// Contactos ↔ los otros aparatos, por Drive. Se hace solo tras cada cambio, al abrir Oaky y al conectar.
let contactSending = Promise.resolve(), contactTimer = 0;
function sendContacts() {
  const state = $('waShare'), b = $('waShareNow');
  if (demo) { state.textContent = 'En la demostración no se comparte nada.'; b.hidden = true; return contactSending; }
  if (!driveReady(cal)) {
    state.textContent = !cal ? 'Solo en este aparato. Para compartirlos, configura antes Google.' : 'Sin compartir ahora mismo: falta el permiso de Google. Pulsa el botón.';
    b.hidden = !cal;
    return contactSending;
  }
  state.textContent = 'Compartiendo…';
  contactSending = contactSending.then(() => contactSync(cal)).then(news => {
    state.textContent = `Al día con tus otros aparatos (${clock(new Date().toISOString())}).`;
    b.hidden = false;
    if (news && $('setWa').open) showContacts($('waState').textContent.replace(/^\d+ contactos?\..*/, ''));
  }, e => { console.warn(e.message); refresh(); b.hidden = false; state.textContent = 'No se han compartido: ' + (e instanceof AuthNeeded ? 'el permiso de Google ha caducado. Pulsa el botón.' : e.message); });
  return contactSending;
}
onContacts(() => { clearTimeout(contactTimer); contactTimer = setTimeout(sendContacts, 400); });
$('waShareNow').onclick = async () => {
  try {
    if (!driveOn()) localStorage.setItem('drive', 'si');
    if (!driveReady(cal)) { await cal.connect(); refresh(); }
    if (!driveReady(cal)) { $('waShare').textContent = 'Falta aceptar el permiso de Google Drive: pulsa otra vez y marca esa casilla.'; return; }
    await sendContacts();
    lastSync = 0;
    syncAll();
  } catch (e) { $('waShare').textContent = e.message; }
};
function showContacts(message = '') {
  const list = contacts();
  $('waState').textContent = message || (list.length ? '' : 'Todavía no hay ninguno.');
  $('waPick').hidden = !navigator.contacts?.select;
  $('waSearch').hidden = list.length < 8;
  $('waClear').hidden = list.length < 2;
  const q = list.length < 8 ? '' : fold($('waSearch').value.trim()), seen = list.filter(c => fold(c.name).includes(q));
  if (!message && list.length) $('waState').textContent = `${list.length} ${list.length === 1 ? 'contacto' : 'contactos'}.${seen.length > 8 ? ' Se ven los 8 primeros; para encontrar a otro, usa el buscador.' : ''}`;
  $('waList').replaceChildren(...seen.slice(0, 8).map(c => {
    const line = document.createElement('div'), t = document.createElement('span'), b = document.createElement('button');
    line.className = 'logDay';
    t.textContent = `${c.name} · ${showPhone(c.phone)}`;
    b.className = 'plain'; b.type = 'button'; b.textContent = 'Borrar';
    b.setAttribute('aria-label', 'Borrar a ' + c.name);
    b.onclick = () => { dropContact(c.name); showContacts(`${c.name}: borrado de Oaky.`); };
    line.append(t, b);
    return line;
  }));
}
$('setWa').ontoggle = () => { if ($('setWa').open) { showContacts(); sendContacts(); } };
$('waSearch').oninput = () => showContacts();
$('waFile').onchange = async () => {
  const f = $('waFile').files[0];
  if (!f) return;
  try { const n = importCards(await f.text()); showContacts(n ? `${n} ${n === 1 ? 'contacto añadido' : 'contactos añadidos'}. En total, ${contacts().length}.` : 'No he encontrado contactos nuevos con teléfono en ese archivo.'); } catch { $('waState').textContent = 'No he podido leer ese archivo. Tiene que ser el que termina en .vcf.'; }
  $('waFile').value = '';
};
$('waClear').onclick = () => {
  const b = $('waClear');
  if (b.dataset.sure) { delete b.dataset.sure; b.textContent = 'Borrar todos'; dropAll(); showContacts('Borrados de Oaky, también en tus otros aparatos. Los de la agenda del teléfono siguen igual.'); return; }
  b.dataset.sure = 1; b.textContent = '¿Seguro? Se borran en todos tus aparatos';
  setTimeout(() => { delete b.dataset.sure; b.textContent = 'Borrar todos'; }, 4000);
};
$('waForm').onsubmit = ev => {
  ev.preventDefault();
  try { const name = saveContact($('waName').value, $('waPhone').value); $('waForm').reset(); showContacts(`Guardado. Di, por ejemplo: «escribe a ${name} por WhatsApp que…».`); $('waName').focus(); } catch (e) { $('waState').textContent = e.message; }
};
// Android deja elegir contactos uno a uno; Oaky solo recibe los elegidos.
$('waPick').onclick = async () => {
  try {
    let n = 0, bad = 0;
    for (const c of await navigator.contacts.select(['name', 'tel'], { multiple: true })) try { saveContact(c.name?.[0] || '', c.tel?.[0] || ''); n++; } catch { bad++; }
    if (n || bad) showContacts(`${n} ${n === 1 ? 'guardado' : 'guardados'}.${bad ? ` ${bad} sin guardar: les falta el nombre o el número completo.` : ''}`);
  } catch { $('waState').textContent = 'No he podido abrir los contactos. Escríbelo a mano.'; }
};

// ---------- Tareas ----------
function taskCard(t, onPick) {
  const el = document.createElement(onPick ? 'button' : 'div');
  el.className = 'event';
  const name = document.createElement('strong');
  name.textContent = t.title;
  el.append(name);
  if (t.due) { const d = document.createElement('span'); d.textContent = 'Para ' + dayName(t.due); el.append(d); }
  if (onPick) el.onclick = () => { if (!busy) onPick(t); };
  return el;
}
// Tarjeta de una lista leída, con sus dos botones.
function taskItem(t, list) {
  const el = taskCard(t);
  const row = document.createElement('div');
  row.className = 'row actions';
  for (const [text, act] of [['Hecha', 'done'], ['Borrar', 'delete']]) {
    const b = document.createElement('button');
    b.className = 'plain';
    b.textContent = text;
    b.setAttribute('aria-label', `${text}: ${t.title}`);
    b.onclick = () => { if (!busy) proposeTask(t, list, act); };
    row.append(b);
  }
  el.append(row);
  return el;
}
const taskText = t => t.title + (t.due ? ', para ' + dayName(t.due) : '');
// Con act se espera a que se elija una; sin él, es solo la lista.
function showTasks(list, act) {
  choices = { tasks: list, act };
  $('list').replaceChildren(...list.map(t => (act ? taskCard(t, x => proposeTask(x, list, act)) : taskItem(t, list))));
}
const nth = (list, n) => (n === -1 ? list[list.length - 1] : list[n - 1]);
// "borra la segunda", "marca comprar pan como hecha" o, si se ha preguntado cuál, "la segunda"; referido a las tareas que hay en pantalla.
function pickTask(f) {
  const m = /^(?:(borra|elimina|quita)|(marca|completa|termina|tacha))(?:r|me)? (.+)$/.exec(f.replace(DONE, ''));
  const act = m ? (m[1] ? 'delete' : 'done') : choices.act;
  const rest = (m ? m[3] : f).replace(/^(?:(?:la|el|lo de|numero) )+/, '');
  if (!act || /\btareas?\b|\b(?:correo|evento|cita|reunion)s?\b/.test(rest)) return null;
  const n = ordinal(rest);
  // Un color al final es una orden del calendario: `marca el dentista en rojo`.
  const found = n ? [nth(choices.tasks, n)] : m && (m[1] || DONE.test(f)) ? filterEvents(choices.tasks, taskWords(rest)) : [];
  return found.length === 1 && found[0] ? { task: found[0], act } : null;
}
async function runTask(q, shown) {
  if (q.type === 'task-create') {
    return ask(`Voy a añadir la tarea "${q.title}"${q.due ? ', para ' + dayName(q.due) : ''}.`, [taskCard(q)], async () => { await tasks.insert(q); return 'Hecho. Tarea añadida.'; });
  }
  const all = await tasks.list();
  if (!all.length) return say('No tienes tareas pendientes.');
  if (q.type === 'task-read') {
    const list = filterEvents(all, q.words).filter(t => !q.range || (t.due && t.due >= q.range.from && t.due < q.range.to));
    if (!list.length) return say(q.words.length ? `No encuentro ninguna tarea con "${q.words.join(' ')}".` : `No tienes tareas con esa fecha. En total tienes ${all.length} ${all.length === 1 ? 'pendiente' : 'pendientes'}.`);
    showTasks(list);
    const n = `Tienes ${list.length} ${list.length === 1 ? 'tarea' : 'tareas'}`;
    if (q.count) return say(n + '.');
    return say(`${n}: ${list.slice(0, 10).map(taskText).join('. ')}${list.length > 10 ? `. Y ${list.length - 10} más en pantalla` : ''}.`);
  }
  const act = q.type === 'task-done' ? 'done' : 'delete';
  const which = act === 'done' ? '¿Cuál marco como hecha?' : '¿Cuál borro?';
  if (q.index) {
    const list = shown || all;
    const t = nth(list, q.index);
    if (t) return proposeTask(t, list, act);
    showTasks(list, act);
    return say(`Solo hay ${list.length} ${list.length === 1 ? 'tarea' : 'tareas'}. ${which}`);
  }
  const found = q.words.length ? filterEvents(all, q.words) : all;
  if (!found.length) return say(`No encuentro ninguna tarea con "${q.label}".`);
  if (found.length === 1) return proposeTask(found[0], all, act);
  showTasks(found, act);
  say(`${q.words.length ? `Hay ${found.length} tareas parecidas` : `Tienes ${found.length} tareas`}. ${which} Tócala o di «la segunda», por ejemplo.`);
}
function proposeTask(t, list, act) {
  const rest = list.filter(x => x !== t);
  const after = () => { if (rest.length && !t.children) showTasks(rest); };
  if (act === 'done') {
    return ask(`Voy a marcar como hecha la tarea "${t.title}".`, [taskCard(t)], async () => { await tasks.complete(t.id); return 'Hecho. Tarea completada.'; }, { after });
  }
  ask(`Voy a borrar la tarea "${t.title}". No se podrá recuperar.${t.children ? ' Puede que también se borren sus subtareas.' : ''}`, [taskCard(t)],
    async () => { await tasks.remove(t.id); return 'Hecho. Tarea borrada.'; }, { after });
}

// ---------- Correo ----------
function mailWhen(d) {
  const now = new Date();
  const day = same(d, now) ? 'hoy' : same(d, addDays(now, -1)) ? 'ayer' : 'el ' + dayFmt.format(d) + (d.getFullYear() !== now.getFullYear() ? ' de ' + d.getFullYear() : '');
  return `${day} a las ${timeFmt.format(d)}`;
}
function mailCard(m, body, onPick = openMail) {
  const el = document.createElement(body == null ? 'button' : 'div');
  el.className = 'event' + (m.read ? '' : ' unread');
  const add = (tag, text, cls) => { const x = document.createElement(tag); x.textContent = text; if (cls) x.className = cls; el.append(x); };
  add('strong', m.subject);
  add('span', `${m.from} · ${mailWhen(m.date)}${m.read ? '' : ' · sin leer'}`);
  if (body == null) { add('span', m.preview, 'preview'); el.onclick = () => { if (!busy) onPick(m); }; } else add('p', body || '(Sin texto)', 'body');
  return el;
}
// "lee el segundo", "el siguiente"… referido a los correos que hay en pantalla.
function pickMail(f) {
  const m = /^(?:(?:lee|leer|leeme|abre|abrir|abreme|quiero|y) )*(?:(?:el|la) )?(?:numero |correo |mensaje )*(\S+)(?: correo| mensaje)?$/.exec(f);
  if (!m) return null;
  if (m[1] === 'siguiente') return choices.mails[choices.at + 1];
  if (m[1] === 'anterior') return choices.mails[choices.at - 1];
  return choices.mails[ORDER.findIndex(r => r.test(m[1]))];
}
// "bórralo", "borra el segundo", "bórralos todos"… Devuelve los correos, [] si no se sabe cuál, o null si no es eso.
function pickDelete(f) {
  const m = /^(?:borra|elimina|quita|tira)(?:r|me)?(l[oa]s?)?(?: (.+))?$/.exec(f);
  if (!m) return null;
  const rest = m[2] || '';
  const { mails, at } = choices;
  if (/^l[oa]s$/.test(m[1] || '') ? /^(?:tod[oa]s)?$/.test(rest) : !m[1] && /^(?:tod[oa]s|(?:todos )?(?:estos|esos)(?: correos| mensajes)?)$/.test(rest)) return mails;
  if (m[1] ? !rest : /^(?:(?:el|este|ese) )?(?:correo|mensaje)$|^(?:este|ese)$/.test(rest)) return at >= 0 && mails[at] ? [mails[at]] : mails.length === 1 ? mails : [];
  const n = /^(?:(?:el|la) )?(?:numero |correo |mensaje )*(\S+)(?: correo| mensaje)?$/.exec(rest);
  if (!n) return null;
  if (n[1] === 'ultimo') return [mails[0]];   // el más reciente
  const found = mails[ORDER.findIndex(r => r.test(n[1]))];
  return found ? [found] : null;
}
function notFound(q) {
  const name = [...q.from, ...q.about].join(' ');
  const what = `ningún correo${q.unread ? ' sin leer' : ''}`;
  say(name ? `No encuentro ${what} con "${name}"${q.range ? ' en esas fechas' : ''}.` : q.unread ? `No tienes ${what}${q.range ? ' en esas fechas' : ''}.` : 'No hay correos en esas fechas.');
}
async function deleteMail(q) {
  const { mails, total, loose, partial } = await mail.find(q);
  if (!mails.length) return notFound(q);
  const intro = loose ? `No encuentro correos enviados por "${q.from.join(' ')}", pero sí que lo mencionan. ` : '';
  // Si se pidió borrar uno y hay varios, o el nombre no es el del remitente, se elige a mano.
  if (mails.length > 1 && (q.one || loose)) {
    const some = mails.slice(0, 5);
    choices = { mails: some, at: -1, del: true };
    $('list').replaceChildren(...some.map(m => mailCard(m, null, x => proposeTrash([x]))));
    return say(`${intro}Hay varios${total > 5 ? ', te muestro los 5 últimos' : ''}. ¿Cuál borro? Tócalo o di primero, segundo…`);
  }
  choices = { mails, at: -1 };
  const more = !q.one && q.limit === 20 && (partial || total > mails.length);
  proposeTrash(mails, intro + (more ? `Hay más de ${mails.length}; borraré solo los más recientes. ` : ''));
}
// Siempre pide confirmación y muestra exactamente lo que se va a borrar.
function proposeTrash(gone, intro = '') {
  const { mails } = choices;
  const first = mails.indexOf(gone[0]);
  const rest = mails.filter(m => !gone.includes(m));
  const what = gone.length === 1 ? `el correo de ${gone[0].from}, "${gone[0].subject}", ${mailWhen(gone[0].date)}` : `los ${gone.length} correos que ves en pantalla`;
  ask(`${intro}Voy a enviar a la papelera ${what}.`, gone.map(m => mailCard(m, null, () => {})),
    async () => { await mail.trash(gone.map(m => m.id)); return gone.length === 1 ? 'Hecho. Está en la papelera.' : 'Hecho. Están en la papelera.'; },
    { isMail: true, after: () => {
      if (!rest.length) return;
      choices = { mails: rest, at: first - 1 };   // así "siguiente" sigue por donde iba
      $('list').replaceChildren(...rest.map(m => mailCard(m)));
    } });
}
async function readMail(q) {
  const { mails, total, loose, partial } = await mail.find(q);
  if (!mails.length) return notFound(q);
  if (q.open) return showMail(mails[0], { mails, at: 0 });
  choices = { mails, at: -1 };
  $('list').replaceChildren(...mails.map(m => mailCard(m)));
  const kind = q.unread ? ' sin leer' : '';
  const found = partial ? `Hay más de ${total}` : total;
  const intro = loose ? `No encuentro correos enviados por "${q.from.join(' ')}", pero sí ${total === 1 ? 'uno que lo menciona' : `${total} que lo mencionan`}. `
    : q.limit < total ? (q.limit === 1 ? 'El último es: ' : `Estos son los ${mails.length} últimos. `)
    : partial ? `${found} correos${kind}. ` : `${total === 1 ? 'Hay 1 correo' : `Hay ${total} correos`}${kind}. `;
  if (q.count) return say(intro.replace(/^(?:Estos|El último).*/, `Hay ${total} correos${kind}. Te muestro los últimos.`));
  const first = mails.slice(0, 5);
  const list = first.map(m => `De ${m.from}: ${m.subject}, ${mailWhen(m.date)}`).join('. ');
  say(`${intro}${list}.${mails.length > 5 ? ` Y ${mails.length - 5} más en pantalla.` : ''} ${mails.length === 1 ? 'Di «lee el primero» para escucharlo.' : 'Di «lee el segundo», por ejemplo, para escuchar uno.'}`);
}
function openMail(m) {
  const list = choices;
  return guarded(() => showMail(m, list), null, '');
}
async function showMail(m, list) {
  const body = await mail.body(m.id);
  reset();
  // Se recuerda la lista para poder pedir "el siguiente".
  choices = { mails: list.mails, at: list.mails.indexOf(m) };
  const shown = mailCard(m, body);
  const bin = document.createElement('button');
  bin.className = 'plain bin';
  bin.textContent = 'Borrar';
  bin.onclick = () => { if (!busy) proposeTrash([m]); };
  shown.append(bin);
  $('list').replaceChildren(shown);
  const { text, cut } = spokenBody(body);
  const head = `Correo de ${m.from}, ${mailWhen(m.date)}.`;
  say(head, null, `${head} Asunto: ${m.subject}. ${text || 'No tiene texto.'}${cut ? ' El resto lo tienes en pantalla.' : ''}`);
}
async function returnFromMail() {
  try {
    if (!await mail.finish()) return;
    refresh();
    const phrase = sessionStorage.getItem('mailRetry');
    sessionStorage.removeItem('mailRetry');
    if (phrase) handle(phrase); else say('Correo conectado. Prueba con «tengo correos nuevos».');
  } catch (e) { say(e instanceof TypeError ? 'No he podido contactar con Microsoft. Revisa la conexión a internet.' : e.message); }
}
// ---------- Conexión y ajustes ----------
function refresh() {
  $('connect').hidden = demo || !cal || (cal.connected && !cal.needTasks && !(driveOn() && !cal.token.drive));
  $('connectMail').hidden = demo || !mail || mail.connected;
  const state = x => (x.connected ? 'conectado' : 'sin conectar');
  $('status').textContent = demo ? 'Modo demostración: datos inventados' : !cal && !mail ? 'Sin configurar'
    : [cal && 'Calendario ' + state(cal), mail && 'Correo ' + state(mail)].filter(Boolean).join(' · ');
}
function openSettings(part) {
  $('mailId').value = mailId;
  $('mailError').textContent = '';
  $('mailOff').hidden = !mailId;
  $('setMail').open = part === 'mail';
  $('setCalendar').open = part !== 'mail';
  showSync();
  $('clientId').value = clientId;
  $('idError').textContent = '';
  if (!$('settings').open) $('settings').showModal();
}

// ---------- Garmin y Drive ----------
let garminOn = false;
let driveInfo = null;
let lastSync = 0;
const clock = iso => (iso ? new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '');
// Portátil: Garmin → este ordenador → Drive. Teléfono: Drive → este teléfono. Con force avisa de todo; si no, trabaja en silencio.
async function syncAll(force) {
  if (demo || (!force && Date.now() - lastSync < 5 * 60000)) return '';
  lastSync = Date.now();
  const said = [];
  try {
    if (laptop) {
      const s = await garminStatus();
      garminOn = s.connected;
      if (garminOn && (force || !s.last || Date.now() - new Date(s.last) > 30 * 60000)) {
        const r = await garminSync();
        if (r.nuevas || r.cambiadas || r.borradas) reloadLogbook('bikes');
        said.push(garminText(r));
      } else if (force && !garminOn) said.push('Falta la clave de Garmin. Se pone en Ajustes, «Bici, buceo y móvil».');
    }
  } catch (e) { if (force) said.push(e.message); else if (e.code === 'clave') $('answer').textContent = e.message; console.warn(e.message); }
  try { await readFoil(); } catch (e) { console.warn(e.message); }
  if (driveReady(cal)) {
    try {
      await sendWing();
      await sendContacts();
      const { got, empty, ...info } = await driveSync(cal);
      driveInfo = info;
      if (!laptop) { if (got.includes('bici.csv')) reloadLogbook('bikes'); if (got.includes('wingfoil.json')) reloadLogbook('foils'); if (got.includes('inmersiones.json')) reloadLogbook('dives'); }
      const where = info.account ? ` en el Drive de ${info.account}` : ' en Drive';
      said.push(laptop ? (info.names.length ? `Todo está listo para tus otros aparatos: ${spokenList(info.names)}${where}.` : `No he conseguido guardar nada${where}.`) : got.length ? 'He recibido los datos nuevos del portátil.' : empty ? `No hay nada${where}. Mira en el portátil si usa esa misma cuenta.` : 'Este teléfono ya está al día.');
    } catch (e) { if (force) { if (e instanceof AuthNeeded) throw e; said.push(e.message); } console.warn(e.message); }
  } else if (force) {
    if (driveOn()) { if (cal) throw new AuthNeeded(); } else if (!laptop) said.push('Para recibir los datos del portátil, activa «Compartir por mi Google Drive» en Ajustes, «Bici, buceo y móvil».');
  }
  showSync();
  return said.join(' ');
}
function reloadLogbook(id) {
  const page = $(id).querySelector('iframe');
  if ($(id).open) page.contentWindow.location.reload(); else page.removeAttribute('src');
}
async function showSync() {
  $('garminBox').hidden = !laptop;
  $('driveOn').checked = driveOn();
  $('driveWhat').textContent = laptop ? 'Deja tus rutas, tus sesiones de wing foil y tus inmersiones en una carpeta oculta de tu Google Drive, para que lleguen al teléfono. Oaky no puede ver el resto de tu Drive.' : 'Recoge las rutas, las sesiones de wing foil y las inmersiones que el portátil deja en una carpeta oculta de tu Google Drive. Oaky no puede ver el resto de tu Drive.';
  const at = localStorage.getItem('drive_hora');
  $('driveState').textContent = !driveOn() ? '' : !driveReady(cal) ? 'Falta pulsar Conectar y aceptar el permiso de Drive.' : at ? 'Última vez: ' + clock(at) + '.' : '';
  if (driveOn() && driveInfo) $('driveState').textContent += ` Cuenta: ${driveInfo.account || 'desconocida'}. Proyecto: ${driveInfo.project}. En Drive hay: ${spokenList(driveInfo.names) || 'nada'}.`;
  if (!laptop || demo) return;
  try {
    const s = await garminStatus();
    garminOn = s.connected;
    $('garminState').textContent = garminOn ? `Conectado. Última actualización: ${clock(s.last)}.` : '';
  } catch (e) { $('garminState').textContent = e.message; }
  $('garminNow').hidden = $('garminOff').hidden = !garminOn;
}
const garminDo = async (work, waiting) => {
  for (const id of ['garminSave', 'garminNow', 'garminOff']) $(id).disabled = true;
  $('garminState').textContent = waiting;
  let text;
  try { text = await work(); } catch (e) { text = e.message; }
  await showSync();
  if (text) $('garminState').textContent = text;
  for (const id of ['garminSave', 'garminNow', 'garminOff']) $(id).disabled = false;
};
$('garminForm').onsubmit = ev => {
  ev.preventDefault();
  const key = $('garminKey').value.trim();
  if (demo || !key) return;
  garminDo(async () => { const r = await garminConnect(key); $('garminKey').value = ''; reloadLogbook('bikes'); if (driveReady(cal)) await driveSync(cal); return garminText(r); }, 'Conectando con Garmin…');
};
$('garminNow').onclick = () => garminDo(() => syncAll(true), 'Actualizando…');
$('garminOff').onclick = () => garminDo(async () => { await garminForget(); return 'Clave quitada de este ordenador. Bórrala también en Garmin Connect.'; }, '');
$('driveOn').onchange = () => { localStorage.setItem('drive', $('driveOn').checked ? 'si' : 'no'); refresh(); showSync(); };
if (!demo) {
  syncAll();
  setInterval(syncAll, 30 * 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncAll(); });
}

// ---------- Viento ----------
const openWind = setupWind($('wind'), text => { const old = $('answer').textContent; say(text); $('answer').textContent = old; }, () => sendWing());
// Tras apuntar o borrar un día, se comparte con los otros aparatos.
let wingSending = Promise.resolve();
function sendWing() {
  if (demo) { $('shareState').textContent = 'En la demostración no se comparte nada.'; $('shareNow').hidden = true; return wingSending; }
  if (!driveReady(cal)) {
    $('shareState').textContent = !cal ? 'Solo en este aparato. Para compartirlos, configura antes Google en Ajustes.' : 'Solo en este aparato: ahora mismo no están compartidos. Pulsa el botón y acepta el permiso de Google.';
    $('shareNow').hidden = !cal;
    return wingSending;
  }
  $('shareState').textContent = 'Compartiendo…';
  wingSending = wingSending.then(() => wingSync(cal)).then(changed => {
    if (changed) openWind.changed(); else $('shareState').textContent = `Al día con tus otros aparatos (${clock(new Date().toISOString())}).`;
    $('shareNow').hidden = false;
  }, e => { console.warn(e.message); refresh(); $('shareNow').hidden = false; $('shareState').textContent = 'No se han compartido: ' + (e instanceof AuthNeeded ? 'el permiso de Google ha caducado. Pulsa el botón.' : e.message); });
  return wingSending;
}
$('shareNow').onclick = async () => {
  try {
    if (!driveOn()) localStorage.setItem('drive', 'si');
    if (!driveReady(cal)) { await cal.connect(); refresh(); }
    if (!driveReady(cal)) { $('shareState').textContent = 'Falta aceptar el permiso de Google Drive: pulsa otra vez y marca esa casilla.'; return; }
    lastSync = 0;
    await sendWing();
    syncAll();
  } catch (e) { $('shareState').textContent = e.message; }
};

const dayOf = iso => dayName(new Date(iso + 'T12:00'));
const knotsText = n => `${Math.round(n)} nudos`;
// Comprueba qué decía la previsión a esas horas y prepara el día para guardarlo.
async function prepareDay(w, spot) {
  const hours = await pastHours(spot, w.date, w.from, w.to);
  const day = { place: spot.name, date: w.date, from: w.from, to: w.to, wing: w.wing || null, knots: w.knots || null, result: w.result, weight: openWind.weight(), hours };
  const avg = f => hours.reduce((a, h) => a + f(h), 0) / hours.length;
  const gap = hours.length ? `La previsión decía ${knotsText(avg(h => h.wind))}${w.result === 'bien' && !w.knots && w.wing ? `; con ese wing calculo unos ${Math.round(avg(h => realWind(day, h)))}` : ''}.` : 'No tengo la previsión de ese día, así que lo guardo pero no podré aprender de él.';
  return { day, gap };
}
function wingCard(d) {
  const el = document.createElement('div'), t = document.createElement('strong'), s = document.createElement('span');
  el.className = 'event';
  el.style.setProperty('--event', '#e8862e');
  t.textContent = d.place;
  s.textContent = `${dayOf(d.date)} · ${describeDay(d)}`;
  el.append(t, s);
  return el;
}
async function runWing(w) {
  if (w.type === 'wing-read') {
    const list = wingDays().filter(d => !w.place || d.place === w.place.name);
    $('list').replaceChildren(...list.slice(0, 30).map(wingCard));
    return say(lessons(w.place?.name, wingDays()));
  }
  if (w.type === 'wing-delete') {
    const d = wingDays().find(x => (!w.place || x.place === w.place.name) && (!w.date || x.date === w.date));
    if (!d) return say('No encuentro ese día de wing.');
    return ask(`Voy a borrar el día de wing en ${d.place}, ${dayOf(d.date)}.`, [wingCard(d)], async () => { dropDay(d.id); openWind.changed(); return 'Hecho. Día borrado.'; });
  }
  // Con datos a medias se abre el formulario con lo que se ha entendido.
  if (w.type === 'wing-log' && ((!w.place && !w.name) || w.from == null)) {
    fillLog(w);
    return say(!w.place && !w.name ? '¿En qué sitio fue? Complétalo aquí y pulsa Guardar.' : '¿A qué horas fue? Complétalo aquí y pulsa Guardar.');
  }
  let spot = w.place, isNew = false;
  if (!spot) {
    spot = (await searchSpot(w.name))[0];
    if (!spot) { if (w.type === 'wing-log') fillLog(w); return say(`No encuentro «${w.name}» en el mapa. Prueba con el nombre completo, por ejemplo «embalse de» o «playa de».`); }
    isNew = !allSpots().some(s => s.name === spot.name);
  }
  const found = isNew ? `Sitio nuevo: ${spot.name}, en ${spot.area}. ` : '';
  if (w.type === 'wing-spot') {
    if (!isNew) return say(`${spot.name} ya está entre los sitios de wing.`);
    return ask(`${found}Voy a añadirlo a los sitios de wing.`, [], async () => { saveSpot(spot); openWind.changed(); return `Hecho. Ya puedes preguntarme por el viento en ${spot.name}.`; });
  }
  const { day, gap } = await prepareDay(w, spot), old = sameDay(day);
  ask(`${found}Voy a guardar ${spot.name}, ${dayOf(day.date)}, de ${day.from} a ${day.to}, ${day.result === 'poco' ? 'sin viento suficiente' : day.result === 'mucho' ? 'con demasiado viento' : day.wing ? `con wing de ${String(day.wing).replace('.', ',')}` : 'se navegó'}${day.knots ? `, con ${String(day.knots).replace('.', ',')} nudos` : ''}. ${gap}${old ? ' Sustituye a lo que ya tenías apuntado a esa hora.' : ''}`,
    [wingCard(day)], async () => { saveDay(day, isNew ? spot : null); openWind.changed(); return 'Guardado. Lo tendré en cuenta la próxima vez que se den unas condiciones parecidas.'; });
}
const twoDigits = n => String(n).padStart(2, '0');
function fillLog(w = {}) {
  const now = new Date();
  $('logPlace').value = w.place?.name || w.name || '';
  $('logDate').max = `${now.getFullYear()}-${twoDigits(now.getMonth() + 1)}-${twoDigits(now.getDate())}`;
  $('logDate').value = w.date || $('logDate').max;
  $('logFrom').value = w.from == null ? '' : twoDigits(w.from) + ':00';
  $('logTo').value = w.to == null ? '' : twoDigits(Math.min(23, w.to)) + ':00';
  $('logWing').value = w.wing || '';
  $('logKnots').value = w.knots || '';
  $('logResult').value = w.result || 'bien';
  $('logState').textContent = '';
  $('logFound').replaceChildren();
  $('windLog').open = true;
  openWind(0, null, true).then(() => $('windLog').scrollIntoView({ block: 'start' }));
}
async function saveForm(spot) {
  const state = $('logState'), from = parseInt($('logFrom').value), to = Math.ceil(parseInt($('logTo').value) + (/:00/.test($('logTo').value) ? 0 : 1)), name = $('logPlace').value.trim();
  if (!(to > from)) { state.textContent = 'La hora final tiene que ser posterior a la inicial.'; return; }
  if ($('logDate').value > $('logDate').max) { state.textContent = 'Ese día todavía no ha llegado.'; return; }
  $('logSave').disabled = true;
  $('logFound').replaceChildren();
  try {
    let isNew = !!spot;
    spot ||= allSpots().find(s => fold(s.name) === fold(name)) || findSpot(fold(name), allSpots());
    if (!spot) {
      state.textContent = 'Buscando ese sitio…';
      const list = await searchSpot(name);
      state.textContent = list.length ? 'No conocía ese sitio. ¿Cuál es?' : 'No lo encuentro en el mapa. Prueba con el nombre completo, por ejemplo «Embalse de…» o «Playa de…».';
      const pick = (text, run) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'plain'; b.textContent = text; b.onclick = run; return b; };
      $('logFound').replaceChildren(...list.map(s => pick(`${s.name} (${s.area})`, () => { $('logPlace').value = s.name; saveForm(s); })),
        pick('Estoy allí ahora: usar mi ubicación', () => navigator.geolocation.getCurrentPosition(
          p => saveForm({ name, area: 'Mi ubicación', lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3), inland: /embalse|pantano|lago/i.test(name) }),
          () => { state.textContent = 'No he podido saber dónde estás. Revisa el permiso de ubicación.'; })));
      return;
    }
    if (allSpots().some(s => s.name === spot.name)) isNew = false;
    state.textContent = 'Guardando…';
    const { day, gap } = await prepareDay({ date: $('logDate').value, from, to, wing: +$('logWing').value || null, knots: +$('logKnots').value || null, result: $('logResult').value }, spot);
    saveDay(day, isNew ? spot : null);
    openWind.changed();
    state.textContent = 'Guardado. ' + gap;
  } catch (e) { state.textContent = e.message; } finally { $('logSave').disabled = false; }
}
$('logForm').onsubmit = ev => { ev.preventDefault(); saveForm(); };
$('windLog').addEventListener('toggle', () => { if ($('windLog').open && !$('logDate').value) { const n = new Date(); $('logDate').max = $('logDate').value = `${n.getFullYear()}-${twoDigits(n.getMonth() + 1)}-${twoDigits(n.getDate())}`; } });
$('wing').onclick = () => { if (rec) rec.cancel(); quiet(); openWind(0); };
$('windClose').onclick = () => $('wind').close();
$('wind').onclose = quiet;

// Estación de Bayacas: medida real cerca de Rules.
async function tellStation() {
  const rows = await loadStation(), now = latest(rows);
  say(`${now ? `En Bayacas miden ${latestText(now)}.` : rows.length ? 'La estación de Bayacas no ha dado ninguna medida en las últimas dos horas.' : ''} ${reportText(stats(rows))}`.trim());
}

// ---------- Cómo hablarme ----------
// Se cierra al tocar fuera o con Escape.
document.addEventListener('click', ev => { if ($('help').open && !$('help').contains(ev.target)) $('help').open = false; });
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && $('help').open) { $('help').open = false; $('help').querySelector('summary').focus(); } });

// ---------- Sesiones de wing foil ----------
// Copia en este aparato los eventos de wing y de foil del calendario; wingfoil.html los junta con las sesiones guardadas.
async function readFoil() {
  if (demo || !cal?.connected) return false;
  const from = new Date(2025, 3, 1), to = addDays(midnight(new Date()), 1), found = new Map();
  for (const word of ['wing', 'foil', 'wingfoil']) for (const e of await cal.list(from, to, word)) if (isFoil(e)) found.set(e.id, { id: e.id, title: e.title, start: e.start.toISOString(), end: e.end.toISOString() });
  localStorage.setItem('wingfoil_cal', JSON.stringify({ at: new Date().toISOString(), events: [...found.values()] }));
  return true;
}
async function updateFoil() {
  if (demo) return 'En la demostración no leo tu calendario.';
  if (!cal) { openSettings(); return 'Primero hay que configurar el acceso a Google Calendar.'; }
  if (!await readFoil()) throw new AuthNeeded();
  return 'Ya he leído tus sesiones de wing foil del calendario. Pulsa el icono «Wing foil» para verlas.';
}

// ---------- Buceo, bici y wing foil ----------
function openLogbook(id) {
  if (rec) rec.cancel();
  quiet();
  const box = $(id), page = box.querySelector('iframe');
  if (id === 'foils') readFoil().catch(e => { console.warn(e.message); refresh(); });   // la página se entera sola cuando termina
  if (!laptop) syncAll();
  if (!page.src) page.src = page.dataset.src;   // se carga la primera vez que se abre
  box.querySelector('button').onclick = () => box.close();
  box.showModal();
}
// Los datos se leen al preguntar: en el portátil los da el programa de Oaky; en el teléfono, el archivo ya cargado.
let lastLog = null;
async function logData(domain) {
  const [url, key, parse] = domain === 'bike' ? ['/bici.csv', 'bici_garmin', readRides] : ['/inmersiones.json', 'inmersiones', t => JSON.parse(t)];
  const open = t => { try { const l = t ? parse(t) : null; return l && l.length ? l : null; } catch { return null; } };
  const local = location.hostname === 'localhost' ? open(await fetch(url).then(r => (r.ok ? r.text() : ''), () => '')) : null;
  return local || open(localStorage.getItem(key));
}
async function answerLogbook(q) {
  const { text, items } = answerLog(q, await logData(q.domain));
  lastLog = q;
  $('list').replaceChildren(...items.map(d => {
    const el = document.createElement('div'), t = document.createElement('strong'), s = document.createElement('span');
    el.className = 'event';
    el.style.setProperty('--event', q.domain === 'bike' ? '#2a7a40' : '#0b6596');
    t.textContent = logTitle(q.domain, d);
    s.textContent = `${dayFmt.format(new Date(d.date + 'T12:00'))} de ${d.date.slice(0, 4)} · ${logFacts(q.domain, d)}`;
    el.append(t, s);
    return el;
  }));
  say(text);
}
$('dive').onclick = () => openLogbook('dives');
$('bike').onclick = () => openLogbook('bikes');
$('foil').onclick = () => openLogbook('foils');

// Arrastrar a Oaky lo gira; solo un clic limpio (o el teclado) empieza a escuchar.
$('mic').onclick = ev => { if (!ev.detail || !oaky.arrastrado()) listen(); };
$('form').onsubmit = ev => { ev.preventDefault(); $('text').blur(); if (rec) rec.cancel(); handle($('text').value); };
$('yes').onclick = confirmPending;
$('no').onclick = () => { if (rec) rec.cancel(); if (pending) misheard(pending.phrase, pending.message); reset(); say('De acuerdo, no hago nada.'); };
$('speak').checked = localStorage.getItem('speak') !== 'no';
$('speak').onchange = () => { localStorage.setItem('speak', $('speak').checked ? 'si' : 'no'); quiet(); };
$('hush').checked = localStorage.getItem('hush') !== 'no';
// Un toque en cualquier zona libre de la pantalla también lo calla.
document.addEventListener('click', ev => { if (voice && !ev.target.closest('button, input, select, label, a, summary, #settings')) quiet(); });
$('hush').onchange = () => { localStorage.setItem('hush', $('hush').checked ? 'si' : 'no'); if (!$('hush').checked) stopGuard(); };
fillVoices();
speechSynthesis.onvoiceschanged = fillVoices;
$('voice').onchange = () => {
  localStorage.setItem('voice', $('voice').value);
  if (!pending && !choices && !rec && !busy) say('Hola, soy Oaky. Así suena mi voz.');
};
$('connect').onclick = async () => {
  try {
    await cal.connect();
    refresh();
    lastSync = 0;   // recién conectado: se comparte ya, sin esperar
    syncAll();
    const again = retry;
    retry = null;
    if (again) again(); else say('Conectado. ¿Qué necesitas?');
  } catch (e) { say(e.message); }
};
$('gear').onclick = () => openSettings(clientId && !mailId ? 'mail' : 'calendar');
$('close').onclick = () => $('settings').close();
$('save').onclick = () => {
  // Al copiarlo desde un correo o un chat se cuelan espacios, saltos, "http://" o texto delante.
  const pasted = $('clientId').value.normalize('NFKC').replace(/[\s\u00ad\u200b-\u200f\u2060\ufeff]/g, '').replace(/[\u2010-\u2015]/g, '-').toLowerCase();
  const v = (/\d+(?:-[a-z0-9_]+)?\.apps\.googleusercontent\.com/.exec(pasted) || [])[0];
  if (!v) {
    $('idError').textContent = 'Ese ID no parece completo. Es así: 1234567890-abc123.apps.googleusercontent.com';
    return;
  }
  clientId = v;
  localStorage.setItem('clientId', v);
  $('settings').close();
  if (demo) { location.href = './'; return; }
  cal = new GoogleCalendar(v);
  tasks = new GoogleTasks(cal);
  refresh();
  $('answer').textContent = 'Guardado. Ahora pulsa Conectar.';
};
let chooseAccount = false;
$('connectMail').onclick = () => mail.connect(chooseAccount).catch(e => say(e.message));
$('mailSave').onclick = () => {
  const v = (/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/.exec($('mailId').value.normalize('NFKC').replace(/[\s\u00ad\u200b-\u200f\u2060\ufeff]/g, '').replace(/[\u2010-\u2015]/g, '-').toLowerCase()) || [])[0];
  if (!v) { $('mailError').textContent = 'Ese ID no parece completo. Es así: 12345678-abcd-1234-abcd-1234567890ab'; return; }
  mailId = v;
  localStorage.setItem('mailId', v);
  $('settings').close();
  if (demo) { location.href = './'; return; }
  mail = new OutlookMail(v);
  refresh();
  $('answer').textContent = 'Guardado. Ahora pulsa Conectar correo.';
};
$('mailOff').onclick = () => {
  if (demo) return;
  mail.disconnect();
  chooseAccount = true;
  reset();
  $('settings').close();
  refresh();
  $('answer').textContent = 'Correo desconectado en este navegador.';
};
$('origin').textContent = location.origin;
$('mailUrl').textContent = mailReturnUrl();
refresh();
if (mail && !demo) returnFromMail();
// Avisa en pantalla cuando caduca el permiso (dura una hora).
setInterval(refresh, 30000);
