// Tareas de Google (la lista principal, "Mis tareas"): leer, añadir, marcar como hechas y borrar.
import { addDays, midnight } from './parser.js';
import { AuthNeeded } from './calendar.js';

const API = 'https://tasks.googleapis.com/tasks/v1/lists/@default/tasks';
const p = n => String(n).padStart(2, '0');
// Google solo guarda el día de una tarea, nunca la hora.
const toDue = d => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T00:00:00.000Z`;
const fromDue = s => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };

export class GoogleTasks {
  // Usa la misma conexión que el calendario.
  constructor(google) { this.google = google; }

  async call(method, path, params, body) {
    if (this.google.connected && !this.google.token.tasks) {
      this.google.needTasks = true;
      throw Object.assign(new AuthNeeded(), { tasks: true });
    }
    try { return await this.google.request(API + path, method, params, body); } catch (e) {
      if (/accessNotConfigured|SERVICE_DISABLED|has not been used in project|is disabled/i.test(`${e.reason} ${e.message}`)) {
        throw new Error('Falta activar las tareas en tu proyecto de Google. En Ajustes, Google Calendar, tienes el enlace «API de Google Tasks». Actívala y espera un par de minutos.');
      }
      throw e;
    }
  }

  // Tareas sin completar, en el mismo orden que en Google: cada una seguida de sus subtareas.
  async list() {
    const all = [];
    let pageToken;
    do {
      const r = await this.call('GET', '', { showCompleted: 'false', maxResults: '100', ...(pageToken && { pageToken }) });
      all.push(...(r.items || []));
      pageToken = r.nextPageToken;
    } while (pageToken);
    const items = all.filter(t => (t.title || '').trim()).sort((a, b) => (a.position < b.position ? -1 : 1));
    const known = new Set(items.map(t => t.id));
    const top = items.filter(t => !known.has(t.parent));
    return top.flatMap(t => [t, ...items.filter(x => x.parent === t.id)])
      .map(t => ({ id: t.id, title: t.title.trim(), due: t.due ? fromDue(t.due) : null, children: items.filter(x => x.parent === t.id).length }));
  }
  insert(t) { return this.call('POST', '', {}, { title: t.title, ...(t.due && { due: toDue(t.due) }) }); }
  complete(id) { return this.call('PATCH', '/' + encodeURIComponent(id), {}, { status: 'completed' }); }
  remove(id) { return this.call('DELETE', '/' + encodeURIComponent(id), {}); }
}

export class DemoTasks {
  constructor() {
    const today = midnight(new Date());
    this.tasks = [
      { id: '1', title: 'Comprar pilas', due: null }, { id: '2', title: 'Recoger el paquete', due: addDays(today, 1) },
      { id: '3', title: 'Llamar al fontanero', due: null }, { id: '4', title: 'Llamar a la abuela', due: today },
    ];
  }
  async list() { return this.tasks.map(t => ({ ...t, children: 0 })); }
  async insert(t) { this.tasks.unshift({ id: String(Math.random()), title: t.title, due: t.due }); }
  async complete(id) { return this.remove(id); }
  async remove(id) { this.tasks = this.tasks.filter(t => t.id !== id); }
}
