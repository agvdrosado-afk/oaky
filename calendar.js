// Acceso al calendario: Google (GoogleCalendar) o datos inventados en memoria (DemoCalendar).
import { addDays, atMinutes, midnight } from './parser.js';

const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const TASKS = 'https://www.googleapis.com/auth/tasks';
const DRIVE = 'https://www.googleapis.com/auth/drive.appdata';   // solo la carpeta oculta de Oaky; se pide si se activa en Ajustes
const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

export class AuthNeeded extends Error {}

const p = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
const localDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

function toGoogle(t) {
  // Se anula el campo contrario para poder pasar de "todo el día" a una hora y viceversa.
  const side = d => (t.allDay
    ? { date: isoDay(d), dateTime: null, timeZone: null }
    : { dateTime: d.toISOString(), timeZone: ZONE, date: null });
  return { start: side(t.start), end: side(t.end) };
}

function fromGoogle(e) {
  const allDay = !!e.start.date;
  return {
    id: e.id, title: e.summary || '(sin título)', allDay,
    start: allDay ? localDay(e.start.date) : new Date(e.start.dateTime),
    end: allDay ? localDay(e.end.date) : new Date(e.end.dateTime),
    color: e.colorId || null,
    recurring: !!e.recurringEventId,
    guests: (e.attendees || []).filter(a => !a.self).length,
  };
}

export class GoogleCalendar {
  constructor(clientId) {
    this.clientId = clientId;
    const saved = JSON.parse(localStorage.getItem('token') || 'null');
    this.token = saved && saved.clientId === clientId ? saved : null;
  }

  get connected() { return !!this.token && Date.now() < this.token.expires; }
  wantDrive() { return localStorage.getItem('drive') === 'si'; }

  // Debe llamarse desde un clic: abre la ventana de permiso de Google.
  connect() {
    return new Promise((resolve, reject) => {
      if (!window.google?.accounts?.oauth2) {
        reject(new Error('No se ha podido cargar el acceso de Google. Revisa la conexión a internet y recarga la página.'));
        return;
      }
      google.accounts.oauth2.initTokenClient({
        client_id: this.clientId,
        scope: `${SCOPE} ${TASKS}${this.wantDrive() ? ' ' + DRIVE : ''}`,
        callback: r => {
          if (r.error) return reject(new Error('Google no ha dado permiso: ' + (r.error_description || r.error)));
          if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) {
            return reject(new Error('Falta marcar la casilla de permiso del calendario en la ventana de Google.'));
          }
          this.needTasks = false;
          // Sin la casilla de tareas, el calendario funciona igual.
          this.token = { tasks: google.accounts.oauth2.hasGrantedAllScopes(r, TASKS), drive: this.wantDrive() && google.accounts.oauth2.hasGrantedAllScopes(r, DRIVE), value: r.access_token, clientId: this.clientId, expires: Date.now() + (r.expires_in - 60) * 1000 };
          localStorage.setItem('token', JSON.stringify(this.token));
          resolve();
        },
        error_callback: e => reject(new Error(e.type === 'popup_failed_to_open'
          ? 'El navegador ha bloqueado la ventana de Google. Permite las ventanas emergentes.'
          : 'Se ha cerrado la ventana de Google sin conectar.')),
      }).requestAccessToken({ prompt: '' });
    });
  }

  call(method, path, params, body) { return this.request(API + path, method, params, body); }

  async request(url, method, params, body) {
    if (!this.connected) throw new AuthNeeded();
    const res = await fetch(`${url}?${new URLSearchParams(params)}`, {
      method,
      headers: { Authorization: 'Bearer ' + this.token.value, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
    if (res.status === 401) {
      this.token = null;
      localStorage.removeItem('token');
      throw new AuthNeeded();
    }
    if (!res.ok) {
      const detail = await res.json().catch(() => null);
      throw Object.assign(new Error('Google ha respondido con un error: ' + (detail?.error?.message || res.status)), { reason: detail?.error?.errors?.[0]?.reason });
    }
    return res.status === 204 ? null : res.json();
  }

  // q: solo los eventos con esa palabra.
  async list(from, to, q) {
    const out = [];
    let pageToken;
    do {
      const r = await this.call('GET', '', {
        timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: 'true', orderBy: 'startTime',
        maxResults: '2500', ...(q && { q }), ...(pageToken && { pageToken }),
      });
      out.push(...(r.items || []).filter(e => e.status !== 'cancelled' && e.start).map(fromGoogle));
      pageToken = r.nextPageToken;
    } while (pageToken);
    return out;
  }

  insert(e) { return this.call('POST', '', { sendUpdates: 'none' }, { summary: e.title, ...(e.color && { colorId: e.color }), ...toGoogle(e) }); }
  patch(id, c) {
    return this.call('PATCH', '/' + encodeURIComponent(id), { sendUpdates: 'none' },
      { ...(c.title && { summary: c.title }), ...('color' in c && { colorId: c.color }), ...(c.start && toGoogle(c)) });
  }
  remove(id) { return this.call('DELETE', '/' + encodeURIComponent(id), { sendUpdates: 'none' }); }
}

export class DemoCalendar {
  constructor() {
    this.connected = true;
    const today = midnight(new Date());
    const ev = (id, title, d, m, len) => ({ id, title, allDay: false, start: atMinutes(addDays(today, d), m), end: atMinutes(addDays(today, d), m + len), guests: 0 });
    this.events = [
      ev('1', 'Reunión con Ana', 1, 600, 60), ev('2', 'Dentista', 1, 1020, 45),
      ev('3', 'Reunión con Luis', 2, 690, 30),
      { id: '4', title: 'Cumpleaños de Lucía', color: '5', allDay: true, start: addDays(today, 3), end: addDays(today, 4), guests: 0 },
    ];
  }
  async list(from, to) {
    return this.events.filter(e => e.start < to && e.end > from).sort((a, b) => a.start - b.start).map(e => ({ ...e }));
  }
  async insert(e) { this.events.push({ ...e, id: String(Math.random()), guests: 0 }); }
  async patch(id, c) { Object.assign(this.events.find(e => e.id === id), c); }
  async remove(id) { this.events = this.events.filter(e => e.id !== id); }
}
