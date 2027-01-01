// Sincronización de las rutas y las inmersiones.
// Portátil: el programa de Oaky las trae de Garmin y esta página las deja en una carpeta oculta del Google Drive del usuario.
// Teléfono: las recoge de esa carpeta. Oaky no puede ver ningún otro archivo de Drive.
import { AuthNeeded } from './calendar.js';
import { read as readRides } from './bici-datos.js';
import { readBook as readFoil } from './wingfoil-datos.js';
import { readDiary, writeDiary, mergeDiary, validDiary } from './aprender.js';
import { readBook, writeBook, mergeBook, validBook } from './whatsapp.js';

export const laptop = location.hostname === 'localhost';
const FILES = [
  { name: 'bici.csv', url: '/bici.csv', key: 'bici_garmin', ok: t => !!readRides(t) },
  { name: 'wingfoil.json', url: '/wingfoil.json', key: 'wingfoil', ok: t => !!readFoil(t) },
  { name: 'inmersiones.json', url: '/inmersiones.json', key: 'inmersiones', ok: t => { try { const l = JSON.parse(t); return Array.isArray(l) && l.length > 0 && l.every(d => d.id && d.date); } catch { return false; } } },
];

// ---------- Garmin (solo en el portátil) ----------
const GARMIN = {
  clave: 'Garmin no acepta esa clave, o ha caducado. Crea una nueva y pégala en Ajustes, «Bici, buceo y móvil».',
  sinclave: 'Falta la clave de Garmin. Se pone en Ajustes, «Bici, buceo y móvil».',
  limite: 'Garmin pide esperar un rato antes de volver a consultar.',
  red: 'No he podido contactar con Garmin. Revisa la conexión a internet.',
  pocas: 'Garmin ha devuelto muchas menos salidas que antes, así que no he cambiado nada.',
  formato: 'Garmin ha respondido de una forma que no esperaba. No he cambiado nada.',
};
async function garmin(body) {
  let res;
  try { res = await fetch('/api/garmin', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Oaky': '1' }, body: JSON.stringify(body) }); } catch { throw new Error('Oaky no está en marcha. Ábrelo otra vez con el acceso directo.'); }
  if (res.status === 404) throw new Error('Cierra la ventana negra de Oaky y ábrelo otra vez para usar Garmin.');
  const r = res.ok ? await res.json() : { error: 'interno' };
  if (r.error) throw Object.assign(new Error(GARMIN[r.error] || (/^http/.test(r.error) ? `Garmin ha respondido con el error ${r.error.slice(4)}.` : 'Algo ha fallado al leer los datos de Garmin.')), { code: r.error });
  return r;
}
export const garminStatus = () => garmin({ action: 'status' });
export const garminConnect = key => garmin({ action: 'connect', key });
export const garminSync = () => garmin({ action: 'sync' });
export const garminForget = () => garmin({ action: 'forget' });
export function garminText(r) {
  const n = (k, one, many) => (k ? `${k} ${k === 1 ? one : many}` : null), parts = [n(r.nuevas, 'nueva', 'nuevas'), n(r.cambiadas, 'cambiada', 'cambiadas'), n(r.borradas, 'borrada', 'borradas')].filter(Boolean);
  return parts.length ? `Rutas actualizadas: ${parts.join(', ')}. En total, ${r.total}.` : `Tus rutas ya estaban al día. En total, ${r.total}.`;
}

// ---------- Drive ----------
export const driveOn = () => { try { return localStorage.getItem('drive') === 'si'; } catch { return false; } };
export const driveReady = google => driveOn() && !!google && google.connected && !!google.token.drive;

async function call(google, url, method = 'GET', body, type) {
  if (!google.connected) throw new AuthNeeded();
  const res = await fetch(url, { method, body, headers: { Authorization: 'Bearer ' + google.token.value, ...(type && { 'Content-Type': type }) } });
  if (res.ok) return res;
  if (res.status === 401) { google.token = null; localStorage.removeItem('token'); throw new AuthNeeded(); }
  const e = await res.json().catch(() => null), text = `${e?.error?.errors?.[0]?.reason} ${e?.error?.message}`;
  throw new Error(/accessNotConfigured|has not been used|is disabled/i.test(text) ? 'Falta activar la API de Google Drive en tu proyecto de Google. El enlace está en Ajustes, «Bici, buceo y móvil».' : 'Google Drive ha respondido con un error: ' + (e?.error?.message || res.status));
}
const list = async google => (await (await call(google, 'https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&pageSize=50&orderBy=modifiedTime%20desc&fields=files(id,name,md5Checksum,modifiedTime)')).json()).files || [];
const hash = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');

async function upload(google, name, text, there) {
  if (there) return call(google, `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(there.id)}?uploadType=media&fields=md5Checksum`, 'PATCH', text, 'text/plain; charset=UTF-8');
  const cut = 'oaky' + (await hash(text)).slice(0, 24);
  return call(google, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=md5Checksum', 'POST',
    `--${cut}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: ['appDataFolder'] })}\r\n--${cut}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${text}\r\n--${cut}--`, `multipart/related; boundary=${cut}`);
}
// Lo que se escribe en cualquier aparato (días de wing y contactos): se juntan los dos. Devuelve si aquí ha cambiado algo.
async function joinSync(google, name, empty, read, write, merge, valid) {
  const there = (await list(google)).find(r => r.name === name);
  let other = empty;
  if (there) {
    try { other = JSON.parse(await (await call(google, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(there.id)}?alt=media`)).text()); } catch (e) { if (!(e instanceof SyntaxError)) throw e; }
    if (!valid(other)) return false;   // si no se entiende, no se toca ninguno de los dos
  }
  const before = JSON.stringify(merge(read(), empty)), all = merge(read(), other), text = JSON.stringify(all);
  if (text !== before) write(all);
  if (text !== JSON.stringify(merge(other, empty))) await upload(google, name, text, there);
  return text !== before;
}
export const wingSync = google => joinSync(google, 'wing.json', { days: [], spots: [] }, readDiary, writeDiary, mergeDiary, validDiary);
export const contactSync = google => joinSync(google, 'contactos.json', { people: [], said: [] }, readBook, writeBook, mergeBook, validBook);

// Portátil → Drive. Solo sube lo que ha cambiado.
async function push(google) {
  const remote = await list(google), sent = [];
  for (const f of FILES) {
    const text = await fetch(f.url).then(r => (r.ok ? r.text() : ''), () => '');
    if (!text || !f.ok(text)) continue;
    const mark = await hash(text), there = remote.find(r => r.name === f.name);
    if (there && localStorage.getItem('drive_' + f.name) === `${mark} ${there.md5Checksum}`) continue;
    const res = await upload(google, f.name, text, there);
    localStorage.setItem('drive_' + f.name, `${mark} ${(await res.json()).md5Checksum}`);
    sent.push(f.name);
  }
  return sent;
}
// Drive → teléfono. Lo que llegue mal no sustituye a lo que ya había.
async function pull(google) {
  const remote = await list(google), got = [];
  for (const f of FILES) {
    const there = remote.find(r => r.name === f.name);
    if (!there || (localStorage.getItem('drive_' + f.name) === there.md5Checksum && localStorage.getItem(f.key))) continue;
    const text = await (await call(google, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(there.id)}?alt=media`)).text();
    if (!f.ok(text)) continue;
    localStorage.setItem(f.key, text);
    localStorage.setItem('drive_' + f.name, there.md5Checksum);
    got.push(f.name);
  }
  return { got, empty: !remote.length };
}
export const spokenList = l => l.join(', ').replace(/, ([^,]*)$/, (_, x) => (/^i/.test(x) ? ' e ' : ' y ') + x);
// Devuelve los archivos que han cambiado en este aparato o se han enviado desde él.
export async function driveSync(google) {
  const r = laptop ? { got: await push(google), empty: false } : await pull(google);
  localStorage.setItem('drive_hora', new Date().toISOString());
  // La carpeta oculta depende de la cuenta de Google y del proyecto: si no coinciden, cada aparato ve una distinta.
  const files = await list(google), who = await call(google, 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)').then(x => x.json(), () => null);
  r.account = who?.user?.emailAddress || '';
  r.project = google.clientId.split('-')[0];
  r.names = FILES.filter(f => files.some(x => x.name === f.name)).map(f => ({ 'bici.csv': 'rutas', 'wingfoil.json': 'sesiones de wing foil' }[f.name] || 'inmersiones'));
  return r;
}
