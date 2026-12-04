/**
 * Utilidades de fecha y hora.
 * Toda la logica del servidor trabaja con la hora oficial de la municipalidad.
 */
export const TZ = process.env.APP_TZ || 'America/Lima';

const WEEKDAYS = { Sun: 7, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
});

const longDateFmt = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'UTC',
  dateStyle: 'long',
});

const longDateTimeFmt = new Intl.DateTimeFormat('es-PE', {
  timeZone: TZ,
  dateStyle: 'long',
  timeStyle: 'short',
});

function pad(n) {
  return String(n).padStart(2, '0');
}

export function nowParts() {
  const parts = Object.fromEntries(
    partsFmt.formatToParts(new Date()).map((p) => [p.type, p.value]),
  );
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const time = `${parts.hour}:${parts.minute}`;
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  return {
    date,
    time,
    minutes,
    seconds: Number(parts.second),
    weekday: WEEKDAYS[parts.weekday] || 1,
    iso: new Date().toISOString(),
    tz: TZ,
  };
}

export function todayISO() {
  return nowParts().date;
}

export function hmToMin(value) {
  if (!value) return 0;
  const [h, m] = String(value).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minToHm(value) {
  const total = ((Math.round(value) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/** Minutos transcurridos entre dos horas HH:MM. */
export function minutesBetween(from, to) {
  return hmToMin(to) - hmToMin(from);
}

export function addDays(date, days) {
  const [y, m, d] = String(date).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function weekdayOf(date) {
  const [y, m, d] = String(date).split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return wd === 0 ? 7 : wd;
}

export function weekStart(date) {
  return addDays(date, 1 - weekdayOf(date));
}

export function eachDate(from, to) {
  const out = [];
  let cursor = from;
  let guard = 0;
  while (cursor <= to && guard < 800) {
    out.push(cursor);
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return out;
}

export function isWorkday(dias, date) {
  if (!dias) return false;
  const set = Array.isArray(dias) ? dias.map(Number) : String(dias).split(',').map(Number);
  return set.includes(weekdayOf(date));
}

export function scheduleMinutes(entrada, salida) {
  if (!entrada || !salida) return 0;
  let diff = minutesBetween(entrada, salida);
  if (diff < 0) diff += 1440;
  return Math.max(0, diff);
}

export function maxDate(...dates) {
  return dates.filter(Boolean).sort().at(-1) || '';
}

export function minDate(...dates) {
  return dates.filter(Boolean).sort()[0] || '';
}

export function longDate(date) {
  try {
    return longDateFmt.format(new Date(`${date}T12:00:00Z`));
  } catch {
    return date;
  }
}

export function longDateTime(iso) {
  try {
    return longDateTimeFmt.format(new Date(iso));
  } catch {
    return iso;
  }
}

export function round1(value) {
  return Math.round((Number(value) || 0) * 10) / 10;
}

export function monthStart(date) {
  return `${String(date).slice(0, 7)}-01`;
}
