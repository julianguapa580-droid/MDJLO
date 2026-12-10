import crypto from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';
import { UNIVERSIDADES, INSTITUTOS, CARRERAS } from './catalogs.js';
import {
  SESSION_COOKIE,
  clearSessionCookie,
  createSession,
  hashPassword,
  parseCookies,
  readSession,
  sessionCookie,
  verifyPassword,
} from './auth.js';
import {
  HttpError,
  escapeHtml,
  getSettings,
  json,
  monthStart,
  parseId,
  publicSettings,
  readJson,
  round1,
  saveSettings,
  timeNow,
  toPublicUser,
  vBool,
  vColor,
  vDate,
  vEmail,
  vEnum,
  vInt,
  vStr,
  vTime,
} from './util.js';
import {
  addDays,
  eachDate,
  hmToMin,
  isWorkday,
  longDate,
  longDateTime,
  maxDate,
  minDate,
  minutesBetween,
  nowParts,
  scheduleMinutes,
  TZ,
} from './time.js';
import {
  dayStatus,
  monthProgress,
  recentAttendance,
  recordMinutes,
  summaryForUser,
  weekView,
  weeklySeries,
} from './stats.js';
import { createXlsx } from './xlsx.js';

const MOTIVOS = ['Salud', 'Universidad', 'Motivos familiares', 'Trámite personal', 'Otro'];
const ESTADOS = ['presente', 'tarde', 'falta', 'justificado', 'permiso'];
const EDITABLE_SETTINGS = [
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

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const BRAND_UPLOAD_DIR = join(PUBLIC_DIR, 'uploads');
const BRAND_IMAGE_TYPES = {
  'image/png': { ext: 'png', signature: (buffer) => buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
  'image/jpeg': { ext: 'jpg', signature: (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff },
  'image/webp': { ext: 'webp', signature: (buffer) => buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP' },
};

const BRAND_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function brandFilePath(settings, fallback) {
  const path = String(settings?.muni_logo || fallback || '').trim();
  if (!path.startsWith('/')) return null;
  const filePath = join(PUBLIC_DIR, path.replace(/^\/+/, ''));
  if (!filePath.startsWith(PUBLIC_DIR) || !existsSync(filePath)) return null;
  return filePath;
}

function brandVersion(filePath) {
  try {
    return Math.round(statSync(filePath).mtimeMs).toString(36);
  } catch {
    return '0';
  }
}

function sendBrandIcon(res, filePath) {
  if (!filePath) {
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  const ext = filePath.slice(filePath.lastIndexOf('.')).toLowerCase();
  const body = readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': BRAND_MIME[ext] || 'application/octet-stream',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function removeBrandImage(path) {
  const match = /^\/uploads\/(brand-[a-f0-9-]+\.(?:png|jpg|webp))$/.exec(String(path || ''));
  if (!match) return;
  const filePath = join(BRAND_UPLOAD_DIR, match[1]);
  if (existsSync(filePath)) unlinkSync(filePath);
}

const routes = [];
const webAuthnChallenges = new Map();

function route(method, path, handler, options = {}) {
  routes.push({
    method,
    path,
    segments: path.split('/').filter(Boolean),
    handler,
    auth: options.auth !== false,
    roles: options.roles || null,
  });
}

function webAuthnContext(req) {
  const origin = req.headers.origin;
  if (!origin) throw new HttpError(400, 'No se pudo validar el origen seguro de la solicitud.');
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new HttpError(400, 'El origen de la solicitud no es válido.');
  }
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    throw new HttpError(400, 'La verificación del dispositivo requiere HTTPS.');
  }
  return { origin: parsed.origin, rpID: parsed.hostname };
}

function saveWebAuthnChallenge({ id, challenge, userId, type, action = null }) {
  const now = Date.now();
  for (const [key, value] of webAuthnChallenges) {
    if (value.expiresAt < now) webAuthnChallenges.delete(key);
  }
  if (webAuthnChallenges.size > 5000) webAuthnChallenges.clear();
  webAuthnChallenges.set(id, { challenge, userId, type, action, expiresAt: now + 5 * 60_000 });
}

function consumeWebAuthnChallenge(id, user, type, action = null) {
  const record = webAuthnChallenges.get(String(id || ''));
  if (id) webAuthnChallenges.delete(String(id));
  if (!record || record.expiresAt < Date.now() || record.userId !== user.id || record.type !== type) {
    throw new HttpError(400, 'La verificación caducó. Inténtalo nuevamente.');
  }
  if (action && record.action !== action) {
    throw new HttpError(400, 'La verificación no corresponde a esta marcación. Inténtalo nuevamente.');
  }
  return record;
}

async function practitionerPunchAction(user, now = nowParts()) {
  if (user.rol !== 'practicante') throw new HttpError(403, 'Solo los practicantes pueden marcar asistencia desde la app.');
  if (user.fecha_inicio && now.date < user.fecha_inicio) throw new HttpError(400, 'Tu periodo de prácticas aún no comienza.');
  if (user.fecha_fin && now.date > user.fecha_fin) throw new HttpError(400, 'Tu periodo de prácticas ya finalizó.');
  if (!user.dias || !isWorkday(user.dias, now.date)) throw new HttpError(400, 'Hoy no es un día de prácticas según tu horario.');
  const existing = await todayRecord(user.id, now.date);
  if (existing?.entrada && existing?.salida) throw new HttpError(409, 'Ya completaste tu marcación de hoy.');
  if (existing && ['justificado', 'permiso', 'falta'].includes(existing.estado)) {
    throw new HttpError(409, 'Tu asistencia de hoy ya está registrada por Recursos Humanos.');
  }
  return existing?.entrada ? 'salida' : 'entrada';
}

function matchRoute(method, pathname) {
  const segments = pathname.split('/').filter(Boolean);
  for (const item of routes) {
    if (item.method !== method || item.segments.length !== segments.length) continue;
    const params = {};
    let matched = true;
    for (let index = 0; index < item.segments.length; index += 1) {
      const expected = item.segments[index];
      const actual = segments[index];
      if (expected.startsWith(':')) {
        params[expected.slice(1)] = decodeURIComponent(actual);
      } else if (expected !== actual) {
        matched = false;
        break;
      }
    }
    if (matched) return { route: item, params };
  }
  return null;
}

async function fullUser(id) {
  return db
    .prepare(
      `SELECT u.*, a.nombre AS area_nombre, a.color AS area_color,
              a.responsable AS area_responsable,
              s.nombre AS horario_nombre, s.hora_entrada, s.hora_salida,
              s.tolerancia_min, COALESCE(NULLIF(u.dias_asistencia, ''), s.dias) AS dias
       FROM users u
       LEFT JOIN areas a ON a.id = u.area_id
       LEFT JOIN schedules s ON s.id = u.schedule_id
       WHERE u.id = ?`,
    )
    .get(id);
}

async function fullUserByEmail(email) {
  return db
    .prepare(
      `SELECT u.*, a.nombre AS area_nombre, a.color AS area_color,
              s.nombre AS horario_nombre, s.hora_entrada, s.hora_salida,
              s.tolerancia_min, COALESCE(NULLIF(u.dias_asistencia, ''), s.dias) AS dias
       FROM users u
       LEFT JOIN areas a ON a.id = u.area_id
       LEFT JOIN schedules s ON s.id = u.schedule_id
       WHERE u.email = ? COLLATE NOCASE`,
    )
    .get(email);
}

async function requireUser(req, roles = null) {
  const session = readSession(req);
  if (!session) throw new HttpError(401, 'Tu sesión expiró. Vuelve a ingresar.');
  const user = await fullUser(session.uid);
  if (!user || user.estado !== 'activo') {
    throw new HttpError(401, 'Tu cuenta ya no está activa. Comunícate con Recursos Humanos.');
  }
  if (roles && !roles.includes(user.rol)) {
    throw new HttpError(403, 'No tienes permisos para realizar esta acción.');
  }
  return user;
}

function assertSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  try {
    const parsed = new URL(origin);
    if (parsed.host !== req.headers.host) {
      throw new HttpError(403, 'Origen no permitido.');
    }
  } catch {
    throw new HttpError(403, 'Origen no permitido.');
  }
}

function scopeClause(actor, alias = 'u') {
  if (actor.rol === 'supervisor' && actor.area_id) {
    return { sql: ` AND ${alias}.area_id = ?`, params: [actor.area_id] };
  }
  return { sql: '', params: [] };
}

function assertPractitionerAccess(actor, target) {
  if (!target || target.rol !== 'practicante') {
    throw new HttpError(404, 'Practicante no encontrado.');
  }
  if (actor.rol === 'practicante' && actor.id !== target.id) {
    throw new HttpError(403, 'No puedes acceder a la información de otro practicante.');
  }
  if (actor.rol === 'supervisor' && actor.area_id && target.area_id !== actor.area_id) {
    throw new HttpError(403, 'Ese practicante pertenece a otra área.');
  }
  return target;
}

async function getPractitioner(id) {
  return fullUser(id);
}

function assertRange(from, to, maxDays = 366) {
  if (from > to) throw new HttpError(400, 'La fecha de inicio no puede ser mayor que la fecha final.');
  if (eachDate(from, to).length > maxDays) {
    throw new HttpError(400, `El periodo no puede superar los ${maxDays} días.`);
  }
}

function parseDays(value) {
  const raw = Array.isArray(value) ? value : String(value || '').split(',');
  const days = [...new Set(raw.map(Number).filter((n) => n >= 1 && n <= 7))].sort();
  if (!days.length) throw new HttpError(400, 'Selecciona al menos un día de la semana.');
  return days.join(',');
}

function attendanceDTO(row, now) {
  const minutes = recordMinutes(row, now.date, now.minutes);
  return {
    id: row.id,
    user_id: row.user_id,
    dni: row.dni ?? '',
    nombres: row.nombres ?? '',
    apellidos: row.apellidos ?? '',
    area_id: row.area_id ?? null,
    area_nombre: row.area_nombre ?? '',
    area_color: row.area_color ?? '#0d5c4a',
    fecha: row.fecha,
    entrada: row.entrada || null,
    salida: row.salida || null,
    estado: row.estado,
    notas: row.notas || '',
    origen: row.origen,
    minutos: minutes,
    horas: round1(minutes / 60),
    lat: row.lat ?? null,
    lng: row.lng ?? null,
  };
}

/**
 * Días laborables vencidos sin marcación. Se guardan como faltas automáticas
 * para que queden registradas también en la base de datos.
 */
async function automaticAbsenceRows(person, from, to) {
  const now = nowParts();
  const start = maxDate(from, person.fecha_inicio || from);
  const end = minDate(to, now.date, person.fecha_fin || to);
  if (!start || !end || start > end) return [];

  const existing = new Set(
    (await db
      .prepare('SELECT fecha FROM attendance WHERE user_id = ? AND fecha BETWEEN ? AND ?')
      .all(person.id, start, end)
    ).map((row) => row.fecha),
  );

  const rows = [];
  for (const date of eachDate(start, end)) {
    if (existing.has(date) || dayStatus(person, date, null) !== 'falta') continue;
    const saved = await upsertAttendance(person.id, date, {
      entrada: null,
      salida: null,
      estado: 'falta',
      notas: 'Sin marcación de asistencia.',
      origen: 'automatico',
    });
    rows.push({
      id: saved.id,
      user_id: person.id,
      dni: person.dni ?? '',
      nombres: person.nombres ?? '',
      apellidos: person.apellidos ?? '',
      area_id: person.area_id ?? null,
      area_nombre: person.area_nombre ?? '',
      area_color: person.area_color ?? '#0d5c4a',
      fecha: date,
      entrada: null,
      salida: null,
      estado: 'falta',
      notas: 'Sin marcación de asistencia.',
      origen: saved.origen,
      minutos: 0,
      horas: 0,
      lat: null,
      lng: null,
      automatico: true,
    });
  }
  return rows;
}

async function listAreas() {
  return (await db
    .prepare(
      `SELECT a.id, a.nombre, a.responsable, a.descripcion, a.color,
              COUNT(u.id) AS practicantes
       FROM areas a
       LEFT JOIN users u ON u.area_id = a.id AND u.rol = 'practicante' AND u.estado = 'activo'
       GROUP BY a.id, a.nombre, a.responsable, a.descripcion, a.color
       ORDER BY a.nombre`,
    )
    .all()).map((row) => ({ ...row, practicantes: Number(row.practicantes) }));
}

async function listSchedules() {
  return (await db
    .prepare(
      `SELECT s.*, COUNT(u.id) AS practicantes
       FROM schedules s
       LEFT JOIN users u ON u.schedule_id = s.id AND u.rol = 'practicante' AND u.estado = 'activo'
       GROUP BY s.id, s.nombre, s.hora_entrada, s.hora_salida, s.tolerancia_min, s.dias, s.created_at
       ORDER BY s.id`,
    )
    .all()).map((row) => ({
      ...row,
      practicantes: Number(row.practicantes),
      dias: String(row.dias).split(',').map(Number),
    }));
}

async function currentMuni() {
  return publicSettings();
}

function loginAttemptKey(req, email) {
  const ip = req.socket.remoteAddress || 'local';
  return `${ip}|${email}`;
}

const attempts = new Map();

function assertLoginAllowed(key) {
  const entry = attempts.get(key);
  if (!entry) return;
  if (entry.until > Date.now()) {
    const minutes = Math.ceil((entry.until - Date.now()) / 60000);
    throw new HttpError(429, `Demasiados intentos. Vuelve a intentarlo en ${minutes} minuto(s).`);
  }
  if (entry.until <= Date.now()) attempts.delete(key);
}

function registerFailedLogin(key) {
  const entry = attempts.get(key) || { count: 0, until: 0 };
  entry.count += 1;
  if (entry.count >= 8) {
    entry.until = Date.now() + 10 * 60 * 1000;
    entry.count = 0;
  }
  attempts.set(key, entry);
  if (attempts.size > 2000) attempts.clear();
}

function distanceMeters(lat1, lon1, lat2, lon2) {
  const toRad = (value) => (value * Math.PI) / 180;
  const earth = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * earth * Math.asin(Math.sqrt(a));
}

function geofenceCheck(body, settings) {
  if (settings.requerir_ubicacion !== '1') return;
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    const error = new HttpError(
      400,
      'Esta municipalidad requiere verificar tu ubicación. Activa el GPS de tu celular y vuelve a intentarlo.',
    );
    error.code = 'UBICACION_REQUERIDA';
    throw error;
  }

  const officeLatRaw = String(settings.oficina_lat ?? '').trim();
  const officeLngRaw = String(settings.oficina_lng ?? '').trim();
  // Sin coordenadas configuradas solo se exige capturar la ubicación.
  if (!officeLatRaw || !officeLngRaw) return;

  const officeLat = Number(officeLatRaw);
  const officeLng = Number(officeLngRaw);
  if (!Number.isFinite(officeLat) || !Number.isFinite(officeLng)) return;
  const radius = Number(settings.radio_m) || 200;
  const distance = distanceMeters(lat, lng, officeLat, officeLng);
  if (distance > radius) {
    const error = new HttpError(
      400,
      `Estás a ${Math.round(distance)} m de la municipalidad. Acércate para registrar tu asistencia.`,
    );
    error.code = 'FUERA_DE_RADIO';
    throw error;
  }
}

function statusFromEntry(entry, user) {
  if (!entry || !user.hora_entrada) return 'presente';
  const limit = hmToMin(user.hora_entrada) + (Number(user.tolerancia_min) || 0);
  return hmToMin(entry) > limit ? 'tarde' : 'presente';
}

async function todayRecord(userId, date) {
  return await db.prepare('SELECT * FROM attendance WHERE user_id = ? AND fecha = ?').get(userId, date);
}

async function upsertAttendance(userId, date, values) {
  const now = timeNow();
  await db.prepare(
    `INSERT INTO attendance
      (user_id, fecha, entrada, salida, entrada_ts, salida_ts, estado, notas, lat, lng, origen, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, fecha) DO UPDATE SET
       entrada = excluded.entrada,
       salida = excluded.salida,
       entrada_ts = excluded.entrada_ts,
       salida_ts = excluded.salida_ts,
       estado = excluded.estado,
       notas = excluded.notas,
       lat = COALESCE(excluded.lat, attendance.lat),
       lng = COALESCE(excluded.lng, attendance.lng),
       origen = excluded.origen,
       updated_at = excluded.updated_at`,
  ).run(
    userId,
    date,
    values.entrada || null,
    values.salida || null,
    values.entrada ? `${date}T${values.entrada}:00` : null,
    values.salida ? `${date}T${values.salida}:00` : null,
    values.estado,
    values.notas || null,
    values.lat ?? null,
    values.lng ?? null,
    values.origen || 'manual',
    now,
    now,
  );
  return todayRecord(userId, date);
}

async function reportQuery(actor, query) {
  const now = nowParts();
  const to = query.get('to') ? vDate(query.get('to'), 'hasta') : now.date;
  const from = query.get('from') ? vDate(query.get('from'), 'desde') : monthStart(now.date);
  assertRange(from, to);

  const areaId = query.get('areaId') ? vInt(query.get('areaId'), 'area', { min: 1 }) : null;
  const userId = query.get('userId') ? vInt(query.get('userId'), 'practicante', { min: 1 }) : null;

  const conditions = ["u.rol = 'practicante'"];
  const params = [];

  if (actor.rol === 'supervisor' && actor.area_id) {
    conditions.push('u.area_id = ?');
    params.push(actor.area_id);
  }
  if (areaId) {
    conditions.push('u.area_id = ?');
    params.push(areaId);
  }
  if (userId) {
    conditions.push('u.id = ?');
    params.push(userId);
  }
  conditions.push('(u.fecha_inicio IS NULL OR u.fecha_inicio <= ?)');
  params.push(to);
  conditions.push('(u.fecha_fin IS NULL OR u.fecha_fin >= ?)');
  params.push(from);

  const practitioners = await db
    .prepare(
      `SELECT u.*, a.nombre AS area_nombre, a.color AS area_color,
              a.responsable AS area_responsable,
              s.hora_entrada, s.hora_salida, s.tolerancia_min,
              COALESCE(NULLIF(u.dias_asistencia, ''), s.dias) AS dias
       FROM users u
       LEFT JOIN areas a ON a.id = u.area_id
       LEFT JOIN schedules s ON s.id = u.schedule_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY a.nombre, u.apellidos, u.nombres`,
    )
    .all(...params);

  const rows = await Promise.all(practitioners.map(async (practitioner) => {
    const summary = await summaryForUser(practitioner, from, to);
    return { ...toPublicUser(practitioner), ...summary };
  }));

  const totals = rows.reduce(
    (acc, row) => {
      acc.practicantes += 1;
      acc.minutos += row.minutos;
      acc.horas = round1(acc.horas + row.horas);
      acc.horasEsperadas = round1(acc.horasEsperadas + row.horasEsperadas);
      acc.diasAsistidos += row.diasAsistidos;
      acc.tardanzas += row.tardanzas;
      acc.faltas += row.faltas;
      acc.justificados += row.justificados;
      return acc;
    },
    {
      practicantes: 0,
      minutos: 0,
      horas: 0,
      horasEsperadas: 0,
      diasAsistidos: 0,
      tardanzas: 0,
      faltas: 0,
      justificados: 0,
    },
  );
  totals.cumplimiento =
    totals.horasEsperadas > 0 ? round1((totals.horas / totals.horasEsperadas) * 100) : 0;

  const chartTo = minDate(to, now.date);
  const chartFrom = maxDate(from, addDays(chartTo, -30));
  const seriesMap = new Map();
  if (chartFrom <= chartTo) {
    const seriesParams = [chartFrom, chartTo];
    const filters = [];
    if (actor.rol === 'supervisor' && actor.area_id) {
      filters.push('u.area_id = ?');
      seriesParams.push(actor.area_id);
    }
    if (areaId) {
      filters.push('u.area_id = ?');
      seriesParams.push(areaId);
    }
    if (userId) {
      filters.push('u.id = ?');
      seriesParams.push(userId);
    }
    const seriesRows = await db
      .prepare(
        `SELECT at.fecha, at.estado, COUNT(*) AS total
         FROM attendance at
         JOIN users u ON u.id = at.user_id
         WHERE u.rol = 'practicante' AND at.fecha BETWEEN ? AND ?
         ${filters.length ? `AND ${filters.join(' AND ')}` : ''}
         GROUP BY at.fecha, at.estado`,
      )
      .all(...seriesParams);
    for (const row of seriesRows) {
      if (!seriesMap.has(row.fecha)) {
        seriesMap.set(row.fecha, {
          fecha: row.fecha,
          presente: 0,
          tarde: 0,
          justificado: 0,
          permiso: 0,
          falta: 0,
        });
      }
      const item = seriesMap.get(row.fecha);
      if (item[row.estado] !== undefined) item[row.estado] = Number(row.total);
    }
  }
  const serie = [];
  if (chartFrom <= chartTo) {
    for (const date of eachDate(chartFrom, chartTo)) {
      serie.push(
        seriesMap.get(date) || {
          fecha: date,
          presente: 0,
          tarde: 0,
          justificado: 0,
          permiso: 0,
          falta: 0,
        },
      );
    }
  }

  const areasMap = new Map();
  for (const row of rows) {
    const key = row.area_id || 0;
    if (!areasMap.has(key)) {
      areasMap.set(key, {
        id: row.area_id,
        nombre: row.area_nombre || 'Sin área',
        color: row.area_color || '#0d5c4a',
        practicantes: 0,
        horas: 0,
        tardanzas: 0,
        faltas: 0,
      });
    }
    const item = areasMap.get(key);
    item.practicantes += 1;
    item.horas = round1(item.horas + row.horas);
    item.tardanzas += row.tardanzas;
    item.faltas += row.faltas;
  }

  return {
    desde: from,
    hasta: to,
    rows,
    totales: totals,
    serie,
    areas: [...areasMap.values()].sort((a, b) => b.horas - a.horas),
    graficoDesde: serie[0]?.fecha || null,
    graficoHasta: serie.at(-1)?.fecha || null,
  };
}

async function attendanceDetail(actor, from, to, areaId, userId) {
  const params = [from, to];
  const filters = [];
  if (actor.rol === 'supervisor' && actor.area_id) {
    filters.push('u.area_id = ?');
    params.push(actor.area_id);
  }
  if (areaId) {
    filters.push('u.area_id = ?');
    params.push(areaId);
  }
  if (userId) {
    filters.push('u.id = ?');
    params.push(userId);
  }
  let rows = await db
    .prepare(
      `SELECT at.*, u.dni, u.nombres, u.apellidos, u.universidad, u.carrera,
              a.nombre AS area_nombre
       FROM attendance at
       JOIN users u ON u.id = at.user_id
       LEFT JOIN areas a ON a.id = u.area_id
       WHERE u.rol = 'practicante' AND at.fecha BETWEEN ? AND ?
       ${filters.length ? `AND ${filters.join(' AND ')}` : ''}
       ORDER BY at.fecha, u.apellidos, u.nombres`,
    )
    .all(...params);

  const personFilters = ["u.rol = 'practicante'"];
  const personParams = [];
  if (actor.rol === 'supervisor' && actor.area_id) {
    personFilters.push('u.area_id = ?');
    personParams.push(actor.area_id);
  }
  if (areaId) {
    personFilters.push('u.area_id = ?');
    personParams.push(areaId);
  }
  if (userId) {
    personFilters.push('u.id = ?');
    personParams.push(userId);
  }
  const people = await db
    .prepare(
      `SELECT u.id, u.dni, u.nombres, u.apellidos, u.universidad, u.carrera,
              u.area_id, u.fecha_inicio, u.fecha_fin,
              a.nombre AS area_nombre, a.color AS area_color,
              s.hora_entrada, s.hora_salida, s.tolerancia_min,
              COALESCE(NULLIF(u.dias_asistencia, ''), s.dias) AS dias
       FROM users u
       LEFT JOIN areas a ON a.id = u.area_id
       LEFT JOIN schedules s ON s.id = u.schedule_id
       WHERE ${personFilters.join(' AND ')}`,
    )
    .all(...personParams);

  const absences = (await Promise.all(people.map((person) => automaticAbsenceRows(person, from, to)))).flat();
  rows = [...rows, ...absences].sort(
    (a, b) =>
      a.fecha.localeCompare(b.fecha) ||
      String(a.apellidos || '').localeCompare(String(b.apellidos || '')) ||
      String(a.nombres || '').localeCompare(String(b.nombres || '')),
  );

  const now = nowParts();
  return rows.map((row) => {
    const minutes = recordMinutes(row, now.date, now.minutes);
    return [
      row.dni,
      row.apellidos,
      row.nombres,
      row.area_nombre || '',
      row.universidad || '',
      row.carrera || '',
      row.fecha,
      row.entrada || '',
      row.salida || '',
      (minutes / 60).toFixed(2),
      row.estado,
      row.origen,
      row.lat ?? '',
      row.lng ?? '',
      row.notas || '',
    ];
  });
}

// ---------------------------------------------------------------- autenticación

route(
  'POST',
  '/api/auth/login',
  async ({ req, res, body }) => {
    const email = vEmail(body.email);
    const password = vStr(body.password, 'contraseña', { max: 100 });
    const key = loginAttemptKey(req, email);
    assertLoginAllowed(key);

    const row = await fullUserByEmail(email);
    if (!row || !verifyPassword(password, row.password_hash)) {
      registerFailedLogin(key);
      throw new HttpError(401, 'Correo o contraseña incorrectos.');
    }
    if (row.estado !== 'activo') {
      throw new HttpError(403, 'Tu cuenta está inactiva. Comunícate con Recursos Humanos.');
    }
    attempts.delete(key);
    res.setHeader('Set-Cookie', sessionCookie(createSession(row.id)));
    return {
      user: toPublicUser(row),
      muni: await currentMuni(),
      ahora: nowParts(),
    };
  },
  { auth: false },
);

route(
  'POST',
  '/api/auth/logout',
  async ({ res }) => {
    res.setHeader('Set-Cookie', clearSessionCookie());
    return { ok: true };
  },
  { auth: false },
);

route('GET', '/api/auth/me', async ({ user }) => ({
  user: toPublicUser(user),
  muni: await currentMuni(),
  ahora: nowParts(),
}));

route(
  'GET',
  '/api/health',
  async () => ({
    ok: true,
    app: 'asiste-muni',
    time: nowParts(),
  }),
  { auth: false },
);

route(
  'GET',
  '/favicon.ico',
  async ({ res }) => {
    sendBrandIcon(res, brandFilePath(await currentMuni(), '/icons/icon.svg'));
    return undefined;
  },
  { auth: false },
);

route(
  'GET',
  '/favicon.png',
  async ({ res }) => {
    sendBrandIcon(res, brandFilePath(await currentMuni(), '/icons/icon.svg'));
    return undefined;
  },
  { auth: false },
);

route(
  'GET',
  '/apple-touch-icon.png',
  async ({ res }) => {
    sendBrandIcon(res, brandFilePath(await currentMuni(), '/icons/apple-touch-icon.png'));
    return undefined;
  },
  { auth: false },
);

route(
  'GET',
  '/api/manifest.webmanifest',
  async ({ res }) => {
    const settings = await currentMuni();
    const logo = String(settings.muni_logo || '').trim();
    const logoFile = brandFilePath(settings, '/icons/icon.svg');
    const version = brandVersion(logoFile);
    const icons = logo
      ? [
          {
            src: `${logo}?v=${version}`,
            sizes: '512x512',
            type: logo.endsWith('.webp')
              ? 'image/webp'
              : logo.endsWith('.jpg') || logo.endsWith('.jpeg')
                ? 'image/jpeg'
                : logo.endsWith('.svg')
                  ? 'image/svg+xml'
                  : 'image/png',
            purpose: 'any',
          },
        ]
      : [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ];
    res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({
      id: '/app.html',
      name: settings.muni_nombre || 'AsisteMuni · Asistencia de Practicantes',
      short_name: settings.muni_siglas || 'AsisteMuni',
      description: 'Aplicación municipal para registrar y controlar la asistencia de practicantes.',
      start_url: '/app.html',
      scope: '/',
      display: 'standalone',
      background_color: '#f7f5ef',
      theme_color: '#092e27',
      icons,
    }));
    return undefined;
  },
  { auth: false },
);

route(
  'GET',
  '/api/publico',
  async () => {
  const now = nowParts();
  const settings = await currentMuni();
  const areas = (await listAreas()).map((area) => ({
    id: area.id,
    nombre: area.nombre,
    descripcion: area.descripcion,
    color: area.color,
    practicantes: area.practicantes,
  }));

  const practitioners = (await db
    .prepare("SELECT COUNT(*) AS n FROM users WHERE rol = 'practicante' AND estado = 'activo'")
    .get()).n;

  const monthRows = await db
    .prepare(
      `SELECT at.entrada, at.salida, at.estado
       FROM attendance at
       JOIN users u ON u.id = at.user_id
       WHERE u.rol = 'practicante' AND at.fecha BETWEEN ? AND ?`,
    )
    .all(monthStart(now.date), now.date);

  let minutesMonth = 0;
  let present = 0;
  let late = 0;
  for (const row of monthRows) {
    if (row.entrada && row.salida) minutesMonth += Math.max(0, minutesBetween(row.entrada, row.salida));
    if (row.estado === 'presente') present += 1;
    if (row.estado === 'tarde') late += 1;
  }

  const enOficina = (await db
    .prepare(
      `SELECT COUNT(*) AS n
       FROM attendance at
       JOIN users u ON u.id = at.user_id
       WHERE at.fecha = ? AND at.entrada IS NOT NULL AND at.salida IS NULL
         AND at.estado IN ('presente', 'tarde') AND u.estado = 'activo'`,
    )
    .get(now.date)).n;

  return {
    muni: settings,
    areas,
    ahora: now,
    semana: await weeklySeries(),
    stats: {
      practicantes: Number(practitioners),
      areas: areas.length,
      horasMes: round1(minutesMonth / 60),
      puntualidad: present + late > 0 ? Math.round((present / (present + late)) * 100) : 100,
      enOficina: Number(enOficina),
    },
  };
  },
  { auth: false },
);

// ---------------------------------------------------------------- panel

route('GET', '/api/dashboard', async ({ user }) => {
  const now = nowParts();

  if (user.rol === 'practicante') {
    await automaticAbsenceRows(user, now.date, now.date);
    const rec = await todayRecord(user.id, now.date);
    const inPeriod =
      (!user.fecha_inicio || now.date >= user.fecha_inicio) &&
      (!user.fecha_fin || now.date <= user.fecha_fin);
    const workday = isWorkday(user.dias, now.date);

    let puedeMarcar = null;
    let nota = '';
    if (!inPeriod) {
      nota = 'Tu periodo de prácticas no está vigente.';
    } else if (!workday) {
      nota = 'Hoy no es un día de prácticas según tu horario.';
    } else if (rec?.estado === 'justificado' || rec?.estado === 'permiso' || rec?.estado === 'falta') {
      nota = 'Tu asistencia de hoy ya está registrada.';
    } else if (!rec?.entrada) {
      if (user.hora_salida && now.minutes >= hmToMin(user.hora_salida)) {
        nota = 'No se registró asistencia antes del fin de tu horario. El día figura como falta.';
      } else {
        puedeMarcar = 'entrada';
      }
    } else if (!rec?.salida) {
      puedeMarcar = 'salida';
    } else {
      nota = 'Ya completaste tu jornada de hoy. ¡Buen trabajo!';
    }

    const resumen = await monthProgress(user);
    const semana = await weekView(user);
    const recientes = (await recentAttendance(user.id, 8)).map((row) => attendanceDTO(row, now));
    const muni = await currentMuni();
    const justificaciones = await db
      .prepare(
        `SELECT j.*, u.nombres, u.apellidos
         FROM justifications j JOIN users u ON u.id = j.user_id
         WHERE j.user_id = ? ORDER BY j.fecha DESC, j.created_at DESC LIMIT 4`,
      )
      .all(user.id);
    const pendientes = (await db
      .prepare(
        "SELECT COUNT(*) AS n FROM justifications WHERE user_id = ? AND estado = 'pendiente'",
      )
      .get(user.id)).n;

    return {
      tipo: 'practicante',
      ahora: now,
      hoy: rec ? attendanceDTO({ ...user, ...rec }, now) : null,
      estadoHoy: dayStatus(user, now.date, rec),
      puedeMarcar,
      nota,
      horario: {
        nombre: user.horario_nombre,
        entrada: user.hora_entrada,
        salida: user.hora_salida,
        tolerancia: user.tolerancia_min,
        dias: String(user.dias || '').split(',').filter(Boolean).map(Number),
        horas: round1(scheduleMinutes(user.hora_entrada, user.hora_salida) / 60),
      },
      resumen,
      semana,
      recientes,
      justificaciones,
      pendientes: Number(pendientes),
      requiereUbicacion: muni.requerir_ubicacion === '1',
      requiereBiometria: muni.requerir_biometria === '1',
      biometriaRegistrada: Number((await db.prepare('SELECT COUNT(*) AS n FROM webauthn_credentials WHERE user_id = ?').get(user.id)).n),
      periodo: { inicio: user.fecha_inicio, fin: user.fecha_fin },
    };
  }

  const scope = scopeClause(user);
  const people = await db
    .prepare(
      `SELECT u.id, u.fecha_inicio, u.fecha_fin,
              COALESCE(NULLIF(u.dias_asistencia, ''), s.dias) AS dias,
              s.hora_salida
       FROM users u LEFT JOIN schedules s ON s.id = u.schedule_id
       WHERE u.rol = 'practicante' AND u.estado = 'activo' ${scope.sql}`,
    )
    .all(...scope.params);
  for (const person of people) await automaticAbsenceRows(person, now.date, now.date);

  const rows = await db
    .prepare(
      `SELECT u.id, u.nombres, u.apellidos, u.dni, u.area_id, u.fecha_inicio, u.fecha_fin,
              a.nombre AS area_nombre, a.color AS area_color,
              s.hora_entrada, s.hora_salida, s.tolerancia_min,
              COALESCE(NULLIF(u.dias_asistencia, ''), s.dias) AS dias,
              at.id AS att_id, at.entrada, at.salida, at.estado AS att_estado, at.notas
       FROM users u
       LEFT JOIN areas a ON a.id = u.area_id
       LEFT JOIN schedules s ON s.id = u.schedule_id
       LEFT JOIN attendance at ON at.user_id = u.id AND at.fecha = ?
       WHERE u.rol = 'practicante' AND u.estado = 'activo' ${scope.sql}
       ORDER BY u.apellidos, u.nombres`,
    )
    .all(now.date, ...scope.params);

  const mapped = rows.map((row) => {
    const inPeriod =
      (!row.fecha_inicio || now.date >= row.fecha_inicio) &&
      (!row.fecha_fin || now.date <= row.fecha_fin);
    const workday = Boolean(row.dias) && isWorkday(row.dias, now.date) && inPeriod;
    const minutes = recordMinutes(
      { entrada: row.entrada, salida: row.salida, fecha: now.date },
      now.date,
      now.minutes,
    );
    let estado = row.att_estado;
    if (!estado) {
      estado = workday
        ? row.hora_salida && now.minutes >= hmToMin(row.hora_salida)
          ? 'falta'
          : 'pendiente'
        : 'descanso';
    }
    return {
      id: row.id,
      nombres: row.nombres,
      apellidos: row.apellidos,
      dni: row.dni,
      area_id: row.area_id,
      area_nombre: row.area_nombre || 'Sin área',
      area_color: row.area_color || '#0d5c4a',
      entrada: row.entrada || null,
      salida: row.salida || null,
      estado,
      notas: row.notas || '',
      minutos: minutes,
      horas: round1(minutes / 60),
      laborable: workday,
      enOficina: Boolean(row.entrada && !row.salida && ['presente', 'tarde'].includes(row.att_estado)),
    };
  });

  const laborables = mapped.filter((row) => row.laborable);
  const asistieron = laborables.filter((row) => row.entrada);
  const enOficina = laborables.filter((row) => row.enOficina);
  const tardanzas = laborables.filter((row) => row.estado === 'tarde');
  const justificados = laborables.filter((row) => ['justificado', 'permiso'].includes(row.estado));
  const sinMarcacion = laborables.filter(
    (row) => !row.entrada && !['justificado', 'permiso'].includes(row.estado),
  );
  const minutosHoy = laborables.reduce((acc, row) => acc + row.minutos, 0);

  const priority = (row) => {
    if (row.enOficina) return 0;
    if (row.estado === 'tarde') return 1;
    if (row.entrada) return 2;
    if (row.estado === 'justificado' || row.estado === 'permiso') return 3;
    if (row.laborable) return 4;
    return 5;
  };
  mapped.sort((a, b) => priority(a) - priority(b) || a.apellidos.localeCompare(b.apellidos, 'es'));

  const areaRows = (await listAreas()).filter(
    (area) => user.rol !== 'supervisor' || !user.area_id || area.id === user.area_id,
  );
  const areaStats = areaRows
    .filter((area) => area.practicantes > 0)
    .map((area) => {
      const presentes = mapped.filter((row) => row.area_id === area.id && row.entrada).length;
      return {
        id: area.id,
        nombre: area.nombre,
        color: area.color,
        total: area.practicantes,
        presentes,
        porcentaje: area.practicantes
          ? Math.round((presentes / area.practicantes) * 100)
          : 0,
      };
    });

  const pendientes = await db
    .prepare(
      `SELECT j.id, j.fecha, j.motivo, j.detalle, j.created_at,
              u.id AS user_id, u.nombres, u.apellidos,
              a.nombre AS area_nombre, a.color AS area_color
       FROM justifications j
       JOIN users u ON u.id = j.user_id
       LEFT JOIN areas a ON a.id = u.area_id
       WHERE j.estado = 'pendiente' ${scope.sql}
       ORDER BY j.created_at ASC
       LIMIT 5`,
    )
    .all(...scope.params);

  return {
    tipo: 'gestion',
    ahora: now,
    alcance: user.rol === 'admin' ? 'Toda la municipalidad' : user.area_nombre || 'Toda la municipalidad',
    kpis: {
      activos: mapped.length,
      laborables: laborables.length,
      asistieron: asistieron.length,
      tardanzas: tardanzas.length,
      sinMarcacion: sinMarcacion.length,
      enOficina: enOficina.length,
      justificados: justificados.length,
      horasHoy: round1(minutosHoy / 60),
    },
    hoy: mapped,
    areas: areaStats,
    semana: await weeklySeries(user.rol === 'supervisor' ? user.area_id : null),
    pendientes,
  };
});

// ---------------------------------------------------------------- asistencia

route('GET', '/api/attendance', async ({ user, query }) => {
  const now = nowParts();
  const to = query.get('to') ? vDate(query.get('to'), 'hasta') : now.date;
  const from = query.get('from') ? vDate(query.get('from'), 'desde') : addDays(to, -30);
  assertRange(from, to);

  const estado = query.get('estado') ? vEnum(query.get('estado'), 'estado', ESTADOS) : '';
  const q = vStr(query.get('q') || '', 'búsqueda', { required: false, max: 80 });
  const areaId = query.get('areaId') ? vInt(query.get('areaId'), 'area', { min: 1 }) : null;
  let userId = query.get('userId') ? vInt(query.get('userId'), 'practicante', { min: 1 }) : null;

  const conditions = ['at.fecha BETWEEN ? AND ?'];
  const params = [from, to];

  if (user.rol === 'practicante') {
    conditions.push('at.user_id = ?');
    params.push(user.id);
  } else {
    if (user.rol === 'supervisor' && user.area_id) {
      conditions.push('u.area_id = ?');
      params.push(user.area_id);
    }
    if (userId) {
      conditions.push('at.user_id = ?');
      params.push(userId);
    }
    if (areaId) {
      conditions.push('u.area_id = ?');
      params.push(areaId);
    }
  }

  if (estado) {
    conditions.push('at.estado = ?');
    params.push(estado);
  }
  if (q) {
    conditions.push('(u.nombres LIKE ? OR u.apellidos LIKE ? OR u.dni LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like);
  }

  let rows = (await db
    .prepare(
      `SELECT at.*, u.nombres, u.apellidos, u.dni, u.area_id,
              a.nombre AS area_nombre, a.color AS area_color
       FROM attendance at
       JOIN users u ON u.id = at.user_id
       LEFT JOIN areas a ON a.id = u.area_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY at.fecha DESC, at.entrada DESC, u.apellidos
       LIMIT 1000`,
    )
    .all(...params)).map((row) => attendanceDTO(row, now));

  if (!estado || estado === 'falta') {
    const candidateConditions = [
      "u.rol = 'practicante'",
      '(u.fecha_inicio IS NULL OR u.fecha_inicio <= ?)',
      '(u.fecha_fin IS NULL OR u.fecha_fin >= ?)',
    ];
    const candidateParams = [to, from];
    if (user.rol === 'practicante') {
      candidateConditions.push('u.id = ?');
      candidateParams.push(user.id);
    } else {
      if (user.rol === 'supervisor' && user.area_id) {
        candidateConditions.push('u.area_id = ?');
        candidateParams.push(user.area_id);
      }
      if (userId) {
        candidateConditions.push('u.id = ?');
        candidateParams.push(userId);
      }
      if (areaId) {
        candidateConditions.push('u.area_id = ?');
        candidateParams.push(areaId);
      }
    }
    if (q) {
      candidateConditions.push('(u.nombres LIKE ? OR u.apellidos LIKE ? OR u.dni LIKE ?)');
      const like = `%${q}%`;
      candidateParams.push(like, like, like);
    }

    const candidates = await db
      .prepare(
        `SELECT u.id, u.dni, u.nombres, u.apellidos, u.area_id, u.fecha_inicio, u.fecha_fin,
                COALESCE(NULLIF(u.dias_asistencia, ''), s.dias) AS dias, s.hora_salida,
                a.nombre AS area_nombre, a.color AS area_color
         FROM users u
         LEFT JOIN schedules s ON s.id = u.schedule_id
         LEFT JOIN areas a ON a.id = u.area_id
         WHERE ${candidateConditions.join(' AND ')}`,
      )
      .all(...candidateParams);

    if (candidates.length) {
      const existingConditions = [
        "u.rol = 'practicante'",
        'at.fecha BETWEEN ? AND ?',
      ];
      const existingParams = [from, to];
      if (user.rol === 'practicante') {
        existingConditions.push('u.id = ?');
        existingParams.push(user.id);
      } else {
        if (user.rol === 'supervisor' && user.area_id) {
          existingConditions.push('u.area_id = ?');
          existingParams.push(user.area_id);
        }
        if (userId) {
          existingConditions.push('u.id = ?');
          existingParams.push(userId);
        }
        if (areaId) {
          existingConditions.push('u.area_id = ?');
          existingParams.push(areaId);
        }
      }
      if (q) {
        existingConditions.push('(u.nombres LIKE ? OR u.apellidos LIKE ? OR u.dni LIKE ?)');
        const like = `%${q}%`;
        existingParams.push(like, like, like);
      }
      const existing = await db
        .prepare(
          `SELECT at.user_id, at.fecha FROM attendance at
           JOIN users u ON u.id = at.user_id
           WHERE ${existingConditions.join(' AND ')}`,
        )
        .all(...existingParams);
      const existingKeys = new Set(existing.map((row) => `${row.user_id}:${row.fecha}`));
      const automaticAbsences = [];
      for (const person of candidates) {
        const start = maxDate(from, person.fecha_inicio || from);
        const end = minDate(to, now.date, person.fecha_fin || to);
        if (!start || !end || start > end) continue;
        for (const date of eachDate(start, end)) {
          if (existingKeys.has(`${person.id}:${date}`) || dayStatus(person, date, null) !== 'falta') continue;
          automaticAbsences.push({
            id: null,
            user_id: person.id,
            dni: person.dni,
            nombres: person.nombres,
            apellidos: person.apellidos,
            area_id: person.area_id,
            area_nombre: person.area_nombre || '',
            area_color: person.area_color || '#0d5c4a',
            fecha: date,
            entrada: null,
            salida: null,
            estado: 'falta',
            notas: 'Sin marcación de asistencia.',
            origen: 'automatico',
            minutos: 0,
            horas: 0,
            lat: null,
            lng: null,
            automatico: true,
          });
        }
      }
      rows = [...rows, ...automaticAbsences]
        .sort((a, b) => b.fecha.localeCompare(a.fecha) || String(a.entrada || '').localeCompare(String(b.entrada || '')))
        .slice(0, 1000);
    }
  }

  const resumen = rows.reduce(
    (acc, row) => {
      acc.registros += 1;
      acc.minutos += row.minutos;
      acc.horas = round1(acc.horas + row.horas);
      if (row.estado === 'tarde') acc.tardanzas += 1;
      if (row.estado === 'justificado' || row.estado === 'permiso') acc.justificados += 1;
      return acc;
    },
    { registros: 0, minutos: 0, horas: 0, tardanzas: 0, justificados: 0 },
  );

  return { desde: from, hasta: to, rows, resumen, hoy: now.date };
});

route('POST', '/api/biometria/registro/opciones', async ({ req, user }) => {
  if (user.rol !== 'practicante') throw new HttpError(403, 'Solo los practicantes pueden registrar un dispositivo.');
  const { origin, rpID } = webAuthnContext(req);
  const existing = await db.prepare('SELECT id FROM webauthn_credentials WHERE user_id = ?').all(user.id);
  const options = await generateRegistrationOptions({
    rpName: (await currentMuni()).muni_nombre || 'AsisteMuni',
    rpID,
    userID: Buffer.from(`asistemuni-${user.id}`),
    userName: user.email,
    userDisplayName: `${user.nombres} ${user.apellidos}`,
    attestationType: 'none',
    excludeCredentials: existing.map((row) => ({ id: row.id })),
    authenticatorSelection: {
      authenticatorAttachment: 'platform',
      residentKey: 'preferred',
      userVerification: 'required',
    },
  });
  const challengeId = crypto.randomUUID();
  saveWebAuthnChallenge({ id: challengeId, challenge: options.challenge, userId: user.id, type: 'registration' });
  return { options, challengeId, origin };
}, { roles: ['practicante'] });

route('POST', '/api/biometria/registro/verificar', async ({ req, user, body }) => {
  if (user.rol !== 'practicante') throw new HttpError(403, 'Solo los practicantes pueden registrar un dispositivo.');
  const pending = consumeWebAuthnChallenge(body.challengeId, user, 'registration');
  const { origin, rpID } = webAuthnContext(req);
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: body.credential,
      expectedChallenge: pending.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
  } catch {
    throw new HttpError(400, 'No se pudo verificar el dispositivo. Inténtalo nuevamente.');
  }
  if (!verification.verified || !verification.registrationInfo?.userVerified) {
    throw new HttpError(400, 'El dispositivo no confirmó la verificación biométrica.');
  }
  const credential = verification.registrationInfo.credential;
  const existing = await db.prepare('SELECT user_id FROM webauthn_credentials WHERE id = ?').get(credential.id);
  if (existing && existing.user_id !== user.id) throw new HttpError(409, 'Este dispositivo ya está registrado en otra cuenta.');
  await db.prepare(
    `INSERT INTO webauthn_credentials (id, user_id, public_key, counter, transports, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET public_key = excluded.public_key, counter = excluded.counter,
       transports = excluded.transports WHERE webauthn_credentials.user_id = excluded.user_id`,
  ).run(
    credential.id,
    user.id,
    Buffer.from(credential.publicKey).toString('base64url'),
    credential.counter,
    JSON.stringify(credential.transports || []),
    timeNow(),
  );
  return { ok: true, dispositivos: (await db.prepare('SELECT COUNT(*) AS n FROM webauthn_credentials WHERE user_id = ?').get(user.id)).n };
}, { roles: ['practicante'] });

route('POST', '/api/biometria/autenticacion/opciones', async ({ req, user }) => {
  if (user.rol !== 'practicante') throw new HttpError(403, 'Solo los practicantes pueden marcar asistencia.');
  const action = await practitionerPunchAction(user);
  const credentials = await db.prepare('SELECT id, transports FROM webauthn_credentials WHERE user_id = ?').all(user.id);
  if (!credentials.length) {
    const error = new HttpError(409, 'Registra primero la biometría de este dispositivo para poder marcar.');
    error.code = 'BIOMETRIA_NO_REGISTRADA';
    throw error;
  }
  const { rpID } = webAuthnContext(req);
  const options = await generateAuthenticationOptions({
    rpID,
    allowCredentials: credentials.map((item) => ({ id: item.id, transports: JSON.parse(item.transports || '[]') })),
    userVerification: 'required',
  });
  const challengeId = crypto.randomUUID();
  saveWebAuthnChallenge({ id: challengeId, challenge: options.challenge, userId: user.id, type: 'authentication', action });
  return { options, challengeId };
}, { roles: ['practicante'] });

async function verifyPunchBiometric(req, user, body, action) {
  const pending = consumeWebAuthnChallenge(body.challengeId, user, 'authentication', action);
  const credentialId = body.credential?.id;
  const row = await db.prepare('SELECT * FROM webauthn_credentials WHERE id = ? AND user_id = ?').get(credentialId, user.id);
  if (!row) throw new HttpError(401, 'El dispositivo no está registrado en tu cuenta.');
  const { origin, rpID } = webAuthnContext(req);
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: body.credential,
      expectedChallenge: pending.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: row.id,
        publicKey: Buffer.from(row.public_key, 'base64url'),
        counter: Number(row.counter),
        transports: JSON.parse(row.transports || '[]'),
      },
      requireUserVerification: true,
    });
  } catch {
    throw new HttpError(401, 'La verificación biométrica no fue válida. Inténtalo nuevamente.');
  }
  if (!verification.verified) throw new HttpError(401, 'La verificación biométrica no fue válida. Inténtalo nuevamente.');
  await db.prepare('UPDATE webauthn_credentials SET counter = ? WHERE id = ? AND user_id = ?')
    .run(verification.authenticationInfo.newCounter, row.id, user.id);
}

route(
  'POST',
  '/api/attendance/punch',
  async ({ req, user, body }) => {
    const action = await practitionerPunchAction(user);
    const now = nowParts();
    const settings = await currentMuni();
    geofenceCheck(body, settings);
    const existing = await todayRecord(user.id, now.date);
    if (settings.requerir_biometria === '1') {
      await verifyPunchBiometric(req, user, body, action);
    }

    const lat = Number.isFinite(Number(body.lat)) ? Number(body.lat) : null;
    const lng = Number.isFinite(Number(body.lng)) ? Number(body.lng) : null;

    if (!existing?.entrada) {
      const estado = statusFromEntry(now.time, user);
      const created = await upsertAttendance(user.id, now.date, {
        entrada: now.time,
        salida: '',
        estado,
        lat,
        lng,
        origen: 'app',
      });
      const dto = attendanceDTO({ ...user, ...created }, now);
      return {
        accion: 'entrada',
        mensaje:
          estado === 'tarde'
            ? `Ingreso registrado a las ${now.time}. Llegaste después de la tolerancia.`
            : `Ingreso registrado a las ${now.time}. ¡Buen día!`,
        estado,
        registro: dto,
        minutos: dto.minutos,
        horas: dto.horas,
      };
    }

    const updated = await upsertAttendance(user.id, now.date, {
      entrada: existing.entrada,
      salida: now.time,
      estado: existing.estado,
      notas: existing.notas,
      origen: existing.origen,
    });
    const dto = attendanceDTO({ ...user, ...updated }, now);
    return {
      accion: 'salida',
      mensaje: `Salida registrada a las ${now.time}. Total de hoy: ${dto.horas} h.`,
      estado: dto.estado,
      registro: dto,
      minutos: dto.minutos,
      horas: dto.horas,
    };
  },
  { roles: ['practicante'] },
);

route(
  'POST',
  '/api/attendance/manual',
  async ({ user, body }) => {
    const target = assertPractitionerAccess(user, await getPractitioner(parseId(body.userId, 'practicante')));
    const now = nowParts();
    const fecha = vDate(body.fecha, 'fecha');
    if (fecha > now.date) throw new HttpError(400, 'No puedes registrar asistencia en una fecha futura.');

    const entrada = vTime(body.entrada, 'hora de entrada');
    const salida = vTime(body.salida, 'hora de salida');
    if (entrada && salida && hmToMin(salida) <= hmToMin(entrada)) {
      throw new HttpError(400, 'La hora de salida debe ser mayor que la hora de entrada.');
    }
    let estado = body.estado ? vEnum(body.estado, 'estado', ESTADOS) : '';
    if (!estado) {
      if (!entrada) estado = 'falta';
      else estado = statusFromEntry(entrada, target);
    }
    if (['presente', 'tarde'].includes(estado) && !entrada) {
      throw new HttpError(400, 'Para marcar presente o tardanza debes indicar la hora de entrada.');
    }
    const notas = vStr(body.notas || '', 'notas', { required: false, max: 300 });
    const created = await upsertAttendance(target.id, fecha, {
      entrada,
      salida,
      estado,
      notas,
      origen: 'manual',
    });
    return { registro: attendanceDTO({ ...target, ...created }, now) };
  },
  { roles: ['admin', 'supervisor'] },
);

route(
  'PATCH',
  '/api/attendance/:id',
  async ({ user, params, body }) => {
    const id = parseId(params.id, 'registro');
    const row = await db.prepare('SELECT * FROM attendance WHERE id = ?').get(id);
    if (!row) throw new HttpError(404, 'Registro de asistencia no encontrado.');
    const target = assertPractitionerAccess(user, await getPractitioner(row.user_id));
    const now = nowParts();

    const entrada = body.entrada !== undefined ? vTime(body.entrada, 'hora de entrada') : row.entrada;
    const salida = body.salida !== undefined ? vTime(body.salida, 'hora de salida') : row.salida;
    if (entrada && salida && hmToMin(salida) <= hmToMin(entrada)) {
      throw new HttpError(400, 'La hora de salida debe ser mayor que la hora de entrada.');
    }
    let estado = body.estado !== undefined ? vEnum(body.estado, 'estado', ESTADOS) : row.estado;
    if (body.estado === undefined && body.entrada !== undefined) {
      estado = statusFromEntry(entrada, target);
    }
    if (['presente', 'tarde'].includes(estado) && !entrada) {
      throw new HttpError(400, 'Para marcar presente o tardanza debes indicar la hora de entrada.');
    }
    const notas = body.notas !== undefined ? vStr(body.notas, 'notas', { required: false, max: 300 }) : row.notas;
    const updated = await upsertAttendance(row.user_id, row.fecha, {
      entrada,
      salida,
      estado,
      notas,
      origen: row.origen,
      lat: row.lat,
      lng: row.lng,
    });
    return { registro: attendanceDTO({ ...target, ...updated }, now) };
  },
  { roles: ['admin', 'supervisor'] },
);

route(
  'DELETE',
  '/api/attendance/:id',
  async ({ params }) => {
    const id = parseId(params.id, 'registro');
    const result = await db.prepare('DELETE FROM attendance WHERE id = ?').run(id);
    if (!result.changes) throw new HttpError(404, 'Registro no encontrado.');
    return { ok: true };
  },
  { roles: ['admin'] },
);

// ---------------------------------------------------------------- practicantes

route(
  'GET',
  '/api/practicantes',
  async ({ user, query }) => {
    const now = nowParts();
    const q = vStr(query.get('q') || '', 'búsqueda', { required: false, max: 80 });
    const areaId = query.get('areaId') ? vInt(query.get('areaId'), 'area', { min: 1 }) : null;
    const estado = query.get('estado') ? vEnum(query.get('estado'), 'estado', ['activo', 'inactivo']) : '';

    const conditions = ["u.rol = 'practicante'"];
    const params = [];
    if (user.rol === 'supervisor' && user.area_id) {
      conditions.push('u.area_id = ?');
      params.push(user.area_id);
    }
    if (areaId) {
      conditions.push('u.area_id = ?');
      params.push(areaId);
    }
    if (estado) {
      conditions.push('u.estado = ?');
      params.push(estado);
    }
    if (q) {
      conditions.push('(u.nombres LIKE ? OR u.apellidos LIKE ? OR u.dni LIKE ? OR u.email LIKE ? OR u.codigo_practicante LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like, like, like);
    }

    const baseRows = await db
      .prepare(
        `SELECT u.*, a.nombre AS area_nombre, a.color AS area_color,
                s.nombre AS horario_nombre, s.hora_entrada, s.hora_salida,
                s.tolerancia_min, COALESCE(NULLIF(u.dias_asistencia, ''), s.dias) AS dias
         FROM users u
         LEFT JOIN areas a ON a.id = u.area_id
         LEFT JOIN schedules s ON s.id = u.schedule_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY u.estado, u.apellidos, u.nombres`,
      )
      .all(...params);
    const rows = await Promise.all(baseRows.map(async (row) => {
        const summary = await summaryForUser(row, monthStart(now.date), now.date);
        const rec = await todayRecord(row.id, now.date);
        return {
          ...toPublicUser(row),
          mes: {
            horas: summary.horas,
            tardanzas: summary.tardanzas,
            faltas: summary.faltas,
            cumplimiento: summary.cumplimiento,
          },
          hoy: {
            estado: dayStatus(row, now.date, rec),
            entrada: rec?.entrada || null,
            salida: rec?.salida || null,
          },
        };
      }));

    const areas = await listAreas();
    const unirCatalogo = (base, consulta) => [...new Map(
      [...base, ...consulta].filter(Boolean).map((valor) => [valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es'), valor]),
    ).values()].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
    const catalogos = {
      universidades: unirCatalogo([...UNIVERSIDADES, ...INSTITUTOS], [
        ...(await db.prepare(`SELECT nombre AS valor FROM education_catalog WHERE tipo IN ('universidad', 'instituto') ORDER BY lower(nombre)`).all()).map((row) => row.valor),
        ...(await db.prepare(
        `SELECT DISTINCT TRIM(universidad) AS valor FROM users
         WHERE rol = 'practicante' AND TRIM(COALESCE(universidad, '')) <> ''
         ORDER BY valor`,
        ).all()).map((row) => row.valor),
      ]),
      carreras: unirCatalogo(CARRERAS, [
        ...(await db.prepare(`SELECT nombre AS valor FROM education_catalog WHERE tipo = 'carrera' ORDER BY lower(nombre)`).all()).map((row) => row.valor),
        ...(await db.prepare(
        `SELECT DISTINCT TRIM(carrera) AS valor FROM users
         WHERE rol = 'practicante' AND TRIM(COALESCE(carrera, '')) <> ''
         ORDER BY valor`,
        ).all()).map((row) => row.valor),
      ]),
    };
    return {
      rows,
      catalogos,
      areas: user.rol === 'supervisor' && user.area_id
        ? areas.filter((area) => area.id === user.area_id)
        : areas,
    };
  },
  { roles: ['admin', 'supervisor'] },
);

route('GET', '/api/practicantes/:id', async ({ user, params }) => {
  const target = assertPractitionerAccess(user, await getPractitioner(parseId(params.id, 'practicante')));
  const now = nowParts();
  const summary = await monthProgress(target);
  const historyTo = target.fecha_fin && target.fecha_fin < now.date ? target.fecha_fin : now.date;
  const historyFrom = target.fecha_inicio || monthStart(historyTo);
  const historial = await summaryForUser(target, historyFrom, historyTo);
  const recordedRows = (await db
    .prepare('SELECT * FROM attendance WHERE user_id = ? AND fecha BETWEEN ? AND ? ORDER BY fecha DESC')
    .all(target.id, historial.desde, historial.hasta)).map((row) => attendanceDTO(row, now));
  const rows = [
    ...recordedRows,
    ...(await automaticAbsenceRows(target, historial.desde, historial.hasta)),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));
  const justificaciones = await db
    .prepare(
      `SELECT j.*, u.nombres AS revisor_nombres, u.apellidos AS revisor_apellidos
       FROM justifications j
       LEFT JOIN users u ON u.id = j.revisado_por
       WHERE j.user_id = ? ORDER BY j.fecha DESC LIMIT 8`,
    )
    .all(target.id);

  return {
    practicante: toPublicUser(target),
    mes: summary,
    historial,
    asistencia: rows,
    justificaciones,
  };
});

route(
  'POST',
  '/api/practicantes',
  async ({ user, body }) => {
    const nombres = vStr(body.nombres, 'nombres', { min: 2, max: 80 });
    const apellidos = vStr(body.apellidos, 'apellidos', { min: 2, max: 80 });
    const dni = vStr(body.dni, 'DNI', { min: 8, max: 8 });
    if (!/^\d{8}$/.test(dni)) throw new HttpError(400, 'El DNI debe tener exactamente 8 dígitos.');
    const email = vEmail(body.email);
    const password = vStr(body.password, 'contraseña', { min: 8, max: 72 });
    const areaId = user.rol === 'supervisor' && user.area_id
      ? user.area_id
      : vInt(body.area_id, 'área', { min: 1 });
    const scheduleId = vInt(body.schedule_id, 'horario', { min: 1 });
    const telefono = vStr(body.telefono || '', 'teléfono', { required: false, max: 30 });
    const universidad = vStr(body.universidad || '', 'universidad', { required: false, max: 120 });
    const carrera = vStr(body.carrera || '', 'carrera', { required: false, max: 120 });
    const fechaInicio = vDate(body.fecha_inicio, 'fecha de inicio');
    const fechaFin = vDate(body.fecha_fin, 'fecha de fin', { required: false });
    if (fechaFin && fechaFin < fechaInicio) {
      throw new HttpError(400, 'La fecha de fin no puede ser anterior a la fecha de inicio.');
    }
    const estado = body.estado ? vEnum(body.estado, 'estado', ['activo', 'inactivo']) : 'activo';

    if (!await db.prepare('SELECT id FROM areas WHERE id = ?').get(areaId)) {
      throw new HttpError(400, 'El área seleccionada no existe.');
    }
    const schedule = await db.prepare('SELECT id, dias FROM schedules WHERE id = ?').get(scheduleId);
    if (!schedule) {
      throw new HttpError(400, 'El horario seleccionado no existe.');
    }
    const diasAsistencia = parseDays(body.dias ?? schedule.dias);
    const duplicate = await db
      .prepare('SELECT id, email, dni FROM users WHERE email = ? COLLATE NOCASE OR dni = ?')
      .get(email, dni);
    if (duplicate) {
      throw new HttpError(
        409,
        duplicate.email.toLowerCase() === email
          ? 'Ya existe un usuario con ese correo electrónico.'
          : 'Ya existe un usuario con ese DNI.',
      );
    }

    const now = timeNow();
    const result = await db
      .prepare(
        `INSERT INTO users
          (dni, nombres, apellidos, email, password_hash, rol, area_id, schedule_id,
           telefono, universidad, carrera, fecha_inicio, fecha_fin, estado, dias_asistencia, created_at)
         VALUES (?, ?, ?, ?, ?, 'practicante', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        dni,
        nombres,
        apellidos,
        email,
        hashPassword(password),
        areaId,
        scheduleId,
        telefono,
        universidad,
        carrera,
        fechaInicio,
        fechaFin || null,
        estado,
        diasAsistencia,
        now,
      );
    const codigoPracticante = `PRA-${String(result.lastInsertRowid).padStart(5, '0')}`;
    await db.prepare('UPDATE users SET codigo_practicante = ? WHERE id = ?').run(codigoPracticante, Number(result.lastInsertRowid));
    return { practicante: toPublicUser(await fullUser(Number(result.lastInsertRowid))) };
  },
  { roles: ['admin', 'supervisor'] },
);

route(
  'PATCH',
  '/api/practicantes/:id',
  async ({ user, params, body }) => {
    const target = assertPractitionerAccess(user, await getPractitioner(parseId(params.id, 'practicante')));

    const nombres = body.nombres !== undefined ? vStr(body.nombres, 'nombres', { min: 2, max: 80 }) : target.nombres;
    const apellidos = body.apellidos !== undefined ? vStr(body.apellidos, 'apellidos', { min: 2, max: 80 }) : target.apellidos;
    const dni = body.dni !== undefined ? vStr(body.dni, 'DNI', { min: 8, max: 8 }) : target.dni;
    if (!/^\d{8}$/.test(dni)) throw new HttpError(400, 'El DNI debe tener exactamente 8 dígitos.');
    const email = body.email !== undefined ? vEmail(body.email) : target.email;
    const requestedAreaId = body.area_id !== undefined ? vInt(body.area_id, 'área', { min: 1 }) : target.area_id;
    const areaId = user.rol === 'supervisor' && user.area_id ? user.area_id : requestedAreaId;
    const scheduleId = body.schedule_id !== undefined ? vInt(body.schedule_id, 'horario', { min: 1 }) : target.schedule_id;
    const diasAsistencia = body.dias !== undefined ? parseDays(body.dias) : target.dias_asistencia;
    const telefono = body.telefono !== undefined ? vStr(body.telefono, 'teléfono', { required: false, max: 30 }) : target.telefono;
    const universidad = body.universidad !== undefined ? vStr(body.universidad, 'universidad', { required: false, max: 120 }) : target.universidad;
    const carrera = body.carrera !== undefined ? vStr(body.carrera, 'carrera', { required: false, max: 120 }) : target.carrera;
    const fechaInicio = body.fecha_inicio !== undefined ? vDate(body.fecha_inicio, 'fecha de inicio') : target.fecha_inicio;
    const fechaFin = body.fecha_fin !== undefined ? vDate(body.fecha_fin, 'fecha de fin', { required: false }) : target.fecha_fin;
    if (fechaFin && fechaInicio && fechaFin < fechaInicio) {
      throw new HttpError(400, 'La fecha de fin no puede ser anterior a la fecha de inicio.');
    }
    const estado = body.estado !== undefined ? vEnum(body.estado, 'estado', ['activo', 'inactivo']) : target.estado;

    if (areaId && !await db.prepare('SELECT id FROM areas WHERE id = ?').get(areaId)) {
      throw new HttpError(400, 'El área seleccionada no existe.');
    }
    if (scheduleId && !await db.prepare('SELECT id FROM schedules WHERE id = ?').get(scheduleId)) {
      throw new HttpError(400, 'El horario seleccionado no existe.');
    }
    const duplicate = await db
      .prepare('SELECT id FROM users WHERE (email = ? COLLATE NOCASE OR dni = ?) AND id <> ?')
      .get(email, dni, target.id);
    if (duplicate) {
      throw new HttpError(409, 'Ya existe otro usuario con ese correo o DNI.');
    }

    let passwordHash = target.password_hash;
    if (body.password) {
      const password = vStr(body.password, 'contraseña', { min: 8, max: 72 });
      passwordHash = hashPassword(password);
    }

    await db.prepare(
      `UPDATE users SET nombres = ?, apellidos = ?, dni = ?, email = ?, password_hash = ?,
        area_id = ?, schedule_id = ?, telefono = ?, universidad = ?, carrera = ?,
        fecha_inicio = ?, fecha_fin = ?, estado = ?, dias_asistencia = ? WHERE id = ?`,
    ).run(
      nombres,
      apellidos,
      dni,
      email,
      passwordHash,
      areaId,
      scheduleId,
      telefono,
      universidad,
      carrera,
      fechaInicio,
      fechaFin || null,
      estado,
      diasAsistencia,
      target.id,
    );

    return { practicante: toPublicUser(await fullUser(target.id)) };
  },
  { roles: ['admin', 'supervisor'] },
);

route(
  'DELETE',
  '/api/practicantes/:id',
  async ({ user, params }) => {
    const target = assertPractitionerAccess(user, await getPractitioner(parseId(params.id, 'practicante')));
    await db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
    return { eliminado: true, id: target.id, nombre: `${target.nombres} ${target.apellidos}` };
  },
  { roles: ['admin', 'supervisor'] },
);

// ---------------------------------------------------------------- supervisores

async function assertAdministrator(id) {
  const target = await fullUser(parseId(id, 'administrador'));
  if (!target || target.rol !== 'admin') {
    throw new HttpError(404, 'Administrador no encontrado.');
  }
  return target;
}

route(
  'GET',
  '/api/administradores',
  async () => ({
    rows: (await db
      .prepare("SELECT * FROM users WHERE rol = 'admin' ORDER BY estado, apellidos, nombres")
      .all()
    ).map(toPublicUser),
  }),
  { roles: ['admin'] },
);

route(
  'POST',
  '/api/administradores',
  async ({ body }) => {
    const nombres = vStr(body.nombres, 'nombres', { min: 2, max: 80 });
    const apellidos = vStr(body.apellidos, 'apellidos', { min: 2, max: 80 });
    const dni = vStr(body.dni, 'DNI', { min: 8, max: 8 });
    if (!/^\d{8}$/.test(dni)) throw new HttpError(400, 'El DNI debe tener exactamente 8 dígitos.');
    const email = vEmail(body.email);
    const password = vStr(body.password, 'contraseña', { min: 8, max: 72 });
    const duplicate = await db
      .prepare('SELECT id, email FROM users WHERE email = ? COLLATE NOCASE OR dni = ?')
      .get(email, dni);
    if (duplicate) {
      throw new HttpError(
        409,
        duplicate.email.toLowerCase() === email
          ? 'Ya existe un usuario con ese correo electrónico.'
          : 'Ya existe un usuario con ese DNI.',
      );
    }
    const result = await db
      .prepare(
        `INSERT INTO users (dni, nombres, apellidos, email, password_hash, rol, estado, created_at)
         VALUES (?, ?, ?, ?, ?, 'admin', 'activo', ?)`,
      )
      .run(dni, nombres, apellidos, email, hashPassword(password), timeNow());
    return { administrador: toPublicUser(await fullUser(Number(result.lastInsertRowid))) };
  },
  { roles: ['admin'] },
);

route(
  'PATCH',
  '/api/administradores/:id',
  async ({ params, body, user }) => {
    const target = await assertAdministrator(params.id);
    const nombres = body.nombres !== undefined ? vStr(body.nombres, 'nombres', { min: 2, max: 80 }) : target.nombres;
    const apellidos = body.apellidos !== undefined ? vStr(body.apellidos, 'apellidos', { min: 2, max: 80 }) : target.apellidos;
    const dni = body.dni !== undefined ? vStr(body.dni, 'DNI', { min: 8, max: 8 }) : target.dni;
    if (!/^\d{8}$/.test(dni)) throw new HttpError(400, 'El DNI debe tener exactamente 8 dígitos.');
    const email = body.email !== undefined ? vEmail(body.email) : target.email;
    const estado = body.estado !== undefined ? vEnum(body.estado, 'estado', ['activo', 'inactivo']) : target.estado;
    if (target.id === user.id && estado !== 'activo') {
      throw new HttpError(400, 'No puedes desactivar la cuenta con la que has iniciado sesión.');
    }
    const duplicate = await db
      .prepare('SELECT id FROM users WHERE (email = ? COLLATE NOCASE OR dni = ?) AND id <> ?')
      .get(email, dni, target.id);
    if (duplicate) throw new HttpError(409, 'Ya existe otro usuario con ese correo o DNI.');
    let passwordHash = target.password_hash;
    if (body.password) passwordHash = hashPassword(vStr(body.password, 'contraseña', { min: 8, max: 72 }));
    await db.prepare('UPDATE users SET nombres = ?, apellidos = ?, dni = ?, email = ?, password_hash = ?, estado = ? WHERE id = ?')
      .run(nombres, apellidos, dni, email, passwordHash, estado, target.id);
    return { administrador: toPublicUser(await fullUser(target.id)) };
  },
  { roles: ['admin'] },
);

route(
  'DELETE',
  '/api/administradores/:id',
  async ({ params, user }) => {
    const target = await assertAdministrator(params.id);
    if (target.id === user.id) throw new HttpError(400, 'No puedes eliminar la cuenta con la que has iniciado sesión.');
    const activeAdmins = (await db.prepare("SELECT COUNT(*) AS total FROM users WHERE rol = 'admin' AND estado = 'activo'").get()).total;
    if (target.estado === 'activo' && Number(activeAdmins) <= 1) {
      throw new HttpError(400, 'Debe quedar al menos un administrador activo.');
    }
    await db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
    return { eliminado: true, id: target.id, nombre: `${target.nombres} ${target.apellidos}` };
  },
  { roles: ['admin'] },
);

function supervisorArea(value) {
  if (value === undefined || value === null || value === '') return null;
  return vInt(value, 'área', { min: 1 });
}

async function assertSupervisor(id) {
  const target = await fullUser(parseId(id, 'supervisor'));
  if (!target || target.rol !== 'supervisor') {
    throw new HttpError(404, 'Supervisor no encontrado.');
  }
  return target;
}

route(
  'GET',
  '/api/supervisores',
  async () => {
    const rows = (await db
      .prepare(
        `SELECT u.*, a.nombre AS area_nombre, a.color AS area_color
         FROM users u
         LEFT JOIN areas a ON a.id = u.area_id
         WHERE u.rol = 'supervisor'
         ORDER BY u.estado, u.apellidos, u.nombres`,
      )
      .all()).map(toPublicUser);
    return { rows, areas: await listAreas() };
  },
  { roles: ['admin'] },
);

route(
  'POST',
  '/api/supervisores',
  async ({ body }) => {
    const nombres = vStr(body.nombres, 'nombres', { min: 2, max: 80 });
    const apellidos = vStr(body.apellidos, 'apellidos', { min: 2, max: 80 });
    const dni = vStr(body.dni, 'DNI', { min: 8, max: 8 });
    if (!/^\d{8}$/.test(dni)) throw new HttpError(400, 'El DNI debe tener exactamente 8 dígitos.');
    const email = vEmail(body.email);
    const password = vStr(body.password, 'contraseña', { min: 8, max: 72 });
    const areaId = supervisorArea(body.area_id);
    const telefono = vStr(body.telefono || '', 'teléfono', { required: false, max: 30 });
    const cargo = vStr(body.cargo || '', 'cargo', { required: false, max: 120 });
    const estado = body.estado ? vEnum(body.estado, 'estado', ['activo', 'inactivo']) : 'activo';

    if (areaId && !await db.prepare('SELECT id FROM areas WHERE id = ?').get(areaId)) {
      throw new HttpError(400, 'El área seleccionada no existe.');
    }
    const duplicate = await db
      .prepare('SELECT id, email, dni FROM users WHERE email = ? COLLATE NOCASE OR dni = ?')
      .get(email, dni);
    if (duplicate) {
      throw new HttpError(
        409,
        duplicate.email.toLowerCase() === email
          ? 'Ya existe un usuario con ese correo electrónico.'
          : 'Ya existe un usuario con ese DNI.',
      );
    }

    const result = await db
      .prepare(
        `INSERT INTO users
          (dni, nombres, apellidos, email, password_hash, rol, area_id, schedule_id,
           telefono, universidad, carrera, fecha_inicio, fecha_fin, estado, created_at)
         VALUES (?, ?, ?, ?, ?, 'supervisor', ?, NULL, ?, '', ?, NULL, NULL, ?, ?)`,
      )
      .run(
        dni,
        nombres,
        apellidos,
        email,
        hashPassword(password),
        areaId,
        telefono,
        cargo,
        estado,
        timeNow(),
      );

    return { supervisor: toPublicUser(await fullUser(Number(result.lastInsertRowid))) };
  },
  { roles: ['admin'] },
);

route(
  'PATCH',
  '/api/supervisores/:id',
  async ({ params, body }) => {
    const target = await assertSupervisor(params.id);

    const nombres =
      body.nombres !== undefined ? vStr(body.nombres, 'nombres', { min: 2, max: 80 }) : target.nombres;
    const apellidos =
      body.apellidos !== undefined
        ? vStr(body.apellidos, 'apellidos', { min: 2, max: 80 })
        : target.apellidos;
    const dni = body.dni !== undefined ? vStr(body.dni, 'DNI', { min: 8, max: 8 }) : target.dni;
    if (!/^\d{8}$/.test(dni)) throw new HttpError(400, 'El DNI debe tener exactamente 8 dígitos.');
    const email = body.email !== undefined ? vEmail(body.email) : target.email;
    const areaId = body.area_id !== undefined ? supervisorArea(body.area_id) : target.area_id;
    const telefono =
      body.telefono !== undefined
        ? vStr(body.telefono, 'teléfono', { required: false, max: 30 })
        : target.telefono;
    const cargo =
      body.cargo !== undefined
        ? vStr(body.cargo, 'cargo', { required: false, max: 120 })
        : target.carrera;
    const estado =
      body.estado !== undefined
        ? vEnum(body.estado, 'estado', ['activo', 'inactivo'])
        : target.estado;

    if (areaId && !await db.prepare('SELECT id FROM areas WHERE id = ?').get(areaId)) {
      throw new HttpError(400, 'El área seleccionada no existe.');
    }
    const duplicate = await db
      .prepare('SELECT id FROM users WHERE (email = ? COLLATE NOCASE OR dni = ?) AND id <> ?')
      .get(email, dni, target.id);
    if (duplicate) {
      throw new HttpError(409, 'Ya existe otro usuario con ese correo o DNI.');
    }

    let passwordHash = target.password_hash;
    if (body.password) {
      const password = vStr(body.password, 'contraseña', { min: 8, max: 72 });
      passwordHash = hashPassword(password);
    }

    await db.prepare(
      `UPDATE users SET nombres = ?, apellidos = ?, dni = ?, email = ?, password_hash = ?,
        area_id = ?, telefono = ?, carrera = ?, estado = ? WHERE id = ?`,
    ).run(
      nombres,
      apellidos,
      dni,
      email,
      passwordHash,
      areaId,
      telefono,
      cargo,
      estado,
      target.id,
    );

    return { supervisor: toPublicUser(await fullUser(target.id)) };
  },
  { roles: ['admin'] },
);

route(
  'DELETE',
  '/api/supervisores/:id',
  async ({ params }) => {
    const target = await assertSupervisor(params.id);
    await db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
    return { eliminado: true, id: target.id, nombre: `${target.nombres} ${target.apellidos}` };
  },
  { roles: ['admin'] },
);

// ---------------------------------------------------------------- áreas y horarios

route('GET', '/api/areas', async () => ({ areas: await listAreas() }));

route(
  'POST',
  '/api/areas',
  async ({ body }) => {
    const nombre = vStr(body.nombre, 'nombre', { min: 3, max: 80 });
    const responsable = vStr(body.responsable || '', 'responsable', { required: false, max: 100 });
    const descripcion = vStr(body.descripcion || '', 'descripción', { required: false, max: 300 });
    const color = vColor(body.color || '#0d5c4a');
    if (await db.prepare('SELECT id FROM areas WHERE nombre = ?').get(nombre)) {
      throw new HttpError(409, 'Ya existe un área con ese nombre.');
    }
    const result = await db
      .prepare('INSERT INTO areas (nombre, responsable, descripcion, color, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(nombre, responsable, descripcion, color, timeNow());
    return { area: (await listAreas()).find((a) => a.id === Number(result.lastInsertRowid)) };
  },
  { roles: ['admin'] },
);

route(
  'PATCH',
  '/api/areas/:id',
  async ({ params, body }) => {
    const id = parseId(params.id, 'área');
    const area = await db.prepare('SELECT * FROM areas WHERE id = ?').get(id);
    if (!area) throw new HttpError(404, 'Área no encontrada.');
    const nombre = body.nombre !== undefined ? vStr(body.nombre, 'nombre', { min: 3, max: 80 }) : area.nombre;
    const responsable = body.responsable !== undefined ? vStr(body.responsable, 'responsable', { required: false, max: 100 }) : area.responsable;
    const descripcion = body.descripcion !== undefined ? vStr(body.descripcion, 'descripción', { required: false, max: 300 }) : area.descripcion;
    const color = body.color !== undefined ? vColor(body.color) : area.color;
    const duplicate = await db.prepare('SELECT id FROM areas WHERE nombre = ? AND id <> ?').get(nombre, id);
    if (duplicate) throw new HttpError(409, 'Ya existe un área con ese nombre.');
    await db.prepare('UPDATE areas SET nombre = ?, responsable = ?, descripcion = ?, color = ? WHERE id = ?').run(
      nombre,
      responsable,
      descripcion,
      color,
      id,
    );
    return { area: (await listAreas()).find((a) => a.id === id) };
  },
  { roles: ['admin'] },
);

route('GET', '/api/horarios', async () => ({ horarios: await listSchedules() }));

route(
  'POST',
  '/api/horarios',
  async ({ body }) => {
    const nombre = vStr(body.nombre, 'nombre', { min: 3, max: 80 });
    const entrada = vTime(body.hora_entrada, 'hora de entrada', { required: true });
    const salida = vTime(body.hora_salida, 'hora de salida', { required: true });
    if (hmToMin(salida) <= hmToMin(entrada)) {
      throw new HttpError(400, 'La hora de salida debe ser mayor que la hora de entrada.');
    }
    const tolerancia = vInt(body.tolerancia_min ?? 10, 'tolerancia', { min: 0, max: 120 });
    const dias = parseDays(body.dias);
    const result = await db
      .prepare(
        'INSERT INTO schedules (nombre, hora_entrada, hora_salida, tolerancia_min, dias, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(nombre, entrada, salida, tolerancia, dias, timeNow());
    return { horario: (await listSchedules()).find((h) => h.id === Number(result.lastInsertRowid)) };
  },
  { roles: ['admin'] },
);

route(
  'PATCH',
  '/api/horarios/:id',
  async ({ params, body }) => {
    const id = parseId(params.id, 'horario');
    const schedule = await db.prepare('SELECT * FROM schedules WHERE id = ?').get(id);
    if (!schedule) throw new HttpError(404, 'Horario no encontrado.');
    const nombre = body.nombre !== undefined ? vStr(body.nombre, 'nombre', { min: 3, max: 80 }) : schedule.nombre;
    const entrada = body.hora_entrada !== undefined ? vTime(body.hora_entrada, 'hora de entrada', { required: true }) : schedule.hora_entrada;
    const salida = body.hora_salida !== undefined ? vTime(body.hora_salida, 'hora de salida', { required: true }) : schedule.hora_salida;
    if (hmToMin(salida) <= hmToMin(entrada)) {
      throw new HttpError(400, 'La hora de salida debe ser mayor que la hora de entrada.');
    }
    const tolerancia = body.tolerancia_min !== undefined ? vInt(body.tolerancia_min, 'tolerancia', { min: 0, max: 120 }) : schedule.tolerancia_min;
    const dias = body.dias !== undefined ? parseDays(body.dias) : schedule.dias;
    await db.prepare(
      'UPDATE schedules SET nombre = ?, hora_entrada = ?, hora_salida = ?, tolerancia_min = ?, dias = ? WHERE id = ?',
    ).run(nombre, entrada, salida, tolerancia, dias, id);
    return { horario: (await listSchedules()).find((h) => h.id === id) };
  },
  { roles: ['admin'] },
);

// ---------------------------------------------------------------- justificaciones

route('GET', '/api/justificaciones', async ({ user, query }) => {
  const estado = query.get('estado') ? vEnum(query.get('estado'), 'estado', ['pendiente', 'aprobado', 'rechazado']) : '';
  const conditions = [];
  const params = [];

  if (user.rol === 'practicante') {
    conditions.push('j.user_id = ?');
    params.push(user.id);
  } else if (user.rol === 'supervisor' && user.area_id) {
    conditions.push('u.area_id = ?');
    params.push(user.area_id);
  }
  if (estado) {
    conditions.push('j.estado = ?');
    params.push(estado);
  }

  const rows = await db
    .prepare(
      `SELECT j.*, u.nombres, u.apellidos, u.dni, u.area_id,
              a.nombre AS area_nombre, a.color AS area_color,
              r.nombres AS revisor_nombres, r.apellidos AS revisor_apellidos
       FROM justifications j
       JOIN users u ON u.id = j.user_id
       LEFT JOIN areas a ON a.id = u.area_id
       LEFT JOIN users r ON r.id = j.revisado_por
       ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
       ORDER BY CASE WHEN j.estado = 'pendiente' THEN 0 ELSE 1 END, j.fecha DESC, j.created_at DESC`,
    )
    .all(...params);

  const pendientes = (await db
    .prepare(
      `SELECT COUNT(*) AS n FROM justifications j
       JOIN users u ON u.id = j.user_id
       WHERE j.estado = 'pendiente'
       ${user.rol === 'supervisor' && user.area_id ? 'AND u.area_id = ?' : ''}
       ${user.rol === 'practicante' ? 'AND j.user_id = ?' : ''}`,
    )
    .get(
      ...(user.rol === 'supervisor' && user.area_id
        ? [user.area_id]
        : user.rol === 'practicante'
          ? [user.id]
          : []),
    )).n;

  return {
    rows,
    pendientes: Number(pendientes),
    puedeRevisar: ['admin', 'supervisor'].includes(user.rol),
  };
});

route(
  'POST',
  '/api/justificaciones',
  async ({ user, body }) => {
    if (user.rol !== 'practicante') {
      throw new HttpError(403, 'Solo los practicantes pueden registrar justificaciones.');
    }
    const now = nowParts();
    const fecha = vDate(body.fecha, 'fecha');
    if (fecha > now.date) throw new HttpError(400, 'No puedes justificar una fecha futura.');
    if (user.fecha_inicio && fecha < user.fecha_inicio) {
      throw new HttpError(400, 'La fecha está fuera de tu periodo de prácticas.');
    }
    if (user.fecha_fin && fecha > user.fecha_fin) {
      throw new HttpError(400, 'La fecha está fuera de tu periodo de prácticas.');
    }
    const motivo = vEnum(body.motivo, 'motivo', MOTIVOS);
    const detalle = vStr(body.detalle, 'detalle', { min: 5, max: 500 });

    const duplicate = await db
      .prepare(
        "SELECT id FROM justifications WHERE user_id = ? AND fecha = ? AND estado IN ('pendiente', 'aprobado')",
      )
      .get(user.id, fecha);
    if (duplicate) throw new HttpError(409, 'Ya existe una justificación para esa fecha.');

    const attendance = await todayRecord(user.id, fecha);
    if (attendance?.estado === 'justificado') {
      throw new HttpError(409, 'Ese día ya figura como justificado.');
    }

    const result = await db
      .prepare(
        `INSERT INTO justifications (user_id, fecha, motivo, detalle, estado, created_at)
         VALUES (?, ?, ?, ?, 'pendiente', ?)`,
      )
      .run(user.id, fecha, motivo, detalle, timeNow());
    return {
      justificacion: await db
        .prepare('SELECT * FROM justifications WHERE id = ?')
        .get(Number(result.lastInsertRowid)),
    };
  },
  { roles: ['practicante'] },
);

route(
  'PATCH',
  '/api/justificaciones/:id',
  async ({ user, params, body }) => {
    const id = parseId(params.id, 'justificación');
    const row = await db
      .prepare(
        `SELECT j.*, u.area_id, u.nombres, u.apellidos
         FROM justifications j JOIN users u ON u.id = j.user_id
         WHERE j.id = ?`,
      )
      .get(id);
    if (!row) throw new HttpError(404, 'Justificación no encontrada.');
    if (user.rol === 'supervisor' && user.area_id && row.area_id !== user.area_id) {
      throw new HttpError(403, 'La justificación pertenece a otra área.');
    }
    if (row.estado !== 'pendiente') {
      throw new HttpError(409, 'Esta justificación ya fue revisada.');
    }
    const estado = vEnum(body.estado, 'estado', ['aprobado', 'rechazado']);
    const respuesta = vStr(body.respuesta || '', 'respuesta', {
      required: estado === 'rechazado',
      min: 3,
      max: 300,
    });
    const now = timeNow();

    await db.prepare(
      "UPDATE justifications SET estado = ?, respuesta = ?, revisado_por = ?, revisado_at = ? WHERE id = ?",
    ).run(estado, respuesta || null, user.id, now, id);

    if (estado === 'aprobado') {
      const existing = await todayRecord(row.user_id, row.fecha);
      if (existing) {
        await db.prepare(
          "UPDATE attendance SET estado = 'justificado', notas = COALESCE(NULLIF(notas, ''), ?), updated_at = ? WHERE id = ?",
        ).run(`Justificación aprobada: ${row.motivo}`, now, existing.id);
      } else {
        await db.prepare(
          `INSERT INTO attendance (user_id, fecha, estado, notas, origen, created_at, updated_at)
           VALUES (?, ?, 'justificado', ?, 'justificacion', ?, ?)`,
        ).run(row.user_id, row.fecha, `Justificación aprobada: ${row.motivo}`, now, now);
      }
    }

    return {
      ok: true,
      estado,
      justificacion: await db.prepare('SELECT * FROM justifications WHERE id = ?').get(id),
    };
  },
  { roles: ['admin', 'supervisor'] },
);

// ---------------------------------------------------------------- reportes

route(
  'GET',
  '/api/reportes',
  async ({ user, query }) => reportQuery(user, query),
  { roles: ['admin', 'supervisor'] },
);

route(
  'GET',
  '/api/reportes/export',
  async ({ user, query, res }) => {
    const now = nowParts();
    const to = query.get('to') ? vDate(query.get('to'), 'hasta') : now.date;
    const from = query.get('from') ? vDate(query.get('from'), 'desde') : monthStart(now.date);
    assertRange(from, to);
    const areaId = query.get('areaId') ? vInt(query.get('areaId'), 'area', { min: 1 }) : null;
    const userId = query.get('userId') ? vInt(query.get('userId'), 'practicante', { min: 1 }) : null;
    const tipo = query.get('tipo') === 'detalle' ? 'detalle' : 'resumen';

    let headers;
    let rows;
    if (tipo === 'detalle') {
      rows = await attendanceDetail(user, from, to, areaId, userId);
      headers = ['DNI', 'Apellidos', 'Nombres', 'Área', 'Universidad', 'Carrera', 'Fecha', 'Entrada', 'Salida', 'Horas', 'Estado', 'Origen', 'Latitud', 'Longitud', 'Notas'];
    } else {
      const report = await reportQuery(user, query);
      rows = report.rows.map((row) => [
        row.dni,
        row.apellidos,
        row.nombres,
        row.area_nombre || '',
        row.universidad || '',
        row.carrera || '',
        row.diasAsistidos,
        row.tardanzas,
        row.faltas,
        row.justificados,
        row.horas.toFixed(2),
        row.horasEsperadas.toFixed(2),
        `${row.cumplimiento}%`,
      ]);
      headers = ['DNI', 'Apellidos', 'Nombres', 'Área', 'Universidad', 'Carrera', 'Días asistidos', 'Tardanzas', 'Faltas', 'Justificados', 'Horas', 'Horas esperadas', 'Cumplimiento'];
    }

    const workbook = createXlsx(headers, rows, tipo === 'detalle' ? 'Detalle de asistencia' : 'Resumen de asistencia');
    const filename = `asistencia-practicantes-${from}-a-${to}-${tipo}.xlsx`;
    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    });
    res.end(workbook);
    return undefined;
  },
  { roles: ['admin', 'supervisor'] },
);

// ---------------------------------------------------------------- constancia

route('GET', '/api/constancia/:id', async ({ user, params, query, res }) => {
  if (user.rol === 'practicante') throw new HttpError(403, 'La constancia debe ser emitida por administración o supervisión.');
  const target = assertPractitionerAccess(user, await getPractitioner(parseId(params.id, 'practicante')));
  const practitionerCode = target.codigo_practicante || `PRA-${String(target.id).padStart(5, '0')}`;
  const now = nowParts();
  const to = query.get('to') ? vDate(query.get('to'), 'hasta') : now.date;
  const from = query.get('from') ? vDate(query.get('from'), 'desde') : monthStart(now.date);
  assertRange(from, to, 3660);

  const summary = await summaryForUser(target, from, to);
  const recordedRows = await db
    .prepare('SELECT * FROM attendance WHERE user_id = ? AND fecha BETWEEN ? AND ? ORDER BY fecha')
    .all(target.id, summary.desde, summary.hasta);
  const rows = [
    ...recordedRows,
    ...(await automaticAbsenceRows(target, summary.desde, summary.hasta)),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha));

  const admin = await db
    .prepare("SELECT nombres, apellidos FROM users WHERE rol = 'admin' ORDER BY id LIMIT 1")
    .get();
  const muni = await currentMuni();
  const totalHours = Math.floor(summary.minutos / 60);
  const remainingMinutes = summary.minutos % 60;
  const hoursText =
    summary.minutos === 0
      ? 'cero (0) horas'
      : `${totalHours} (${totalHours}) horas${
          remainingMinutes ? ` y ${remainingMinutes} (${remainingMinutes}) minutos` : ''
        }`;

  const detailRows = rows
    .map((row) => {
      const minutes = recordMinutes(row, now.date, now.minutes);
      const estadoLabel = {
        presente: 'Asistió',
        tarde: 'Asistió (tardanza)',
        justificado: 'Justificado',
        permiso: 'Permiso',
        falta: 'Falta',
      }[row.estado] || row.estado;
      return `<tr>
        <td>${escapeHtml(longDate(row.fecha))}</td>
        <td>${escapeHtml(row.entrada || '—')}</td>
        <td>${escapeHtml(row.salida || '—')}</td>
        <td>${minutes ? `${(minutes / 60).toFixed(2)} h` : '—'}</td>
        <td>${escapeHtml(estadoLabel)}</td>
      </tr>`;
    })
    .join('');

  const nonce = crypto.randomBytes(16).toString('base64');
  const logoFile = brandFilePath(muni, '/icons/icon.svg');
  const logo = logoFile
    ? `<img class="brand-logo" src="data:${
        BRAND_MIME[logoFile.slice(logoFile.lastIndexOf('.')).toLowerCase()] || 'image/png'
      };base64,${readFileSync(logoFile).toString('base64')}" alt="Logo ${escapeHtml(
        muni.muni_nombre || 'municipal',
      )}">`
    : `<svg viewBox="0 0 64 64" width="58" height="58" aria-hidden="true">
    <rect width="64" height="64" rx="14" fill="#0c3d33"/>
    <circle cx="32" cy="18" r="6" fill="#d9a521"/>
    <path d="M32 25 L47 33 H17 Z" fill="#f7f5ef"/>
    <rect x="20" y="36" width="5" height="13" fill="#f7f5ef"/>
    <rect x="29.5" y="36" width="5" height="13" fill="#f7f5ef"/>
    <rect x="39" y="36" width="5" height="13" fill="#f7f5ef"/>
    <rect x="17" y="51" width="30" height="4" rx="2" fill="#f7f5ef"/>
  </svg>`;

  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Constancia de prácticas · ${escapeHtml(target.nombres)} ${escapeHtml(target.apellidos)}</title>
<style>
  :root { --ink:#102a25; --muted:#5c6f69; --line:#d8d2c2; --brand:#0c5c4a; --gold:#b58a1b; }
  * { box-sizing: border-box; }
  body { margin:0; background:#e9e6dc; color:var(--ink); font-family: system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; }
  .page { width: 210mm; min-height: 297mm; margin: 18px auto; background:#fff; padding: 20mm 18mm; box-shadow: 0 20px 60px rgba(0,0,0,.16); position:relative; }
  .top { display:flex; align-items:center; gap:14px; border-bottom:2px solid var(--brand); padding-bottom:14px; }
  .brand-logo { width:auto; max-width:84px; height:58px; object-fit:contain; flex:none; }
  .top h1 { margin:0; font-size:16px; letter-spacing:.04em; text-transform:uppercase; }
  .top p { margin:3px 0 0; font-size:11px; color:var(--muted); }
  .doc { text-align:center; margin: 28px 0 22px; }
  .doc .eyebrow { font-size:10px; letter-spacing:.22em; text-transform:uppercase; color:var(--gold); font-weight:700; }
  .doc h2 { font-family: Georgia, "Times New Roman", serif; font-size:30px; margin:8px 0 0; letter-spacing:.01em; }
  .body { font-size:12.5px; line-height:1.85; text-align:justify; }
  .body strong { font-weight:700; }
  .grid { display:grid; grid-template-columns:1fr 1fr; gap:0 28px; margin:20px 0 8px; border-top:1px solid var(--line); border-bottom:1px solid var(--line); padding:14px 0; }
  .grid div { display:flex; justify-content:space-between; gap:10px; font-size:11.5px; padding:3px 0; }
  .grid span:first-child { color:var(--muted); }
  .grid span:last-child { font-weight:600; text-align:right; }
  table { width:100%; border-collapse:collapse; margin-top:16px; font-size:10px; }
  th { background:#f2f6f3; text-align:left; padding:6px 8px; border-bottom:1px solid var(--line); font-size:9px; letter-spacing:.06em; text-transform:uppercase; color:#41544e; }
  td { padding:5px 8px; border-bottom:1px solid #eeeae0; }
  .note { margin-top:14px; font-size:10px; color:var(--muted); }
  .signs { display:flex; gap:50px; margin-top:56px; }
  .sign { flex:1; text-align:center; font-size:10.5px; color:var(--muted); }
  .sign .line { border-top:1px solid #8d8a7e; margin-bottom:6px; padding-top:0; }
  .sign strong { display:block; color:var(--ink); font-size:11px; }
  .foot { position:absolute; bottom:12mm; left:18mm; right:18mm; display:flex; justify-content:space-between; font-size:9px; color:var(--muted); border-top:1px solid var(--line); padding-top:8px; }
  .actions { position:fixed; top:16px; right:16px; display:flex; gap:8px; }
  .actions button { border:0; background:var(--brand); color:#fff; font:600 12px system-ui; padding:10px 16px; border-radius:8px; cursor:pointer; box-shadow:0 6px 20px rgba(12,92,74,.3); }
  @media print {
    body { background:#fff; }
    .page { margin:0; box-shadow:none; width:auto; min-height:auto; padding: 16mm 16mm; }
    .actions { display:none; }
    .foot { position:static; margin-top:40px; }
    @page { size: A4; margin: 0; }
  }
  @media (max-width: 720px) {
    .page { width:100%; min-height:auto; padding:22px; }
    .grid { grid-template-columns:1fr; }
    .signs { gap:24px; }
  }
</style>
</head>
<body>
  <div class="actions"><button id="print" type="button">Imprimir / Guardar PDF</button></div>
  <main class="page">
    <header class="top">
      ${logo}
      <div>
        <h1>${escapeHtml(muni.muni_nombre || 'Municipalidad')}</h1>
        <p>${escapeHtml(muni.muni_direccion || '')} · ${escapeHtml(muni.muni_telefono || '')}</p>
      </div>
    </header>

    <div class="doc">
      <div class="eyebrow">Programa de prácticas preprofesionales</div>
      <h2>Constancia de prácticas</h2>
    </div>

    <div class="body">
      <p>La <strong>${escapeHtml(muni.muni_nombre || 'Municipalidad')}</strong> hace constar que
      <strong>${escapeHtml(target.nombres)} ${escapeHtml(target.apellidos)}</strong>,
      identificado(a) con DNI <strong>${escapeHtml(target.dni)}</strong>,
      estudiante de <strong>${escapeHtml(target.carrera || 'su carrera profesional')}</strong> en
      <strong>${escapeHtml(target.universidad || 'su casa de estudios')}</strong>,
      realizó prácticas preprofesionales en el área de
      <strong>${escapeHtml(target.area_nombre || 'la municipalidad')}</strong>,
      bajo el horario de <strong>${escapeHtml(target.hora_entrada || '—')} a ${escapeHtml(target.hora_salida || '—')}</strong>,
      durante el periodo del <strong>${escapeHtml(longDate(summary.desde))}</strong> al
      <strong>${escapeHtml(longDate(summary.hasta))}</strong>.</p>

      <p>Durante dicho periodo, registró un total de <strong>${hoursText}</strong> cronológicas,
      con <strong>${summary.diasAsistidos}</strong> día(s) de asistencia efectiva,
      <strong>${summary.tardanzas}</strong> tardanza(s) y
      <strong>${summary.faltas}</strong> falta(s) debidamente registradas en el sistema.</p>

      <div class="grid">
        <div><span>Código de practicante</span><span>${escapeHtml(practitionerCode)}</span></div>
        <div><span>Periodo</span><span>${escapeHtml(summary.desde)} — ${escapeHtml(summary.hasta)}</span></div>
        <div><span>Área</span><span>${escapeHtml(target.area_nombre || '—')}</span></div>
        <div><span>Horas acumuladas</span><span>${summary.horas.toFixed(1)} h</span></div>
        <div><span>Días asistidos</span><span>${summary.diasAsistidos}</span></div>
        <div><span>Cumplimiento</span><span>${summary.cumplimiento}%</span></div>
        <div><span>Emitido</span><span>${escapeHtml(longDateTime(now.iso))}</span></div>
      </div>
    </div>

    <table>
      <thead><tr><th>Fecha</th><th>Entrada</th><th>Salida</th><th>Horas</th><th>Estado</th></tr></thead>
      <tbody>${detailRows || '<tr><td colspan="5">Sin registros en el periodo.</td></tr>'}</tbody>
    </table>
    <p class="note">Documento generado por el Sistema de Asistencia de Practicantes de la ${escapeHtml(
      muni.muni_nombre || 'Municipalidad',
    )}. Válido sin enmendaduras.</p>

    <div class="signs">
      <div class="sign">
        <div class="line"></div>
        <strong>${escapeHtml(admin ? `${admin.nombres} ${admin.apellidos}` : 'Recursos Humanos')}</strong>
        Jefa(e) de Recursos Humanos
      </div>
      <div class="sign">
        <div class="line"></div>
        <strong>${escapeHtml(target.area_responsable || 'Responsable del área')}</strong>
        Responsable del área de ${escapeHtml(target.area_nombre || 'prácticas')}
      </div>
    </div>

    <div class="foot">
      <span>${escapeHtml(muni.muni_nombre || '')} · ${escapeHtml(muni.muni_siglas || '')}</span>
      <span>Constancia generada electrónicamente</span>
    </div>
  </main>
  <script nonce="${nonce}">
    document.getElementById('print').addEventListener('click', function () { window.print(); });
  </script>
</body>
</html>`;

  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none';`,
  });
  res.end(html);
  return undefined;
});

// ---------------------------------------------------------------- configuración

route(
  'GET',
  '/api/config',
  async () => {
    const settings = await getSettings();
    return {
      settings: Object.fromEntries(EDITABLE_SETTINGS.map((key) => [key, settings[key] ?? ''])),
      areas: await listAreas(),
      horarios: await listSchedules(),
      catalogos: await db.prepare('SELECT id, tipo, nombre FROM education_catalog ORDER BY tipo, lower(nombre)').all(),
    };
  },
  { roles: ['admin'] },
);

route(
  'POST',
  '/api/catalogos',
  async ({ body }) => {
    const tipo = vEnum(body.tipo, 'tipo de catálogo', ['universidad', 'instituto', 'carrera']);
    const nombre = vStr(body.nombre, 'nombre', { min: 2, max: 120 });
    const base = tipo === 'carrera' ? CARRERAS : tipo === 'universidad' ? UNIVERSIDADES : INSTITUTOS;
    const normalizar = (value) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('es');
    const yaIncluida = base.find((value) => normalizar(value) === normalizar(nombre));
    if (yaIncluida) return { existente: true, opcion: { tipo, nombre: yaIncluida } };
    const personalizadas = await db.prepare('SELECT id, tipo, nombre FROM education_catalog WHERE tipo = ?').all(tipo);
    const yaAgregada = personalizadas.find((item) => normalizar(item.nombre) === normalizar(nombre));
    if (yaAgregada) return { existente: true, opcion: yaAgregada };
    try {
      const result = await db.prepare('INSERT INTO education_catalog (tipo, nombre, created_at) VALUES (?, ?, ?)')
        .run(tipo, nombre, timeNow());
      return { opcion: { id: Number(result.lastInsertRowid), tipo, nombre } };
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) throw new HttpError(409, 'Esta opción ya existe en el catálogo.');
      throw error;
    }
  },
  { roles: ['admin'] },
);

route(
  'DELETE',
  '/api/catalogos/:id',
  async ({ params }) => {
    const id = parseId(params.id, 'opción de catálogo');
    const result = await db.prepare('DELETE FROM education_catalog WHERE id = ?').run(id);
    if (!result.changes) throw new HttpError(404, 'Opción de catálogo no encontrada.');
    return { eliminado: true, id };
  },
  { roles: ['admin'] },
);

route(
  'PATCH',
  '/api/config',
  async ({ body }) => {
    const updates = {};
    if (body.muni_nombre !== undefined) updates.muni_nombre = vStr(body.muni_nombre, 'nombre de la municipalidad', { min: 3, max: 120 });
    if (body.muni_siglas !== undefined) updates.muni_siglas = vStr(body.muni_siglas, 'siglas', { min: 2, max: 12 }).toUpperCase();
    if (body.muni_direccion !== undefined) updates.muni_direccion = vStr(body.muni_direccion, 'dirección', { required: false, max: 180 });
    if (body.muni_telefono !== undefined) updates.muni_telefono = vStr(body.muni_telefono, 'teléfono', { required: false, max: 30 });
    if (body.muni_correo !== undefined) updates.muni_correo = vEmail(body.muni_correo);
    if (body.muni_horario !== undefined) updates.muni_horario = vStr(body.muni_horario, 'horario de atención', { required: false, max: 120 });
    if (body.requerir_ubicacion !== undefined) updates.requerir_ubicacion = vBool(body.requerir_ubicacion) ? '1' : '0';
    if (body.requerir_biometria !== undefined) updates.requerir_biometria = vBool(body.requerir_biometria) ? '1' : '0';
    if (body.contraste_color !== undefined) updates.contraste_color = vEnum(body.contraste_color, 'contraste de color', ['normal', 'alto']);
    if (body.oficina_lat !== undefined) {
      const raw = String(body.oficina_lat ?? '').trim();
      if (!raw) {
        updates.oficina_lat = '';
      } else {
        const value = Number(raw);
        if (!Number.isFinite(value) || value < -90 || value > 90) throw new HttpError(400, 'La latitud no es válida.');
        updates.oficina_lat = String(value);
      }
    }
    if (body.oficina_lng !== undefined) {
      const raw = String(body.oficina_lng ?? '').trim();
      if (!raw) {
        updates.oficina_lng = '';
      } else {
        const value = Number(raw);
        if (!Number.isFinite(value) || value < -180 || value > 180) throw new HttpError(400, 'La longitud no es válida.');
        updates.oficina_lng = String(value);
      }
    }
    if (body.radio_m !== undefined) updates.radio_m = String(vInt(body.radio_m, 'radio', { min: 20, max: 5000 }));

    if (!Object.keys(updates).length) throw new HttpError(400, 'No hay cambios para guardar.');
    await saveSettings(updates);
    const settings = await getSettings();
    return {
      settings: Object.fromEntries(EDITABLE_SETTINGS.map((key) => [key, settings[key] ?? ''])),
    };
  },
  { roles: ['admin'] },
);

route(
  'POST',
  '/api/config/branding',
  async ({ body }) => {
    const kind = vEnum(body.kind, 'tipo de imagen', ['logo', 'fondo']);
    const key = kind === 'logo' ? 'muni_logo' : 'muni_fondo';
    const dataUrl = String(body.dataUrl || '');
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
    if (!match) throw new HttpError(400, 'Usa una imagen PNG, JPG o WebP válida.');
    const type = BRAND_IMAGE_TYPES[match[1]];
    const image = Buffer.from(match[2], 'base64');
    const maxSize = kind === 'logo' ? 2 * 1024 * 1024 : 4 * 1024 * 1024;
    if (!image.length || image.length > maxSize || !type.signature(image)) {
      throw new HttpError(400, `La imagen no es válida o supera el límite de ${kind === 'logo' ? '2' : '4'} MB.`);
    }
    mkdirSync(BRAND_UPLOAD_DIR, { recursive: true });
    const filename = `brand-${crypto.randomUUID()}.${type.ext}`;
    writeFileSync(join(BRAND_UPLOAD_DIR, filename), image, { flag: 'wx' });
    const oldPath = (await getSettings())[key] || '';
    const path = `/uploads/${filename}`;
    await saveSettings({ [key]: path });
    if (oldPath !== path) removeBrandImage(oldPath);
    return { settings: await publicSettings() };
  },
  { roles: ['admin'] },
);

route(
  'DELETE',
  '/api/config/branding/:kind',
  async ({ params }) => {
    const kind = vEnum(params.kind, 'tipo de imagen', ['logo', 'fondo']);
    const key = kind === 'logo' ? 'muni_logo' : 'muni_fondo';
    const oldPath = (await getSettings())[key] || '';
    await saveSettings({ [key]: '' });
    removeBrandImage(oldPath);
    return { settings: await publicSettings() };
  },
  { roles: ['admin'] },
);

// ---------------------------------------------------------------- perfil

route(
  'PATCH',
  '/api/perfil/password',
  async ({ user, body }) => {
    const actual = vStr(body.actual, 'contraseña actual', { max: 100 });
    const nueva = vStr(body.nueva, 'nueva contraseña', { min: 8, max: 72 });
    if (!verifyPassword(actual, user.password_hash)) {
      throw new HttpError(400, 'La contraseña actual no es correcta.');
    }
    if (actual === nueva) {
      throw new HttpError(400, 'La nueva contraseña debe ser diferente a la actual.');
    }
    await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(nueva), user.id);
    return { ok: true };
  },
);

// ---------------------------------------------------------------- manejo de rutas

export async function handleApi(req, res, url) {
  try {
    if (!['GET', 'HEAD'].includes(req.method)) assertSameOrigin(req);
    const found = matchRoute(req.method, url.pathname);
    if (!found) {
      const exists = routes.some((item) => item.path === url.pathname);
      if (exists) throw new HttpError(405, 'Método no permitido.');
      throw new HttpError(404, 'Ruta no encontrada.');
    }

    const user = found.route.auth ? await requireUser(req, found.route.roles) : null;
    const limit = found.route.path === '/api/config/branding' ? 5_700_000 : undefined;
    const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readJson(req, limit) : {};
    const result = await found.route.handler({
      req,
      res,
      url,
      params: found.params,
      body,
      user,
      query: url.searchParams,
    });

    if (result !== undefined && !res.writableEnded) {
      json(res, 200, result);
    }
  } catch (error) {
    if (res.writableEnded) return;
    if (error instanceof HttpError) {
      json(res, error.status, {
        error: error.message,
        ...(error.code ? { code: error.code } : {}),
        ...(error.details ? { details: error.details } : {}),
      });
      return;
    }
    console.error('[api]', error);
    json(res, 500, { error: 'Ocurrió un error interno. Inténtalo nuevamente.' });
  }
}

export { SESSION_COOKIE, TZ };
