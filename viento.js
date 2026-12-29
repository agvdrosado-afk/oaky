// Informe de viento para wing, de Cabo de Gata a Chipiona. Datos: Open-Meteo (gratis, sin clave).
// Windguru, Windfinder, Windy y WeatherLink no dejan leer sus datos desde otra página: solo se enlazan.

import { days, mySpots, teach, addRegion, applyRule, enrichDay, wingArea, lessons, describeDay, dropDay, dropSpot } from './aprender.js';

import { loadStation, latest, latestText, drawStation } from './estacion.js';

// nombre | provincia | latitud | longitud | hacia dónde mira la playa (grados, calculado con la línea de costa)
const SPOTS = `San Miguel de Cabo de Gata|Almería|36.7808|-2.2463|232
Retamar|Almería|36.8340|-2.3201|204
Roquetas (Playa Serena)|Almería|36.7252|-2.6223|129
Almerimar|Almería|36.7016|-2.8011|215
Balerma|Almería|36.7316|-2.8904|229
La Rábita|Granada|36.7473|-3.1717|197
Carchuna|Granada|36.6957|-3.4546|182
Motril (Playa Poniente)|Granada|36.7166|-3.5447|190
Salobreña|Granada|36.7355|-3.5937|200
Torre del Mar|Málaga|36.7349|-4.0949|140
Málaga (La Misericordia)|Málaga|36.6871|-4.4425|112
Los Álamos|Málaga|36.6355|-4.4844|122
Fuengirola|Málaga|36.5379|-4.6180|115
Cabopino|Málaga|36.4850|-4.7400|173
San Pedro de Alcántara|Málaga|36.4738|-4.9836|142
Estepona (La Rada)|Málaga|36.4203|-5.1490|133
Sabinillas|Málaga|36.3650|-5.2252|110
Sotogrande (Torreguadiaro)|Cádiz|36.2983|-5.2694|114
La Línea (La Atunara)|Cádiz|36.1798|-5.3316|106
Palmones|Cádiz|36.1728|-5.4306|144
Getares|Cádiz|36.0950|-5.4431|97
Tarifa (Los Lances)|Cádiz|36.0347|-5.6305|233
Valdevaqueros|Cádiz|36.0658|-5.6838|208
Bolonia|Cádiz|36.0861|-5.7707|209
Zahara de los Atunes|Cádiz|36.1375|-5.8512|229
Barbate|Cádiz|36.1831|-5.9299|170
Caños de Meca|Cádiz|36.1862|-6.0195|185
El Palmar|Cádiz|36.2344|-6.0734|240
La Barrosa|Cádiz|36.3684|-6.1823|231
Cádiz (Cortadura)|Cádiz|36.4830|-6.2670|240
Valdelagrana|Cádiz|36.5700|-6.2248|261
Rota (La Costilla)|Cádiz|36.6212|-6.3693|208
Costa Ballena|Cádiz|36.6887|-6.4205|240
Chipiona (Regla)|Cádiz|36.7279|-6.4401|264`.split('\n').map(l => { const [name, area, lat, lon, sea] = l.split('|'); return { name, area, lat: +lat, lon: +lon, sea: +sea }; });
// rule: lo que cuenta el usuario de Rules. Funciona con poniente o levante, gradiente de temperatura y sin nubes; con norte, no.
// El viento se mira en el mar frente a Motril (sea): el previsto en el embalse casi no lo refleja. El 28-12-2026, que se navegó con 5,5,
// había levante de 11 nudos en el mar y 3 en el embalse, y el día subió 8 grados. rise, cloud y wind parten de ese día y son provisionales.
// Embalses: sin mar ni viento de tierra.
SPOTS.push({ name: 'Embalse de Rules', area: 'Granada', lat: 36.8746, lon: -3.4656, inland: true, rule: { sea: { lat: 36.6, lon: -3.5 }, from: 12, to: 17, rise: 7, cloud: 40, wind: 15 } });
// station: estación de medida cercana a Rules. Tiene su cajetín, pero no se navega allí: no se recomienda como el mejor sitio.
SPOTS.push({ name: 'Bayacas (Rules)', area: 'Granada', lat: 36.92, lon: -3.42, inland: true, station: true });
// Los de serie y los que ha añadido el usuario.
export const allSpots = () => [...SPOTS, ...mySpots().filter(s => !SPOTS.some(x => x.name === s.name)).map(s => ({ ...s, mine: true }))];

const MODELS = ['ecmwf_ifs', 'icon_eu', 'gfs_seamless', 'meteofrance_arpege_europe'];
const DAYS = 4;

// ---------- Cálculo ----------
const median = list => { const s = list.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN; };
const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
export function meanDir(list) {
  const d = list.filter(Number.isFinite), r = Math.PI / 180;
  return d.length ? (Math.atan2(mean(d.map(x => Math.sin(x * r))), mean(d.map(x => Math.cos(x * r)))) / r + 360) % 360 : NaN;
}
const angle = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// 2 = verde, 1 = amarillo, 0 = rojo. h: { wind, gust, dir, wave, storm, spread } en nudos y metros.
export function judge(h, sea) {
  const off = Number.isFinite(sea) ? angle(h.dir, sea) : NaN;   // 0 = viento de mar, 180 = viento de tierra
  const red = [], yellow = [];
  if (h.blocked) red.push('con norte aquí no funciona');
  if (h.wind < 11) red.push('poco viento');
  if (h.wind > 33 || h.gust > 43) red.push('demasiado viento');
  if (off > 150) red.push('viento de tierra');
  if (h.storm) red.push('tormenta');
  if (h.wave > 2.5) red.push('olas muy grandes');
  if (h.wind >= 11 && h.wind < 14) yellow.push('viento justo');
  if (h.wind > 27 && h.wind <= 33) yellow.push('viento muy fuerte');
  if (h.gust - h.wind > 9 && h.gust > h.wind * 1.45) yellow.push('rachas');
  if (off > 110 && off <= 150) yellow.push('empuja hacia el mar');
  if (h.wave > 1.5 && h.wave <= 2.5) yellow.push('olas grandes');
  if (h.guess) yellow.push('aún aprendo de este sitio');
  if (h.spread > 9) yellow.push('previsión poco segura');
  const level = red.length ? 0 : yellow.length ? 1 : 2;
  return { level, why: red.length ? red : yellow, off };
}

// Tamaño para quien ya navega; crece con el peso y baja con el viento.
export function wingSize(wind, weight) {
  const area = wingArea(wind, weight);
  const low = Math.min(6.5, Math.max(2.5, Math.floor(area * 2) / 2));
  return [low, low + .5];
}

export function waves(height) {
  if (!Number.isFinite(height)) return 'Olas: sin datos';
  const m = height.toFixed(1).replace('.', ',') + ' m';
  return height < .4 ? `Sin olas (${m})` : height < .8 ? `Ola pequeña (${m})` : height <= 1.5 ? `Con olas (${m})` : `Olas grandes (${m})`;
}

const NAMES = ['Norte', 'Nordeste', 'Levante', 'Sureste', 'Sur', 'Suroeste', 'Poniente', 'Noroeste'];
const SHORT = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const sector = d => Math.round(d / 45) % 8;
const shore = off => (off <= 45 ? 'de mar' : off <= 110 ? 'lateral' : off <= 150 ? 'lateral de tierra' : 'de tierra');

// Mejor tramo del día: tres horas seguidas de luz, ampliadas mientras el color no empeore.
export function bestOf(hours, sea) {
  const each = hours.map(h => ({ ...h, ...judge(h, sea) }));
  let best = null;
  for (let i = 0; i + 3 <= each.length; i++) {
    const w = each.slice(i, i + 3);
    if (w[2].hour - w[0].hour !== 2) continue;
    const avg = { wind: mean(w.map(x => x.wind)), gust: mean(w.map(x => x.gust)), dir: meanDir(w.map(x => x.dir)), wave: median(w.map(x => x.wave)), period: median(w.map(x => x.period)), spread: mean(w.map(x => x.spread)), storm: w.some(x => x.storm), guess: w.some(x => x.guess), taught: Math.max(...w.map(x => x.taught || 0)), base: mean(w.map(x => x.base ?? x.wind)), blocked: w.some(x => x.blocked), ruled: w.some(x => x.ruled), check: w[1].check };
    const j = judge(avg, sea);
    // Dentro del mismo color gana el viento más cercano a 20 nudos, con menos rachas y menos de tierra.
    const score = j.level * 100 - Math.abs(avg.wind - 20) * 2.2 - Math.max(0, avg.gust - avg.wind - 5) - Math.max(0, (j.off || 0) - 80) * .15 - j.why.length * 6 - (avg.guess ? 25 : 0);
    if (!best || score > best.score) best = { ...avg, ...j, score, i };
  }
  if (!best) return null;
  let a = best.i, b = best.i + 2;
  if (best.level) {
    while (a > 0 && each[a - 1].level >= best.level && each[a].hour - each[a - 1].hour === 1) a--;
    while (b < each.length - 1 && each[b + 1].level >= best.level && each[b + 1].hour - each[b].hour === 1) b++;
  }
  return { ...best, from: each[a].hour, to: each[b].hour + 1 };
}

// ---------- Datos ----------
async function getJson(url) {
  let r;
  try { r = await fetch(url, { signal: AbortSignal.timeout(25000) }); } catch { throw new Error('No he podido consultar el viento. Revisa la conexión a internet.'); }
  if (!r.ok) throw new Error('El servicio de viento no responde ahora. Prueba dentro de unos minutos.');
  const j = await r.json();
  return Array.isArray(j) ? j : [j];
}
let cache = null;
export const forget = () => { cache = null; };
const HOURLY = `hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m,weather_code,is_day&models=${MODELS}&wind_speed_unit=kn`;
const SKY = 'hourly=temperature_2m,cloud_cover&models=icon_eu';   // para distinguir los días de térmico
const where = list => `latitude=${list.map(s => s.lat).join()}&longitude=${list.map(s => s.lon).join()}&timezone=Europe%2FMadrid`;
const cell = s => (s.inland ? 'land' : 'sea');
// Previsión hora a hora de un sitio: la mediana de los modelos.
function hoursOf(w) {
  const at = (name, i) => MODELS.map(k => w[`${name}_${k}`]?.[i]).filter(x => x != null);
  return w.time.map((time, i) => {
    const speeds = at('wind_speed_10m', i), wind = median(speeds);
    return {
      time, day: time.slice(0, 10), hour: +time.slice(11, 13), light: at('is_day', i)[0] === 1,
      wind, gust: Math.max(wind, median(at('wind_gusts_10m', i)) || wind), dir: meanDir(at('wind_direction_10m', i)),
      spread: Math.max(...speeds) - Math.min(...speeds), storm: at('weather_code', i).filter(c => c >= 95).length > 1,
    };
  });
}
function addSky(hours, sky) {
  const at = new Map((sky?.time || []).map((t, i) => [t, i]));
  return hours.map(h => { const i = at.get(h.time); return i == null ? h : { ...h, temp: sky.temperature_2m[i] ?? undefined, cloud: sky.cloud_cover[i] ?? undefined }; });
}
// Lo que decía la previsión en un sitio, un día y unas horas ya pasadas.
export async function pastHours(spot, date, from, to) {
  const old = Date.now() - new Date(date + 'T12:00') > 60 * 864e5;
  const base = `https://${old ? 'historical-forecast-api' : 'api'}.open-meteo.com/v1/forecast?${where([spot])}&start_date=${date}&end_date=${date}&cell_selection=${cell(spot)}&`;
  const [wind, sky, sea] = await Promise.all([getJson(base + HOURLY), getJson(base + SKY).catch(() => []),
    spot.rule ? getJson(base.replace(where([spot]), where([spot.rule.sea])).replace('=land', '=sea') + HOURLY).catch(() => []) : []]);
  const r = n => (Number.isFinite(n) ? Math.round(n * 10) / 10 : undefined);
  let hours = addSky(hoursOf(wind[0].hourly), sky[0]?.hourly);
  if (sea[0]) hours = addRegion(hours, hoursOf(sea[0].hourly));
  return hours.filter(h => h.hour >= from && h.hour <= to && Number.isFinite(h.wind) && Number.isFinite(h.dir))
    .map(h => ({ hour: h.hour, wind: r(h.wind), gust: r(h.gust), dir: Math.round(h.dir), temp: r(h.temp), cloud: r(h.cloud), ...(Number.isFinite(h.swind) && { swind: r(h.swind), sdir: Math.round(h.sdir), rise: r(h.rise) }) }));
}
async function load() {
  if (cache && Date.now() - cache.at < 20 * 60000) return cache;
  // Los días de Rules guardados antes de existir la regla no tenían el viento del mar: se completan una vez.
  await Promise.all(days().map(async d => {
    const s = d.hours?.length && d.hours[0].swind === undefined && SPOTS.find(x => x.rule && x.name === d.place);
    if (s) try { const h = await pastHours(s, d.date, d.from, d.to); if (h[0]?.swind !== undefined) enrichDay(d.id, h); } catch { /* otra vez será */ }
  }));
  const all = allSpots(), coast = all.filter(s => !s.inland), inland = all.filter(s => s.inland), told = days().filter(d => d.result && d.hours?.length);
  const known = all.filter(s => s.rule || told.some(d => d.place === s.name)), base = 'https://api.open-meteo.com/v1/forecast?';
  const ask = (list, what) => (list.length ? getJson(`${base}${where(list)}&forecast_days=${DAYS}&cell_selection=${cell(list[0])}&${what}`) : []);
  const [windC, windI, sea, ...skies] = await Promise.all([
    ask(coast, HOURLY), ask(inland, HOURLY),
    getJson(`https://marine-api.open-meteo.com/v1/marine?${where(coast)}&forecast_days=${DAYS}&cell_selection=sea&hourly=wave_height,wave_period`).catch(() => []),   // sin olas, el informe sigue siendo útil
    ...known.map(s => ask([s], SKY).catch(() => [])),
  ]);
  const wind = [...windC, ...windI];
  const offshore = new Map(await Promise.all(all.filter(s => s.rule).map(async s => [s.name, (await ask([s.rule.sea], HOURLY).catch(() => []))[0]?.hourly])));
  const spots = [...coast, ...inland].map((s, n) => {
    const m = s.inland ? null : sea[n]?.hourly, mine = told.filter(d => d.place === s.name);
    const seaIndex = new Map((m?.time || []).map((t, i) => [t, i]));
    const sky = addSky(hoursOf(wind[n].hourly), skies[known.indexOf(s)]?.[0]?.hourly), out = offshore.get(s.name);
    const hours = (out ? addRegion(sky, hoursOf(out)) : sky)
      .map(h => { const k = seaIndex.get(h.time); return { ...h, wave: m?.wave_height[k] ?? NaN, period: m?.wave_period[k] ?? NaN }; })
      .filter(h => h.light && Number.isFinite(h.wind) && Number.isFinite(h.dir)).map(h => (mine.length ? teach(h, mine) : h)).map(h => (s.rule ? applyRule(h, s.rule) : h));
    return { ...s, hours };
  });
  // Lo que se mide ahora cerca de Rules. Es una medida, no cambia la previsión.
  const near = await loadStation().then(latest, () => null);
  cache = { at: Date.now(), near, days: [...new Set(wind[0].hourly.time.map(t => t.slice(0, 10)))], spots };
  return cache;
}
// Hora actual en España, aunque el aparato tenga otra zona.
function nowInSpain() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: +p.hour };
}
export function rank(spots, day, now) {
  return spots.map(s => ({ ...s, best: bestOf(s.hours.filter(h => h.day === day && (day !== now.day || h.hour >= now.hour)), s.sea) }))
    .filter(s => s.best).sort((a, b) => b.best.score - a.best.score);
}

// ---------- Pantalla ----------
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const size = ([a, b]) => `${String(a).replace('.', ',')}–${String(b).replace('.', ',')} m²`;
const LEVELS = [['red', 'No recomendable'], ['yellow', 'Con precaución'], ['green', 'Bueno para wing']];

const ruleText = c => c.parts.map(p => `${p.text} ${p.ok ? '✓' : '✗'}`).join(' · ');
const ruleSpoken = c => (c.ok ? `Se cumple tu regla: ${c.parts.map(p => p.text).join(', ')}.` : `No se cumple tu regla: ${c.parts.filter(p => !p.ok).map(p => p.text).join(' y ')}.`);
function row(s, weight) {
  const b = s.best, d = el('details', 'spot ' + LEVELS[b.level][0]), sum = el('summary');
  const top = el('div', 'top');
  top.append(el('i', 'light'), el('strong', '', s.name), el('span', 'area', s.area));
  const wind = el('div', 'wind'), arrow = el('span', 'arrow', '↑');
  arrow.style.transform = `rotate(${Math.round(b.dir + 180)}deg)`;   // apunta hacia donde va el viento
  arrow.setAttribute('aria-hidden', 'true');
  wind.append(arrow, el('b', '', `${Math.round(b.wind)} nudos`), ` ${NAMES[sector(b.dir)]} (${SHORT[sector(b.dir)]})`);
  const chips = el('div', 'chips');
  if (b.level) chips.append(el('span', 'chip main', `Wing ${size(wingSize(b.wind, weight))}`), el('span', 'chip', `${b.from}–${b.to} h`));
  if (!s.inland) chips.append(el('span', 'chip', waves(b.wave)));
  if (b.taught) chips.append(el('span', 'chip learned', `Aprendido de ${b.taught} ${b.taught === 1 ? 'día' : 'días'}`));
  sum.append(top, wind, chips);
  if (b.why.length) sum.append(el('div', 'why', b.why.join(' · ')));
  if (b.ruled) chips.append(el('span', 'chip learned', 'Por tu regla'));
  if (s.measured) sum.append(el('div', 'why', `${s.station ? 'Medido ahora' : 'Medido en Bayacas, a unos 8 km'}: ${s.measured}`));
  if (b.check) sum.append(el('div', 'why', 'Tu regla: ' + ruleText(b.check)));
  d.append(sum);
  const more = el('p', 'more', `${b.taught ? `La previsión dice ${Math.round(b.base)} nudos; con tus días parecidos calculo ${Math.round(b.wind)}. ` : b.ruled ? `La previsión dice ${Math.round(b.base)} nudos; como se cumple tu regla, calculo unos ${Math.round(b.wind)}. ` : ''}Rachas de ${Math.round(b.gust)} nudos.${s.inland ? '' : Number.isFinite(b.off) ? ` Viento ${shore(b.off)}.` : ' No sé hacia dónde mira esta playa: comprueba que el viento no sea de tierra.'}${Number.isFinite(b.period) ? ` Olas cada ${Math.round(b.period)} segundos.` : ''} Comparar en:`);
  const links = el('p', 'links');
  for (const [name, url] of [['Windguru', `https://www.windguru.cz/map/?lat=${s.lat}&lon=${s.lon}&zoom=11`], ['Windfinder', `https://www.windfinder.com/#11/${s.lat}/${s.lon}`],
    ['Windy', `https://www.windy.com/${s.lat}/${s.lon}?${s.lat},${s.lon},11`], ['WeatherLink', 'https://www.weatherlink.com/map']]) {
    const a = el('a', '', name); a.href = url; a.target = '_blank'; a.rel = 'noopener'; links.append(a);
  }
  d.append(more, links);
  if (s.station) {
    const box = el('div', 'station');
    d.append(box);
    // Lo medido frente a lo previsto se lee al desplegar el cajetín.
    d.addEventListener('toggle', async () => {
      if (!d.open || box.childElementCount) return;
      box.textContent = 'Leyendo la estación…';
      try { drawStation(box, await loadStation()); } catch (e) { box.textContent = e instanceof TypeError ? 'No he podido leer los datos. Revisa la conexión a internet.' : e.message; }
    });
  }
  return d;
}

export function summary(every, dayName, weight) {
  const list = every.filter(s => !s.station);
  if (!list.length) return `Para ${dayName} ya no quedan horas de luz suficientes.`;
  const good = list.filter(s => s.best.level === 2), maybe = list.filter(s => s.best.level === 1), s = good[0] || maybe[0];
  if (!s) return `Para ${dayName} no hay ningún sitio recomendable para hacer wing.`;
  const b = s.best, [x, y] = wingSize(b.wind, weight), say = n => String(n).replace('.5', ' y medio');
  const wave = !Number.isFinite(b.wave) ? '' : b.wave < .4 ? ', sin olas' : b.wave < .8 ? ', con ola pequeña' : ', con olas';
  const rest = (good.length ? good : maybe).slice(1, 3).map(r => r.name.replace(/ \(.*/, ''));
  return `${good.length ? `Para ${dayName}, lo mejor es` : `Para ${dayName} no hay ninguno en verde. Con precaución,`} ${s.name.replace(/ \(.*/, '')}, de ${b.from} a ${b.to}: ${NAMES[sector(b.dir)]} de ${Math.round(b.wind)} nudos, wing de ${say(x)} a ${say(y)}${wave}.${rest.length ? ` También ${rest.join(' y ')}.` : ''}`;
}

// Lo mismo, pero para un sitio concreto.
export function placeSummary(s, dayName, weight) {
  if (!s?.best) return `Para ${dayName} ya no quedan horas de luz suficientes.`;
  const b = s.best, [x, y] = wingSize(b.wind, weight), say = n => String(n).replace('.5', ' y medio');
  const learned = b.taught ? ` La previsión dice ${Math.round(b.base)} nudos; lo corrijo con ${b.taught === 1 ? 'un día parecido que me contaste' : `${b.taught} días parecidos que me contaste`}.` : b.ruled ? ` La previsión dice ${Math.round(b.base)} nudos, pero calculo más por tu regla.` : '', rule = (b.check ? ' ' + ruleSpoken(b.check) : '') + (s.measured ? ` Ahora mismo, ${s.station ? 'la estación mide' : 'en Bayacas, cerca de allí, miden'} ${s.measured}.` : '');
  if (!b.level) return `En ${s.name}, ${dayName} no lo recomiendo: ${b.why.join(' y ')}. Como mucho, ${NAMES[sector(b.dir)]} de ${Math.round(b.wind)} nudos.${learned}${rule}`;
  return `En ${s.name}, ${dayName}, de ${b.from} a ${b.to}: ${NAMES[sector(b.dir)]} de ${Math.round(b.wind)} nudos, wing de ${say(x)} a ${say(y)}.${b.why.length ? ` Con precaución: ${b.why.join(' y ')}.` : ''}${learned}${rule}`;
}

// El viento contado para otra persona, sin tallas ni reglas propias. Devuelve null si ya no queda luz ese día.
export async function windMessage(offset, place) {
  const data = await load(), day = data.days[offset], list = rank(data.spots, day, nowInSpain()), s = place ? list.find(x => x.name === place) : list.find(x => x.best.level === 2 && !x.station) || list.find(x => !x.station);
  if (!s) return null;
  const b = s.best, when = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(day + 'T12:00'));
  const wind = `${NAMES[sector(b.dir)].toLowerCase()} de unos ${Math.round(b.wind)} nudos`;
  return b.level ? `Viento para el ${when} en ${s.name}: ${wind}, de ${b.from} a ${b.to} h${b.level === 1 ? ` (con precaución: ${b.why.join(', ')})` : ''}. Es una previsión.`
    : `Viento para el ${when} en ${s.name}: no parece buen día para wing (${b.why.join(', ')}). Como mucho, ${wind}. Es una previsión.`;
}

// speak(texto) lee el resumen; offset es el día (0 = hoy).
export function setupWind(dialog, speak, onChange = () => {}) {
  const $ = s => dialog.querySelector(s);
  const weight = () => Math.min(130, Math.max(35, Number($('#weight').value) || 75));
  let day = null, turn = 0, place = null;
  $('#weight').value = localStorage.getItem('peso') || 75;
  const label = (d, i, full) => (i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : new Intl.DateTimeFormat('es-ES', { weekday: full ? 'long' : 'short', day: 'numeric' }).format(new Date(d + 'T12:00')));
  function draw(data, spoken) {
    const list = rank(data.spots, day, nowInSpain()), i = data.days.indexOf(day);
    if (data.near && day === nowInSpain().day) for (const s of list) if (s.rule || s.station) s.measured = latestText(data.near);
    $('#windDays').replaceChildren(...data.days.map((d, n) => { const b = el('button', d === day ? '' : 'plain', label(d, n)); b.setAttribute('aria-pressed', d === day); b.onclick = () => { day = d; draw(data, true); }; return b; }));
    const name = i < 2 ? label(day, i).toLowerCase() : 'el ' + label(day, i, true);
    const text = place ? placeSummary(list.find(s => s.name === place), name, weight()) : summary(list, name, weight());
    $('#windSummary').textContent = text;
    const out = [];
    for (const lv of [2, 1, 0]) {
      const group = list.filter(s => s.best.level === lv);
      if (!group.length) continue;
      const box = el(lv ? 'section' : 'details', 'group'), head = el(lv ? 'h3' : 'summary', '', `${LEVELS[lv][1]} (${group.length})`);
      box.append(head, ...group.map(s => { const r = row(s, weight()); if (s.name === place) { r.open = true; if (!lv) box.open = true; } return r; }));
      out.push(box);
    }
    $('#windList').replaceChildren(...out);
    if (place) $('#windList .spot[open]')?.scrollIntoView({ block: 'center' });
    if (spoken) speak(text);
  }
  $('#weight').onchange = () => { $('#weight').value = weight(); localStorage.setItem('peso', weight()); if (cache && day) draw(cache, false); };
  // ---------- Mis días ----------
  const dateFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  function drawLog() {
    const list = days();
    $('#logTitle').textContent = `Mis días de wing (${list.length})`;
    $('#logPlaces').replaceChildren(...allSpots().filter(s => !s.station).map(s => new Option(s.name)));
    const by = [...new Set(list.map(d => d.place))];
    $('#logList').replaceChildren(...by.map(p => {
      const box = el('div', 'learn');
      box.append(el('strong', '', p), el('p', 'more', lessons(p, list)));
      for (const d of list.filter(x => x.place === p)) {
        const line = el('div', 'logDay'), b = el('button', 'plain', 'Borrar');
        b.setAttribute('aria-label', `Borrar el ${d.date} en ${p}`);
        b.onclick = () => { if (b.dataset.sure) { dropDay(d.id); changed(); } else { b.dataset.sure = 1; b.textContent = '¿Seguro?'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Borrar'; }, 4000); } };
        line.append(el('span', '', `${dateFmt.format(new Date(d.date + 'T12:00'))} · ${describeDay(d)}`), b);
        box.append(line);
      }
      return box;
    }), ...mySpots().filter(s => !by.includes(s.name)).map(s => {
      const line = el('div', 'logDay'), b = el('button', 'plain', 'Quitar');
      b.onclick = () => { dropSpot(s.name); changed(); };
      line.append(el('span', '', `${s.name} (${s.area}): sitio añadido por ti`), b);
      return line;
    }));
  }
  // Al cambiar el diario, la previsión se vuelve a calcular.
  async function changed() {
    forget();
    drawLog();
    onChange();
    if (dialog.open && day) try { const d = await load(); if (dialog.open) draw(d, false); } catch { /* se verá al abrir otra vez */ }
  }
  drawLog();

  open.changed = changed;
  open.weight = weight;
  return open;
  async function open(offset = 0, only = null, quiet = false) {
    const mine = ++turn;
    place = only;
    drawLog();
    onChange();   // recoge lo que se haya apuntado en otro aparato
    if (!dialog.open) dialog.showModal();
    $('#windSummary').textContent = 'Consultando el viento en la costa…';
    $('#windDays').replaceChildren();
    $('#windList').replaceChildren();
    try {
      const data = await load();
      if (mine !== turn || !dialog.open) return;
      const now = nowInSpain();
      day = data.days[offset] || data.days[0];
      // Si ya no queda luz hoy, se enseña mañana.
      if (!offset && !rank(data.spots, day, now).length) day = data.days[1];
      draw(data, !quiet);
    } catch (e) { if (mine === turn) { $('#windSummary').textContent = e.message; speak(e.message); } }
  }
}
