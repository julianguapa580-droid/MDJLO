/* AsisteMuni · utilidades de la aplicación */

export const state = {
  user: null,
  muni: null,
  ahora: null,
  hoy: '',
  tz: 'America/Lima',
  offset: 0,
  installPrompt: null,
  pendingCount: 0,
  onUnauthorized: null,
};

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function api(path, { method = 'GET', body, quiet = false } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.', 0);
  }

  const contentType = response.headers.get('content-type') || '';
  let data = null;
  if (contentType.includes('application/json')) {
    data = await response.json().catch(() => null);
  } else {
    data = await response.text().catch(() => '');
  }

  if (!response.ok) {
    if (response.status === 401 && !quiet) state.onUnauthorized?.();
    throw new ApiError(
      (data && data.error) || 'No se pudo completar la solicitud. Inténtalo nuevamente.',
      response.status,
      data,
    );
  }
  return data;
}

export function qs(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, value);
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export async function downloadFile(path, filename) {
  let response;
  try {
    response = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
  } catch {
    throw new ApiError('No hay conexión con el servidor.', 0);
  }
  if (!response.ok) {
    let message = 'No se pudo descargar el archivo.';
    try {
      const data = await response.json();
      message = data.error || message;
    } catch {
      /* noop */
    }
    throw new ApiError(message, response.status);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/* ------------------------------------------------------------------ iconos */
const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  'user-check': '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 12.5-4.5"/><path d="m16 19 2 2 4-4"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/>',
  'file-check': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="m9 15 2 2 4-4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  'check-circle': '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
  'x-circle': '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
  alert: '<path d="M10.3 3.6 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'chevron-right': '<path d="m9 6 6 6-6 6"/>',
  'arrow-right': '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  'arrow-left': '<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>',
  'arrow-up-right': '<path d="M7 17 17 7M8 7h9v9"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  building: '<path d="M3 21h18"/><path d="M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/><path d="M10 21v-3h4v3"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  printer: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/>',
  briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/><path d="M2 13h20"/>',
  award: '<circle cx="12" cy="8" r="6"/><path d="M8.2 13.3 7 22l5-3 5 3-1.2-8.7"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.9.34 1.78.65 2.62a2 2 0 0 1-.45 2.11L8 9.91a16 16 0 0 0 6 6l1.46-1.31a2 2 0 0 1 2.11-.45c.84.31 1.72.53 2.62.65A2 2 0 0 1 22 16.92Z"/>',
  smartphone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  'eye-off': '<path d="m3 3 18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.5 10.5 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.2 3.2"/><path d="M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10.5 10.5 0 0 0 4.1-.8"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/>',
  spark: '<path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3Z"/><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z"/>',
  chart: '<path d="M3 3v18h18"/><path d="m7 14 4-4 3 3 5-6"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/>',
  'wifi-off': '<path d="m2 2 20 20"/><path d="M8.5 8.5a11 11 0 0 1 12 2"/><path d="M5 12a11 11 0 0 1 3-2"/><path d="M8.5 15.5a5 5 0 0 1 7 0"/><path d="M12 19h.01"/>',
  home: '<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M9 22V12h6v10"/>',
  clipboard: '<rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 4V2h6v2"/><path d="M9 9h6M9 13h6M9 17h4"/>',
  coffee: '<path d="M18 8h1a3 3 0 0 1 0 6h-1"/><path d="M3 8h15v6a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5Z"/><path d="M6 2v3M10 2v3M14 2v3"/>',
};

export function icon(name, className = 'icon') {
  const paths = ICONS[name] || ICONS.info;
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

/* ------------------------------------------------------------------ formato */
export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function capitalize(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

export function parseLocalDate(date) {
  if (!date) return null;
  const [y, m, d] = String(date).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

const dateShortFmt = new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'short' });
const dateLongFmt = new Intl.DateTimeFormat('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
const dateFullFmt = new Intl.DateTimeFormat('es-PE', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const weekdayFmt = new Intl.DateTimeFormat('es-PE', { weekday: 'short' });
const monthFmt = new Intl.DateTimeFormat('es-PE', { month: 'short' });
const monthLongFmt = new Intl.DateTimeFormat('es-PE', { month: 'long' });

export function fmtDateShort(date) {
  const d = parseLocalDate(date);
  return d ? dateShortFmt.format(d).replace('.', '') : '—';
}

export function fmtDateLong(date) {
  const d = parseLocalDate(date);
  return d ? capitalize(dateLongFmt.format(d)) : '—';
}

export function fmtDateFull(date) {
  const d = parseLocalDate(date);
  return d ? capitalize(dateFullFmt.format(d)) : '—';
}

export function weekdayShort(date) {
  const d = parseLocalDate(date);
  return d ? weekdayFmt.format(d).replace('.', '') : '';
}

export function monthShort(date) {
  const d = parseLocalDate(date);
  return d ? monthFmt.format(d).replace('.', '') : '';
}

export function monthLong(date) {
  const d = parseLocalDate(date);
  return d ? monthLongFmt.format(d) : '';
}

export function fmtTime(value) {
  if (!value) return '—';
  return String(value).slice(0, 5);
}

export function humanHours(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  if (total === 0) return '0 h';
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m} min`;
  if (!m) return `${h} h`;
  return `${h} h ${m} min`;
}

export function decimalHours(minutes) {
  return (Math.max(0, Number(minutes) || 0) / 60).toFixed(1);
}

export function fmtNumber(value, decimals = 0) {
  return new Intl.NumberFormat('es-PE', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number(value) || 0);
}

export function initials(person) {
  const nombres = person?.nombres || '';
  const apellidos = person?.apellidos || '';
  if (nombres || apellidos) {
    return `${nombres.charAt(0)}${apellidos.charAt(0)}`.toUpperCase();
  }
  const name = person?.nombre_completo || person?.name || '';
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('')
    .toUpperCase();
}

const AVATAR_PALETTE = [
  ['#e4f1eb', '#0a463a'],
  ['#f7eccb', '#6b4b00'],
  ['#e8edf8', '#1849a9'],
  ['#f4e9e4', '#8f3f24'],
  ['#ebe9fe', '#4a2b9c'],
  ['#e6f4f2', '#0f5c54'],
  ['#fde8ef', '#9c1c4b'],
  ['#eef1e4', '#4c5c1c'],
];

export function avatar(person, size = '') {
  const name = person?.nombre_completo || `${person?.nombres || ''} ${person?.apellidos || ''}`.trim();
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  const [bg, fg] = AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
  return `<span class="avatar ${size}" style="background:${bg};color:${fg}">${escapeHtml(initials(person))}</span>`;
}

export function personName(person) {
  return person?.nombre_completo || `${person?.nombres || ''} ${person?.apellidos || ''}`.trim();
}

export const ROLE_LABEL = {
  admin: 'Administración',
  supervisor: 'Supervisión',
  practicante: 'Practicante',
};

const ESTADO_LABEL = {
  presente: 'Presente',
  tarde: 'Tardanza',
  falta: 'Falta',
  justificado: 'Justificado',
  permiso: 'Permiso',
  activo: 'Activo',
  inactivo: 'Inactivo',
  pendiente: 'Pendiente',
  aprobado: 'Aprobado',
  rechazado: 'Rechazado',
  descanso: 'Descanso',
  fuera: 'Fuera de periodo',
  futuro: 'Próximo',
  'sin-registro': 'Sin marcación',
  'en-oficina': 'En oficina',
};

const ESTADO_CLASS = {
  presente: 'presente',
  tarde: 'tarde',
  falta: 'falta',
  justificado: 'justificado',
  permiso: 'permiso',
  activo: 'activo',
  inactivo: 'inactivo',
  pendiente: 'pendiente',
  aprobado: 'aprobado',
  rechazado: 'rechazado',
  descanso: 'descanso',
  fuera: 'fuera',
  futuro: 'futuro',
  'sin-registro': 'neutral',
};

export function estadoLabel(estado) {
  return ESTADO_LABEL[estado] || capitalize(String(estado || '').replaceAll('-', ' '));
}

export function badge(estado, text = null, extraClass = '') {
  const cls = ESTADO_CLASS[estado] || 'neutral';
  return `<span class="badge badge-${cls} ${extraClass}">${escapeHtml(text || estadoLabel(estado))}</span>`;
}

export function daysLabel(dias) {
  const list = Array.isArray(dias) ? dias : String(dias || '').split(',').map(Number).filter(Boolean);
  if (!list.length) return 'Sin horario';
  if (list.length === 7) return 'Todos los días';
  const names = ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  if (list.join(',') === '1,2,3,4,5') return 'Lun a Vie';
  if (list.join(',') === '1,2,3,4,5,6') return 'Lun a Sáb';
  return list.map((d) => names[d] || '').join(', ');
}

export function greeting() {
  const now = officialNow();
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: state.tz, hour: '2-digit', hourCycle: 'h23' }).format(now));
  if (hour < 12) return 'Buenos días';
  if (hour < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

export function officialNow() {
  return new Date(Date.now() - state.offset);
}

export function officialTime() {
  const now = officialNow();
  return {
    time: new Intl.DateTimeFormat('es-PE', {
      timeZone: state.tz,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(now),
    seconds: new Intl.DateTimeFormat('es-PE', {
      timeZone: state.tz,
      second: '2-digit',
    }).format(now),
    date: new Intl.DateTimeFormat('en-CA', {
      timeZone: state.tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now),
  };
}

export function setSession(data) {
  if (data.user) state.user = data.user;
  if (data.muni) state.muni = data.muni;
  if (data.ahora) {
    state.ahora = data.ahora;
    state.hoy = data.ahora.date;
    state.tz = data.ahora.tz || 'America/Lima';
    state.offset = Date.now() - Date.parse(data.ahora.iso);
  }
}

export function updateClockOffset(ahora) {
  if (!ahora?.iso) return;
  state.ahora = ahora;
  state.hoy = ahora.date;
  state.tz = ahora.tz || state.tz;
  state.offset = Date.now() - Date.parse(ahora.iso);
}

/* ------------------------------------------------------------------ toasts */
export function toast(message, type = 'success', title = '') {
  const stack = document.getElementById('toast-root');
  if (!stack) return;
  const iconName = {
    success: 'check-circle',
    error: 'x-circle',
    warn: 'alert',
    info: 'info',
  }[type] || 'info';
  const node = document.createElement('div');
  node.className = `toast ${type}`;
  node.innerHTML = `${icon(iconName)}<div>${title ? `<strong>${escapeHtml(title)}</strong><br>` : ''}${escapeHtml(message)}</div>`;
  stack.appendChild(node);
  const remove = () => {
    node.classList.add('leaving');
    setTimeout(() => node.remove(), 220);
  };
  node.addEventListener('click', remove);
  setTimeout(remove, 4600);
}

/* ------------------------------------------------------------------ modales */
let scrollLock = 0;

function lockScroll() {
  scrollLock += 1;
  document.body.style.overflow = 'hidden';
}

function unlockScroll() {
  scrollLock = Math.max(0, scrollLock - 1);
  if (scrollLock === 0) document.body.style.overflow = '';
}

export function openModal({ title, subtitle = '', body = '', footer = '', size = '', onMount, onClose }) {
  const root = document.getElementById('modal-root');
  if (!root) return { close() {}, root: null };
  const titleId = `modal-title-${Math.random().toString(36).slice(2, 8)}`;
  root.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal ${size}" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
        <div class="modal-head">
          <div>
            <h2 id="${titleId}">${escapeHtml(title)}</h2>
            ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
          </div>
          <button class="modal-close" type="button" data-close aria-label="Cerrar">${icon('x')}</button>
        </div>
        <div class="modal-body">${body}</div>
        ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
      </div>
    </div>`;
  lockScroll();

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    root.innerHTML = '';
    unlockScroll();
    onClose?.();
  };
  const onKey = (event) => {
    if (event.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);

  const backdrop = root.querySelector('.modal-backdrop');
  backdrop?.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) close();
  });
  root.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', close));

  setTimeout(() => {
    const target = root.querySelector('.modal-body input:not([type="hidden"]), .modal-body select, .modal-body textarea, .modal-foot .btn-primary, .modal-body button');
    target?.focus();
  }, 30);

  onMount?.(root, close);
  return { root, close };
}

export function confirmDialog({
  title = '¿Confirmas esta acción?',
  message = '',
  confirmText = 'Confirmar',
  cancelText = 'Cancelar',
  danger = false,
}) {
  return new Promise((resolve) => {
    let settled = false;
    const modal = openModal({
      title,
      body: `<p style="font-size:13px;line-height:1.6;color:var(--muted);margin:0">${escapeHtml(message)}</p>`,
      footer: `<button class="btn btn-secondary" type="button" data-close>${escapeHtml(cancelText)}</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="button" id="confirm-action">${escapeHtml(confirmText)}</button>`,
      onClose: () => {
        if (!settled) resolve(false);
      },
    });
    modal.root?.querySelector('#confirm-action')?.addEventListener('click', () => {
      settled = true;
      modal.close();
      resolve(true);
    });
  });
}

export function openDrawer({ title = '', body = '', onMount, onClose }) {
  const root = document.getElementById('modal-root');
  if (!root) return { close() {}, root: null };
  root.innerHTML = `
    <div class="drawer-backdrop"></div>
    <aside class="drawer" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="drawer-head">
        <strong style="font-size:13px;letter-spacing:-.01em">${escapeHtml(title)}</strong>
        <button class="modal-close" type="button" data-close aria-label="Cerrar">${icon('x')}</button>
      </div>
      <div class="drawer-body">${body}</div>
    </aside>`;
  lockScroll();
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    root.innerHTML = '';
    unlockScroll();
    onClose?.();
  };
  const onKey = (event) => {
    if (event.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);
  root.querySelector('.drawer-backdrop')?.addEventListener('click', close);
  root.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', close));
  onMount?.(root, close);
  return { root, close };
}

/* ------------------------------------------------------------------ formularios */
export function formValues(form) {
  const values = {};
  const data = new FormData(form);
  for (const [key, value] of data.entries()) {
    values[key] = typeof value === 'string' ? value.trim() : value;
  }
  form.querySelectorAll('input[type="checkbox"][name]').forEach((input) => {
    values[input.name] = input.checked;
  });
  return values;
}

export function setButtonLoading(button, loading) {
  if (!button) return;
  button.disabled = loading;
  button.classList.toggle('loading', loading);
}

export function showFormError(form, message) {
  let box = form.querySelector('.form-error');
  if (!box) {
    box = document.createElement('div');
    box.className = 'login-error form-error show';
    box.style.marginBottom = '4px';
    form.prepend(box);
  }
  box.innerHTML = `${icon('alert')}<span>${escapeHtml(message)}</span>`;
  box.classList.add('show');
  box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

export function clearFormError(form) {
  form.querySelector('.form-error')?.remove();
}

/* ------------------------------------------------------------------ gráficos */
export function chartBars(series, { today = state.hoy, labelMode = 'weekday', showLegend = true } = {}) {
  if (!series || !series.length) {
    return '<div class="chart-empty">Sin datos en el periodo seleccionado.</div>';
  }
  const keys = ['presente', 'tarde', 'justificado', 'permiso', 'falta'];
  const totals = series.map((row) => keys.reduce((sum, key) => sum + (Number(row[key]) || 0), 0));
  const max = Math.max(1, ...totals);
  const maxHeight = 128;
  const bars = series
    .map((row, index) => {
      const total = totals[index];
      const segments = keys
        .map((key) => {
          const count = Number(row[key]) || 0;
          if (!count) return '';
          const height = Math.max(2, Math.round((count / max) * maxHeight));
          return `<span class="chart-seg ${key}" style="height:${height}px" title="${estadoLabel(key)}: ${count}"></span>`;
        })
        .join('');
      const isToday = row.fecha === today;
      const label =
        labelMode === 'day'
          ? String(Number(String(row.fecha).slice(8, 10)))
          : weekdayShort(row.fecha).slice(0, 3);
      return `<div class="chart-col" title="${escapeHtml(fmtDateShort(row.fecha))}: ${total} marcación(es)">
        <div class="chart-bars">${segments || '<span class="chart-seg" style="height:2px;background:#e4dfd2"></span>'}</div>
        <span class="chart-label ${isToday ? 'today' : ''}">${escapeHtml(label)}</span>
      </div>`;
    })
    .join('');
  const legend = showLegend
    ? `<div class="chart-legend">
        <span><i class="legend-dot" style="background:#2f8f71"></i>Presente</span>
        <span><i class="legend-dot" style="background:var(--gold)"></i>Tardanza</span>
        <span><i class="legend-dot" style="background:#8db9e8"></i>Justificado</span>
        <span><i class="legend-dot" style="background:#e2a29a"></i>Falta</span>
      </div>`
    : '';
  return `<div class="chart">${bars}</div>${legend}`;
}

export function ring(pct, label = 'cumplido') {
  const value = Math.max(0, Math.min(100, Number(pct) || 0));
  const circumference = 2 * Math.PI * 44;
  const dash = (value / 100) * circumference;
  return `<div class="ring">
    <svg viewBox="0 0 104 104" aria-hidden="true">
      <circle class="ring-track" cx="52" cy="52" r="44" fill="none" stroke-width="8"/>
      <circle class="ring-fill" cx="52" cy="52" r="44" fill="none" stroke-width="8"
        stroke-linecap="round" stroke-dasharray="${dash.toFixed(1)} ${circumference.toFixed(1)}"/>
    </svg>
    <div class="ring-center"><div><strong>${Math.round(value)}%</strong><small>${escapeHtml(label)}</small></div></div>
  </div>`;
}

export function progress(pct, className = '') {
  const value = Math.max(0, Math.min(100, Number(pct) || 0));
  return `<div class="progress ${className}"><span style="width:${value}%"></span></div>`;
}

export function emptyState(iconName, title, text, action = '') {
  return `<div class="empty">
    <div class="empty-icon">${icon(iconName)}</div>
    <h3>${escapeHtml(title)}</h3>
    <p>${escapeHtml(text)}</p>
    ${action ? `<div style="margin-top:14px">${action}</div>` : ''}
  </div>`;
}

export function loadingView(kind = 'default') {
  if (kind === 'practicante') {
    return `<div class="loading-view">
      <div class="skeleton" style="height:42px;width:280px"></div>
      <div class="skeleton" style="height:230px;border-radius:14px"></div>
      <div class="loading-split"><div class="skeleton"></div><div class="skeleton"></div></div>
    </div>`;
  }
  return `<div class="loading-view">
    <div class="skeleton" style="height:44px;width:260px"></div>
    <div class="loading-kpis">
      <div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>
    </div>
    <div class="loading-split"><div class="skeleton"></div><div class="skeleton"></div></div>
  </div>`;
}

export function debounce(fn, delay = 280) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

const GEO_ERROR_CODES = { 1: 'denied', 2: 'unavailable', 3: 'timeout' };

const pendingNativeLocations = new Map();
if (typeof window !== 'undefined') {
  window.__asisteLocationResolve = (id, payload) => {
    const finish = pendingNativeLocations.get(id);
    if (!finish) return;
    pendingNativeLocations.delete(id);
    finish(payload);
  };
}

/**
 * Pide la ubicación con alta precisión y devuelve un resultado detallado para
 * poder explicar al usuario qué debe activar (permiso, GPS o conexión segura).
 */
export function requestPosition({ timeout = 20000, maximumAge = 0 } = {}) {
  return new Promise((resolve) => {
    if (isNativeAndroidApp() && typeof window.Android?.requestLocation === 'function') {
      const id = `loc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const timer = setTimeout(() => {
        if (!pendingNativeLocations.has(id)) return;
        pendingNativeLocations.delete(id);
        resolve({
          ok: false,
          code: 'timeout',
          message: 'No se pudo obtener la ubicación en tiempo real. Activa el GPS.',
        });
      }, Math.max(timeout, 14000));

      pendingNativeLocations.set(id, (payload) => {
        clearTimeout(timer);
        if (payload?.ok) {
          resolve({
            ok: true,
            lat: Number(payload.lat),
            lng: Number(payload.lng),
            accuracy: Number(payload.accuracy || 0),
            at: Date.now(),
          });
        } else {
          resolve({
            ok: false,
            code: payload?.code || 'unavailable',
            message: payload?.message || '',
          });
        }
      });

      try {
        window.Android.requestLocation(id);
      } catch {
        clearTimeout(timer);
        pendingNativeLocations.delete(id);
        resolve({ ok: false, code: 'unavailable' });
      }
      return;
    }

    if (!('geolocation' in navigator)) return resolve({ ok: false, code: 'unsupported' });
    if (window.isSecureContext === false) return resolve({ ok: false, code: 'insecure' });
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          ok: true,
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
          at: Date.now(),
        }),
      (error) =>
        resolve({
          ok: false,
          code: GEO_ERROR_CODES[error?.code] || 'unavailable',
          message: error?.message || '',
        }),
      { enableHighAccuracy: true, timeout, maximumAge },
    );
  });
}

export async function getPosition(timeout = 6000) {
  const result = await requestPosition({ timeout, maximumAge: 0 });
  return result.ok ? { lat: result.lat, lng: result.lng } : null;
}

export function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export function isNativeAndroidApp() {
  return /AsisteMuniApp\/1\.0/i.test(navigator.userAgent);
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (!/^https?:$/.test(location.protocol)) return;
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
