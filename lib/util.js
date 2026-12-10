import { db, transaction } from './db.js';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function json(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

export function readJson(req, limit = 120_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, 'La solicitud es demasiado grande.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(new HttpError(400, 'El cuerpo de la solicitud no es valido.'));
        }
        resolve(parsed);
      } catch {
        reject(new HttpError(400, 'El cuerpo de la solicitud no es un JSON valido.'));
      }
    });
    req.on('error', reject);
  });
}

export function vStr(value, field, { min = 1, max = 160, required = true } = {}) {
  const text = value === undefined || value === null ? '' : String(value).trim();
  if (required && text.length < min) {
    throw new HttpError(400, `El campo "${field}" es obligatorio.`);
  }
  if (!required && !text) return '';
  if (text.length < min) {
    throw new HttpError(400, `El campo "${field}" debe tener al menos ${min} caracteres.`);
  }
  if (text.length > max) {
    throw new HttpError(400, `El campo "${field}" no puede superar los ${max} caracteres.`);
  }
  return text;
}

export function vEmail(value) {
  const email = vStr(value, 'correo electronico', { max: 160 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw new HttpError(400, 'Ingresa un correo electronico valido.');
  }
  return email;
}

export function vDate(value, field = 'fecha', { required = true } = {}) {
  if (!required && (value === undefined || value === null || value === '')) return '';
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw new HttpError(400, `El campo "${field}" debe tener el formato AAAA-MM-DD.`);
  }
  const parsed = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
    throw new HttpError(400, `El campo "${field}" no es una fecha valida.`);
  }
  return text;
}

export function vTime(value, field = 'hora', { required = false } = {}) {
  if (!required && (value === undefined || value === null || value === '')) return '';
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) throw new HttpError(400, `El campo "${field}" debe tener el formato HH:MM.`);
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) {
    throw new HttpError(400, `El campo "${field}" no es una hora valida.`);
  }
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function vInt(value, field, { min = -Infinity, max = Infinity, required = true } = {}) {
  if (!required && (value === undefined || value === null || value === '')) return null;
  const num = Number(value);
  if (!Number.isInteger(num)) throw new HttpError(400, `El campo "${field}" debe ser un numero entero.`);
  if (num < min || num > max) {
    throw new HttpError(400, `El campo "${field}" debe estar entre ${min} y ${max}.`);
  }
  return num;
}

export function vEnum(value, field, allowed) {
  const text = String(value || '').trim();
  if (!allowed.includes(text)) {
    throw new HttpError(400, `El campo "${field}" no es valido.`);
  }
  return text;
}

export function vBool(value) {
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  return false;
}

export function vColor(value) {
  const text = String(value || '').trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(text)) {
    throw new HttpError(400, 'El color debe tener el formato #RRGGBB.');
  }
  return text.toLowerCase();
}

export function parseId(value, field = 'id') {
  return vInt(value, field, { min: 1, max: 2_147_483_647 });
}

export async function getSettings() {
  const rows = await db.prepare('SELECT clave, valor FROM settings').all();
  return Object.fromEntries(rows.map((r) => [r.clave, r.valor]));
}

export const PUBLIC_SETTING_KEYS = [
  'muni_nombre',
  'muni_siglas',
  'muni_direccion',
  'muni_telefono',
  'muni_correo',
  'muni_horario',
  'requerir_ubicacion',
  'requerir_biometria',
  'oficina_lat',
  'oficina_lng',
  'radio_m',
  'muni_logo',
  'muni_fondo',
  'contraste_color',
];

export async function publicSettings() {
  const all = await getSettings();
  return Object.fromEntries(PUBLIC_SETTING_KEYS.map((key) => [key, all[key] ?? '']));
}

export async function saveSettings(values) {
  await transaction(async (tx) => {
    const statement = tx.prepare(
      'INSERT INTO settings (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor',
    );
    for (const [key, value] of Object.entries(values)) {
      await statement.run(key, String(value));
    }
  });
}

export function toPublicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    dni: row.dni,
    codigo_practicante: row.codigo_practicante ?? '',
    nombres: row.nombres,
    apellidos: row.apellidos,
    nombre_completo: `${row.nombres} ${row.apellidos}`,
    email: row.email,
    rol: row.rol,
    area_id: row.area_id ?? null,
    area_nombre: row.area_nombre ?? null,
    area_color: row.area_color ?? null,
    schedule_id: row.schedule_id ?? null,
    horario_nombre: row.horario_nombre ?? null,
    hora_entrada: row.hora_entrada ?? null,
    hora_salida: row.hora_salida ?? null,
    tolerancia_min: row.tolerancia_min ?? null,
    dias: row.dias ? String(row.dias).split(',').map(Number) : [],
    telefono: row.telefono ?? '',
    universidad: row.universidad ?? '',
    carrera: row.carrera ?? '',
    fecha_inicio: row.fecha_inicio ?? null,
    fecha_fin: row.fecha_fin ?? null,
    estado: row.estado,
    created_at: row.created_at,
  };
}

export function csvEscape(value) {
  const text = value === undefined || value === null ? '' : String(value);
  if (/[",\r\n;]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(headers, rows) {
  const lines = [headers, ...rows].map((row) => row.map(csvEscape).join(','));
  return `\uFEFF${lines.join('\r\n')}`;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function round1(value) {
  return Math.round((Number(value) || 0) * 10) / 10;
}

export function monthStart(date) {
  return `${String(date).slice(0, 7)}-01`;
}

export function timeNow() {
  return new Date().toISOString();
}
