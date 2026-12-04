import { db } from './db.js';
import {
  addDays,
  eachDate,
  hmToMin,
  isWorkday,
  maxDate,
  minDate,
  minutesBetween,
  monthStart,
  nowParts,
  round1,
  scheduleMinutes,
  weekStart,
} from './time.js';

export function recordMinutes(rec, todayDate, nowMinutes) {
  if (!rec || !rec.entrada) return 0;
  if (rec.salida) return Math.max(0, minutesBetween(rec.entrada, rec.salida));
  if (rec.fecha === todayDate && nowMinutes != null) {
    return Math.max(0, nowMinutes - hmToMin(rec.entrada));
  }
  return 0;
}

export function emptySummary(desde, hasta) {
  return {
    desde,
    hasta,
    diasEsperados: 0,
    diasTranscurridos: 0,
    diasAsistidos: 0,
    tardanzas: 0,
    faltas: 0,
    justificados: 0,
    permisos: 0,
    incompletos: 0,
    registros: 0,
    minutos: 0,
    horas: 0,
    horasEsperadas: 0,
    cumplimiento: 0,
  };
}

/**
 * Resumen de un practicante para un periodo.
 * Las faltas se calculan sobre días cuyo horario ya terminó, sin penalizar una jornada en curso.
 */
export async function summaryForUser(user, from, to) {
  const now = nowParts();
  const start = maxDate(from, user.fecha_inicio || from);
  const end = minDate(to, user.fecha_fin || to, now.date);

  if (!start || !end || start > end) return emptySummary(start || from, end || to);

  const rows = await db
    .prepare('SELECT * FROM attendance WHERE user_id = ? AND fecha BETWEEN ? AND ? ORDER BY fecha')
    .all(user.id, start, end);
  const byDate = new Map(rows.map((row) => [row.fecha, row]));

  const dailyMinutes = scheduleMinutes(user.hora_entrada, user.hora_salida);
  let expected = 0;
  let expectedPast = 0;
  let attended = 0;
  let attendedPast = 0;
  let late = 0;
  let justified = 0;
  let justifiedPast = 0;
  let permiso = 0;
  let permisoPast = 0;
  let incomplete = 0;
  let minutes = 0;

  for (const date of eachDate(start, end)) {
    if (!isWorkday(user.dias, date)) continue;
    expected += 1;
    const isPast = date < now.date || (date === now.date && user.hora_salida && now.minutes >= hmToMin(user.hora_salida));
    if (isPast) expectedPast += 1;

    const rec = byDate.get(date);
    if (!rec) continue;

    if (rec.estado === 'justificado') {
      justified += 1;
      if (isPast) justifiedPast += 1;
    } else if (rec.estado === 'permiso') {
      permiso += 1;
      if (isPast) permisoPast += 1;
    } else if (rec.estado === 'presente' || rec.estado === 'tarde') {
      if (rec.entrada) {
        attended += 1;
        if (isPast) attendedPast += 1;
        if (rec.estado === 'tarde') late += 1;
      }
    }

    if (rec.entrada && !rec.salida && date < now.date) incomplete += 1;
    minutes += recordMinutes(rec, now.date, now.minutes);
  }

  const faltas = Math.max(0, expectedPast - attendedPast - justifiedPast - permisoPast);
  const expectedMinutes = expected * dailyMinutes;
  const cumplimiento = expectedMinutes > 0 ? round1((minutes / expectedMinutes) * 100) : 0;

  return {
    desde: start,
    hasta: end,
    diasEsperados: expected,
    diasTranscurridos: expectedPast,
    diasAsistidos: attended,
    tardanzas: late,
    faltas,
    justificados: justified,
    permisos: permiso,
    incompletos: incomplete,
    registros: rows.length,
    minutos: minutes,
    horas: round1(minutes / 60),
    horasEsperadas: round1(expectedMinutes / 60),
    cumplimiento,
  };
}

export function dayStatus(user, date, rec) {
  const now = nowParts();
  if (user.fecha_inicio && date < user.fecha_inicio) return 'fuera';
  if (user.fecha_fin && date > user.fecha_fin) return 'fuera';
  if (date > now.date) return 'futuro';
  if (!isWorkday(user.dias, date)) return 'descanso';
  if (rec) return rec.estado;
  if (date === now.date) {
    return user.hora_salida && now.minutes >= hmToMin(user.hora_salida) ? 'falta' : 'pendiente';
  }
  return 'falta';
}

export async function weekView(user) {
  const now = nowParts();
  const start = weekStart(now.date);
  const rows = await db
    .prepare('SELECT * FROM attendance WHERE user_id = ? AND fecha BETWEEN ? AND ?')
    .all(user.id, start, addDays(start, 6));
  const byDate = new Map(rows.map((row) => [row.fecha, row]));
  return eachDate(start, addDays(start, 6)).map((date) => {
    const rec = byDate.get(date) || null;
    return {
      fecha: date,
      estado: dayStatus(user, date, rec),
      entrada: rec?.entrada || null,
      salida: rec?.salida || null,
      minutos: recordMinutes(rec, now.date, now.minutes),
      esHoy: date === now.date,
    };
  });
}

export async function weeklySeries(areaId = null) {
  const now = nowParts();
  const from = addDays(now.date, -6);
  const params = [from, now.date];
  let filter = '';
  if (areaId) {
    filter = 'AND u.area_id = ?';
    params.push(areaId);
  }
  const rows = await db
    .prepare(
      `SELECT at.fecha, at.estado, COUNT(*) AS total
       FROM attendance at
       JOIN users u ON u.id = at.user_id
       WHERE u.rol = 'practicante' AND at.fecha BETWEEN ? AND ? ${filter}
       GROUP BY at.fecha, at.estado`,
    )
    .all(...params);

  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.fecha)) {
      map.set(row.fecha, {
        fecha: row.fecha,
        presente: 0,
        tarde: 0,
        justificado: 0,
        permiso: 0,
        falta: 0,
      });
    }
    const item = map.get(row.fecha);
    if (item[row.estado] !== undefined) item[row.estado] = Number(row.total);
  }

  return eachDate(from, now.date).map(
    (date) =>
      map.get(date) || {
        fecha: date,
        presente: 0,
        tarde: 0,
        justificado: 0,
        permiso: 0,
        falta: 0,
      },
  );
}

export async function monthProgress(user) {
  const now = nowParts();
  const from = monthStart(now.date);
  const summary = await summaryForUser(user, from, now.date);
  return { ...summary, desde: from, hasta: now.date };
}

export async function recentAttendance(userId, limit = 8) {
  return db
    .prepare('SELECT * FROM attendance WHERE user_id = ? ORDER BY fecha DESC LIMIT ?')
    .all(userId, limit);
}
