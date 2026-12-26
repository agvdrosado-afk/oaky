// Correo de Hotmail/Outlook: leer, buscar y enviar a la papelera. El permiso Mail.ReadWrite no permite enviar correos.
// Lo único que se modifica es con trash(), que mueve a Eliminados; nunca se borra de forma definitiva.
import { fold, addDays, atMinutes, midnight } from './parser.js';
import { AuthNeeded } from './calendar.js';

const LOGIN = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/';
const GRAPH = 'https://graph.microsoft.com/v1.0/me/';
const SCOPE = 'https://graph.microsoft.com/Mail.ReadWrite offline_access';
const FIELDS = 'id,subject,from,receivedDateTime,isRead,bodyPreview,parentFolderId';
const HIDDEN = ['junkemail', 'deleteditems', 'sentitems', 'drafts'];   // no salen en las búsquedas
const DAY = 864e5;

// Dirección a la que vuelve Microsoft: la carpeta de la aplicación, terminada en "/".
export const mailReturnUrl = () => new URL('./', location.href.split(/[?#]/)[0]).href;

const base64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => base64(crypto.getRandomValues(new Uint8Array(32)));

// ---------- Texto ----------
const LINK = /<?\bhttps?:\/\/[^\s<>]+>?/g;
export function cleanBody(s) {
  return s.replace(/\r/g, '').replace(/[\u00ad\u034f\u200b-\u200f\u2060\ufeff]/g, '').replace(/\u00a0/g, ' ')
    .replace(/\[cid:[^\]]*\]/g, '').replace(LINK, '[enlace]').replace(/(?:\[enlace\]\s*){2,}/g, '[enlace] ')
    .replace(/[_=*~-]{4,}/g, '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
// Lo que se lee en voz alta: sin enlaces y cortado al final de una frase.
export function spokenBody(body, max = 700) {
  const s = body.replace(/\[enlace\]/g, ' ').replace(/([^.,;:!?\s])\s*\n+/g, '$1. ').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return { text: s, cut: false };
  const part = s.slice(0, max);
  const end = Math.max(part.lastIndexOf('. '), part.lastIndexOf('? '), part.lastIndexOf('! '));
  return { text: end > max / 2 ? part.slice(0, end + 1) : part.replace(/\s\S*$/, '…'), cut: true };
}

// ---------- Búsqueda ----------
const tokens = s => fold(s).match(/[a-z0-9]+/g) || [];
const has = (text, words) => { const all = tokens(text); return words.every(w => all.some(x => x === fold(w) || (w.length > 3 && x.startsWith(fold(w))))); };
const inRange = (m, r) => !r || (m.date >= r.from && m.date < r.to);
const fromMatches = (m, q) => has(`${m.from} ${m.address}`, q.from);

// Si nadie con ese nombre ha escrito, se busca el nombre en el resto del correo ("los del banco").
async function withFallback(q, search) {
  const first = await search(q);
  if (first.mails.length || !q.from.length) return first;
  const second = await search({ ...q, from: [], about: [...q.from, ...q.about] });
  return { ...second, loose: second.mails.length > 0 };
}

export class OutlookMail {
  constructor(clientId) {
    this.clientId = clientId;
    const saved = JSON.parse(localStorage.getItem('mailToken') || 'null');
    this.token = saved && saved.clientId === clientId && saved.scope === SCOPE ? saved : null;
  }

  get connected() { return !!this.token && Date.now() < Math.max(this.token.expires, this.token.refresh ? this.token.until : 0); }

  // Lleva a la página de Microsoft; al volver, finish() termina la conexión.
  async connect(chooseAccount) {
    const verifier = random();
    const state = random();
    sessionStorage.setItem('mailLogin', JSON.stringify({ verifier, state }));
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    location.assign(LOGIN + 'authorize?' + new URLSearchParams({
      client_id: this.clientId, response_type: 'code', redirect_uri: mailReturnUrl(), response_mode: 'fragment',
      scope: SCOPE, state, code_challenge: base64(hash), code_challenge_method: 'S256', ...(chooseAccount && { prompt: 'select_account' }),
    }));
  }

  // Devuelve true si la página se ha abierto volviendo de Microsoft y ya hay permiso.
  async finish() {
    const back = new URLSearchParams(location.hash.slice(1));
    if (!back.has('state') || !(back.has('code') || back.has('error'))) return false;
    history.replaceState(null, '', location.pathname + location.search);
    const login = JSON.parse(sessionStorage.getItem('mailLogin') || 'null');
    sessionStorage.removeItem('mailLogin');
    if (!login || login.state !== back.get('state')) throw new Error('La conexión con el correo no se ha completado. Vuelve a pulsar Conectar correo.');
    if (back.has('error')) {
      throw new Error(back.get('error') === 'access_denied' ? 'No has dado permiso para usar el correo.'
        : 'Microsoft no ha dado permiso: ' + (back.get('error_description') || back.get('error')).split(/\r?\n/)[0]);
    }
    await this.requestToken({ grant_type: 'authorization_code', code: back.get('code'), redirect_uri: mailReturnUrl(), code_verifier: login.verifier }, Date.now() + DAY - 60000);
    return true;
  }

  async requestToken(body, until) {
    const res = await fetch(LOGIN + 'token', { method: 'POST', body: new URLSearchParams({ client_id: this.clientId, scope: SCOPE, ...body }) });
    const r = await res.json().catch(() => ({}));
    if (!res.ok || !r.access_token) {
      if (r.error === 'invalid_grant' && body.grant_type === 'refresh_token') { this.disconnect(); throw new AuthNeeded(); }
      throw new Error('Microsoft no ha dado permiso: ' + (r.error_description || r.error || res.status).toString().split(/\r?\n/)[0]);
    }
    this.token = { clientId: this.clientId, scope: SCOPE, access: r.access_token, expires: Date.now() + (r.expires_in - 60) * 1000, refresh: r.refresh_token || body.refresh_token, until };
    localStorage.setItem('mailToken', JSON.stringify(this.token));
  }

  disconnect() { this.token = null; this.hidden = null; localStorage.removeItem('mailToken'); }

  get(path, params, headers) { return this.call('GET', path, params, headers); }

  async call(method, path, params = {}, headers = {}, body) {
    if (!this.connected) throw new AuthNeeded();
    if (Date.now() >= this.token.expires) await this.requestToken({ grant_type: 'refresh_token', refresh_token: this.token.refresh }, this.token.until);
    const query = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    const res = await fetch(`${GRAPH}${path}?${query}`, {
      method, body: body && JSON.stringify(body),
      headers: { Authorization: 'Bearer ' + this.token.access, ...(body && { 'Content-Type': 'application/json' }), ...headers },
    });
    if (res.status === 401) { this.disconnect(); throw new AuthNeeded(); }
    if (!res.ok) {
      const detail = await res.json().catch(() => null);
      throw Object.assign(new Error('El correo ha respondido con un error: ' + (detail?.error?.message || res.status)), { status: res.status });
    }
    return res.json();
  }

  async hiddenFolders() {
    this.hidden ||= new Set((await Promise.all(HIDDEN.map(f => this.get('mailFolders/' + f, { $select: 'id' })))).map(f => f.id));
    return this.hidden;
  }

  // q: { unread, from, about, range, limit }. Devuelve { mails, total, loose, partial }.
  find(q) { return withFallback(q, x => this.search(x)); }

  async search(q) {
    if (!q.from.length && !q.about.length) {
      const r = await this.get('mailFolders/inbox/messages', { ...this.filter(q), $top: q.limit, $count: 'true' });
      const mails = r.value.map(fromGraph);
      return { mails, total: r['@odata.count'] ?? mails.length };
    }
    const hidden = await this.hiddenFolders();
    const keep = list => list.filter(m => !hidden.has(m.folder) && inRange(m, q.range) && (!q.unread || !m.read));
    let mails = [];
    let partial = false;
    if (!q.about.length && (q.range || q.unread)) {
      // Por remitente en unas fechas: se recorren todos los correos de esas fechas (hasta 1000).
      for (let page = 0; ; page++) {
        const r = await this.get('messages', { ...this.filter(q), $top: 250, $skip: page * 250 });
        mails.push(...keep(r.value.map(fromGraph)).filter(m => fromMatches(m, q)));
        if (!r['@odata.nextLink']) break;
        if (page === 3) { partial = true; break; }
      }
    } else {
      // Solo letras y números, para que nada de lo dicho se interprete como parte de la consulta.
      const safe = w => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      const day = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const kql = [...q.from.map(w => 'from:' + safe(w)), ...q.about.map(safe),
        ...(q.range ? [`received>=${day(addDays(q.range.from, -1))}`, `received<=${day(addDays(q.range.to, 1))}`] : [])].join(' AND ');
      const r = await this.get('messages', { $search: `"${kql}"`, $select: FIELDS, $top: 250 });
      mails = keep(r.value.map(fromGraph)).sort((a, b) => b.date - a.date);
      partial = !!r['@odata.nextLink'];
    }
    return { mails: mails.slice(0, q.limit), total: mails.length, partial };
  }

  filter(q) {
    const from = q.range ? q.range.from.toISOString() : '1970-01-01T00:00:00Z';
    // El orden importa: Microsoft exige que la fecha por la que se ordena vaya la primera.
    return {
      $filter: `receivedDateTime ge ${from}${q.range ? ` and receivedDateTime lt ${q.range.to.toISOString()}` : ''}${q.unread ? ' and isRead eq false' : ''}`,
      $orderby: 'receivedDateTime desc', $select: FIELDS,
    };
  }

  // Envía a la papelera (Eliminados), de donde se pueden recuperar.
  async trash(ids) {
    for (const id of ids) {
      try { await this.call('POST', 'messages/' + encodeURIComponent(id) + '/move', {}, {}, { destinationId: 'deleteditems' }); } catch (e) {
        if (e.status !== 404) throw e;   // 404: ya no estaba ahí, por ejemplo al repetir tras un corte
      }
    }
  }

  // Leerlo aquí no lo marca como leído.
  async body(id) {
    const r = await this.get('messages/' + encodeURIComponent(id), { $select: 'body,uniqueBody' }, { Prefer: 'outlook.body-content-type="text"' });
    return cleanBody(r.uniqueBody?.content || '') || cleanBody(r.body?.content || '');
  }
}

function fromGraph(m) {
  const who = m.from?.emailAddress || {};
  return {
    id: m.id, subject: m.subject || '(sin asunto)', from: who.name || who.address || 'remitente desconocido', address: who.address || '',
    date: new Date(m.receivedDateTime), read: m.isRead, preview: cleanBody(m.bodyPreview || ''), folder: m.parentFolderId,
  };
}

export class DemoMail {
  constructor() {
    this.connected = true;
    const today = midnight(new Date());
    const mail = (id, from, address, subject, d, min, read, text) => ({ id, from, address, subject, date: atMinutes(addDays(today, d), min), read, preview: text.slice(0, 200), text });
    this.mails = [
      mail('1', 'Marta Ruiz', 'marta@example.com', 'Cena del sábado', 0, 1, false, 'Hola:\n\n¿Te viene bien quedar a las nueve? He reservado mesa para seis.\n\nUn beso,\nMarta'),
      mail('2', 'Banco Ejemplo', 'avisos@example.com', 'Tu extracto ya está disponible', -1, 1100, false, 'Ya puedes consultar el extracto de este mes en https://example.com/extracto?id=123.'),
      mail('3', 'Luz y Gas', 'facturas@example.com', 'Factura de la luz', -2, 600, true, 'Tu factura de este mes es de 48,20 euros. Se cargará en tu cuenta del banco en cinco días.'),
      mail('4', 'Luis García', 'luis@example.com', 'Fotos del viaje', -5, 700, true, 'Te paso las fotos. ' + 'Esta es una frase larga para probar la lectura. '.repeat(25)),
      mail('5', 'Marta Ruiz', 'marta@example.com', 'Receta', -9, 700, true, 'La receta que me pediste: patatas, huevos y cebolla.'),
    ];
  }
  find(q) {
    return withFallback(q, async x => {
      const all = this.mails.filter(m => inRange(m, x.range) && (!x.unread || !m.read) && fromMatches(m, x) && has(`${m.from} ${m.subject} ${m.text}`, x.about));
      return { mails: all.slice(0, x.limit), total: all.length };
    });
  }
  async trash(ids) { this.mails = this.mails.filter(m => !ids.includes(m.id)); }
  async body(id) { return cleanBody(this.mails.find(m => m.id === id).text); }
}
