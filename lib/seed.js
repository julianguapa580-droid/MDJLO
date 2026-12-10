import { db } from './db.js';
import { hashPassword } from './auth.js';
import {
  addDays,
  hmToMin,
  isWorkday,
  minToHm,
  nowParts,
  scheduleMinutes,
} from './time.js';

const DEMO_ENABLED = process.env.DEMO_SEED === '1' || (process.env.NODE_ENV !== 'production' && process.env.DEMO_SEED !== '0');
const DEMO_PASSWORD = '12345678';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(0x5eed2026);
const randInt = (min, max) => Math.floor(rand() * (max - min + 1)) + min;
const pick = (items) => items[Math.floor(rand() * items.length)];

async function getSetting(key) {
  return (await db.prepare('SELECT valor FROM settings WHERE clave = ?').get(key))?.valor || '';
}

async function setSetting(key, value) {
  await db.prepare(
    'INSERT INTO settings (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor',
  ).run(key, String(value));
}

function isoForDate(date, hour = 13) {
  return new Date(`${date}T${String(hour).padStart(2, '0')}:00:00.000Z`).toISOString();
}

async function seedBase() {
  const now = nowParts();
  const today = now.date;
  const shouldSeedDemoUsers =
    (await db.prepare('SELECT COUNT(*) AS n FROM users').get()).n === 0 &&
    (await db.prepare('SELECT COUNT(*) AS n FROM areas').get()).n === 0 &&
    (await db.prepare('SELECT COUNT(*) AS n FROM schedules').get()).n === 0;

  if ((await db.prepare('SELECT COUNT(*) AS n FROM areas').get()).n === 0) {
    const insert = db.prepare(
      'INSERT INTO areas (nombre, responsable, descripcion, color, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    const areas = [
      [
        'Recursos Humanos',
        'Lic. Lucía Ramírez Salazar',
        'Gestión del talento, bienestar del personal y coordinación del programa de prácticas.',
        '#0d5c4a',
      ],
      [
        'Tesorería y Finanzas',
        'CPC. Hernán Salas Medina',
        'Recaudación, pagos, control presupuestal y rendición de cuentas.',
        '#b7791f',
      ],
      [
        'Desarrollo Social',
        'Lic. Patricia Núñez Campos',
        'Programas sociales, participación vecinal, OMAPED y atención a poblaciones vulnerables.',
        '#2f6fb3',
      ],
      [
        'Obras Públicas',
        'Ing. Raúl Campos Herrera',
        'Proyectos de infraestructura, supervisión de obras y mantenimiento urbano.',
        '#9a4b2f',
      ],
      [
        'Asesoría Legal',
        'Abg. Mónica Delgado Paredes',
        'Contratos, normativa municipal, expedientes y defensa jurídica.',
        '#6b4fa3',
      ],
      [
        'Informática y Sistemas',
        'Ing. Víctor Rojas Aliaga',
        'Soporte técnico, redes, sistemas municipales y transformación digital.',
        '#237a74',
      ],
    ];
    for (const area of areas) await insert.run(...area, now.iso);
  }

  if ((await db.prepare('SELECT COUNT(*) AS n FROM schedules').get()).n === 0) {
    const insert = db.prepare(
      'INSERT INTO schedules (nombre, hora_entrada, hora_salida, tolerancia_min, dias, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    await insert.run('Jornada mañana', '08:00', '13:00', 10, '1,2,3,4,5', now.iso);
    await insert.run('Jornada tarde', '14:00', '18:00', 10, '1,2,3,4,5', now.iso);
    await insert.run('Jornada completa', '08:00', '16:00', 15, '1,2,3,4,5', now.iso);
  }

  if (shouldSeedDemoUsers) {
    const areaId = Object.fromEntries(
      (await db.prepare('SELECT id, nombre FROM areas').all()).map((row) => [row.nombre, row.id]),
    );
    const scheduleId = Object.fromEntries(
      (await db.prepare('SELECT id, nombre FROM schedules').all()).map((row) => [row.nombre, row.id]),
    );

    const insert = db.prepare(
      `INSERT INTO users
        (dni, nombres, apellidos, email, password_hash, rol, area_id, schedule_id,
         telefono, universidad, carrera, fecha_inicio, fecha_fin, estado, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    await insert.run(
      '40010001',
      'julian',
      'guapacha',
      'julianguapa717@gmail.com',
      hashPassword('12345678'),
      'admin',
      areaId['Recursos Humanos'],
      scheduleId['Jornada mañana'],
      '(01) 555 0142',
      '',
      'Jefa de Recursos Humanos',
      addDays(today, -900),
      null,
      'activo',
      now.iso,
    );

    await insert.run(
      '40010002',
      'Carlos',
      'Mendoza Ríos',
      'supervisor@santarosa.gob.pe',
      hashPassword('12345678'),
      'supervisor',
      null,
      null,
      '(01) 555 0188',
      '',
      'Coordinador del Programa de Prácticas',
      addDays(today, -600),
      null,
      'activo',
      now.iso,
    );

    const practicantes = [
      ['72140001', 'jose', 'moncada', 'josemoncada200@gmail.com', 'Recursos Humanos', 'Jornada mañana', 'Universidad Nacional Mayor de San Marcos', 'Administración', -75, 110, 'activo'],
      ['72140002', 'Diego', 'Quispe Huamán', 'diego.quispe@santarosa.gob.pe', 'Informática y Sistemas', 'Jornada tarde', 'Universidad Nacional de Ingeniería', 'Ingeniería de Sistemas', -75, 110, 'activo'],
      ['72140003', 'María', 'Fernández Rojas', 'maria.fernandez@santarosa.gob.pe', 'Tesorería y Finanzas', 'Jornada mañana', 'Pontificia Universidad Católica del Perú', 'Contabilidad', -60, 95, 'activo'],
      ['72140004', 'Jorge', 'Salazar Paredes', 'jorge.salazar@santarosa.gob.pe', 'Obras Públicas', 'Jornada completa', 'Universidad Nacional de Ingeniería', 'Ingeniería Civil', -90, 80, 'activo'],
      ['72140005', 'Camila', 'Ríos Navarro', 'camila.rios@santarosa.gob.pe', 'Desarrollo Social', 'Jornada mañana', 'Universidad Nacional de San Martín', 'Psicología', -45, 130, 'activo'],
      ['72140006', 'Luis', 'Paredes Chávez', 'luis.paredes@santarosa.gob.pe', 'Asesoría Legal', 'Jornada tarde', 'Universidad Nacional Mayor de San Marcos', 'Derecho', -70, 100, 'activo'],
      ['72140007', 'Valeria', 'Mendoza Cruz', 'valeria.mendoza@santarosa.gob.pe', 'Recursos Humanos', 'Jornada tarde', 'Universidad San Ignacio de Loyola', 'Administración', -30, 140, 'activo'],
      ['72140008', 'Sebastián', 'Flores Aguilar', 'sebastian.flores@santarosa.gob.pe', 'Informática y Sistemas', 'Jornada mañana', 'Universidad Tecnológica del Perú', 'Ingeniería de Software', -50, 120, 'activo'],
      ['72140009', 'Daniela', 'Castro León', 'daniela.castro@santarosa.gob.pe', 'Desarrollo Social', 'Jornada tarde', 'Pontificia Universidad Católica del Perú', 'Trabajo Social', -65, 105, 'activo'],
      ['72140010', 'Renzo', 'Aguilar Vega', 'renzo.aguilar@santarosa.gob.pe', 'Obras Públicas', 'Jornada mañana', 'Universidad Ricardo Palma', 'Arquitectura', -40, 125, 'activo'],
      ['72140011', 'Fiorella', 'Ponce Díaz', 'fiorella.ponce@santarosa.gob.pe', 'Tesorería y Finanzas', 'Jornada tarde', 'Universidad del Pacífico', 'Economía', -55, 115, 'activo'],
      ['72140012', 'Marco', 'Benites Rojas', 'marco.benites@santarosa.gob.pe', 'Asesoría Legal', 'Jornada mañana', 'Universidad Nacional Mayor de San Marcos', 'Derecho', -150, -15, 'inactivo'],
    ];

    for (const [dni, nombres, apellidos, email, area, schedule, universidad, carrera, startOffset, endOffset, estado] of practicantes) {
      await insert.run(
        dni,
        nombres,
        apellidos,
        email,
        hashPassword(DEMO_PASSWORD),
        'practicante',
        areaId[area],
        scheduleId[schedule],
        `9${randInt(10, 89)} ${randInt(100, 999)} ${randInt(100, 999)}`,
        universidad,
        carrera,
        addDays(today, startOffset),
        addDays(today, endOffset),
        estado,
        now.iso,
      );
    }
  }
}

async function practitionersFull() {
  return db
    .prepare(
      `SELECT u.*, s.hora_entrada, s.hora_salida, s.tolerancia_min,
              COALESCE(NULLIF(u.dias_asistencia, ''), s.dias) AS dias
       FROM users u
       LEFT JOIN schedules s ON s.id = u.schedule_id
       WHERE u.rol = 'practicante'
       ORDER BY u.id`,
    )
    .all();
}

async function insertAttendance(user, date, { entrada = null, salida = null, estado, notas = null }) {
  const now = nowParts();
  const exists = await db.prepare('SELECT id FROM attendance WHERE user_id = ? AND fecha = ?').get(user.id, date);
  if (exists) return;
  const entradaValue = entrada || null;
  const salidaValue = salida || null;
  const entradaTs = entradaValue ? new Date(`${date}T${entradaValue}:00-05:00`).toISOString() : null;
  const salidaTs = salidaValue ? new Date(`${date}T${salidaValue}:00-05:00`).toISOString() : null;
  await db.prepare(
    `INSERT INTO attendance
      (user_id, fecha, entrada, salida, entrada_ts, salida_ts, estado, notas, origen, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'demo', ?, ?)`,
  ).run(user.id, date, entradaValue, salidaValue, entradaTs, salidaTs, estado, notas, now.iso, now.iso);
}

async function insertJustification(user, date, motivo, detalle, estado, adminId, respuesta = '') {
  const exists = await db
    .prepare('SELECT id FROM justifications WHERE user_id = ? AND fecha = ?')
    .get(user.id, date);
  if (exists) return;
  await db.prepare(
    `INSERT INTO justifications
      (user_id, fecha, motivo, detalle, estado, respuesta, revisado_por, created_at, revisado_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    user.id,
    date,
    motivo,
    detalle,
    estado,
    respuesta,
    estado === 'pendiente' ? null : adminId,
    isoForDate(date, 12),
    estado === 'pendiente' ? null : isoForDate(date, 16),
  );
}

async function generatePastDay(user, date) {
  if (!isWorkday(user.dias, date)) return;
  if (user.fecha_inicio && date < user.fecha_inicio) return;
  if (user.fecha_fin && date > user.fecha_fin) return;

  const entry = hmToMin(user.hora_entrada);
  const exit = entry + scheduleMinutes(user.hora_entrada, user.hora_salida);
  const roll = rand();

  if (roll < 0.845) {
    const entradaMin = entry - randInt(2, 14);
    const salidaMin = Math.max(entradaMin + 30, exit + randInt(-8, 22));
    await insertAttendance(user, date, {
      entrada: minToHm(entradaMin),
      salida: minToHm(salidaMin),
      estado: 'presente',
    });
    return;
  }

  if (roll < 0.93) {
    const entradaMin = entry + user.tolerancia_min + randInt(2, 24);
    const salidaMin = Math.max(entradaMin + 30, exit + randInt(-5, 25));
    await insertAttendance(user, date, {
      entrada: minToHm(entradaMin),
      salida: minToHm(salidaMin),
      estado: 'tarde',
    });
    return;
  }

  if (roll < 0.972) {
    const motivo = pick(['Salud', 'Universidad', 'Motivos familiares', 'Trámite personal']);
    await insertAttendance(user, date, { estado: 'justificado', notas: `Justificado: ${motivo}` });
    await insertJustification(
      user,
      date,
      motivo,
      'Justificación registrada durante la demostración del sistema.',
      'aprobado',
      await adminId(),
      'Aprobado por Recursos Humanos.',
    );
  }
}

async function adminId() {
  return (await db.prepare("SELECT id FROM users WHERE rol = 'admin' ORDER BY id LIMIT 1").get())?.id || null;
}

async function generateToday(user, now) {
  if (!isWorkday(user.dias, now.date)) return;
  if (user.fecha_inicio && now.date < user.fecha_inicio) return;
  if (user.fecha_fin && now.date > user.fecha_fin) return;
  if (await db.prepare('SELECT id FROM attendance WHERE user_id = ? AND fecha = ?').get(user.id, now.date)) return;

  const entry = hmToMin(user.hora_entrada);
  const exit = entry + scheduleMinutes(user.hora_entrada, user.hora_salida);

  if (now.minutes < entry + user.tolerancia_min + 3) return;

  const late = rand() < 0.12 && now.minutes > entry + user.tolerancia_min + 8;
  const entradaMin = late
    ? Math.min(now.minutes - 1, entry + user.tolerancia_min + randInt(3, 20))
    : entry - randInt(0, 12);

  if (entradaMin >= now.minutes) return;

  let salida = null;
  if (now.minutes >= exit + 2 && rand() < 0.75) {
    salida = minToHm(Math.min(now.minutes - 1, exit + randInt(-4, 18)));
    if (hmToMin(salida) <= entradaMin + 5) salida = null;
  }

  await insertAttendance(user, now.date, {
    entrada: minToHm(entradaMin),
    salida,
    estado: late ? 'tarde' : 'presente',
  });
}

async function seedDemoHistory() {
  const now = nowParts();
  const admin = await adminId();
  const users = await practitionersFull();
  const from = addDays(now.date, -75);

  for (const user of users) {
    for (let cursor = from; cursor <= now.date; cursor = addDays(cursor, 1)) {
      if (cursor === now.date) {
        await generateToday(user, now);
      } else {
        await generatePastDay(user, cursor);
      }
    }
  }

  await seedPendingJustifications(users, admin);

  await setSetting('demo_seeded_v1', '1');
  await setSetting('demo_last_day', now.date);
}

async function seedPendingJustifications(users, admin) {
  const now = nowParts();
  const candidates = [
    { user: users.find((u) => u.email === 'josemoncada200@gmail.com'), motivo: 'Salud', detalle: 'Cita médica programada en el hospital de la zona.' },
    { user: users.find((u) => u.email === 'diego.quispe@santarosa.gob.pe'), motivo: 'Universidad', detalle: 'Evaluación final de curso en la universidad.' },
    { user: users.find((u) => u.email === 'maria.fernandez@santarosa.gob.pe'), motivo: 'Trámite personal', detalle: 'Trámite de documentación en la SUNAT.' },
  ];

  for (const candidate of candidates) {
    if (!candidate.user) continue;
    const existing = await db
      .prepare(
        "SELECT id FROM justifications WHERE user_id = ? AND estado = 'pendiente' LIMIT 1",
      )
      .get(candidate.user.id);
    if (existing) continue;

    let date = null;
    for (let offset = 1; offset <= 7; offset += 1) {
      const day = addDays(now.date, -offset);
      if (!isWorkday(candidate.user.dias, day)) continue;
      if (candidate.user.fecha_inicio && day < candidate.user.fecha_inicio) continue;
      const rec = await db
        .prepare('SELECT id FROM attendance WHERE user_id = ? AND fecha = ?')
        .get(candidate.user.id, day);
      if (!rec) {
        date = day;
        break;
      }
    }
    if (!date) continue;
    await insertJustification(
      candidate.user,
      date,
      candidate.motivo,
      candidate.detalle,
      'pendiente',
      admin,
    );
  }
}

async function progressDemo() {
  const now = nowParts();
  const last = await getSetting('demo_last_day');
  if (last === now.date) return;

  const admin = await adminId();
  const users = await practitionersFull();
  const start = last && last < now.date ? addDays(last, 1) : addDays(now.date, -10);
  const from = start < addDays(now.date, -10) ? addDays(now.date, -10) : start;

  for (const user of users) {
    for (let cursor = from; cursor <= now.date; cursor = addDays(cursor, 1)) {
      if (cursor === now.date) await generateToday(user, now);
      else await generatePastDay(user, cursor);
    }
  }

  if (!last) await seedPendingJustifications(users, admin);
  await setSetting('demo_last_day', now.date);
}

export async function seedDatabase() {
  if (!DEMO_ENABLED) return;
  await seedBase();

  const seeded = await getSetting('demo_seeded_v1');
  if (!seeded) {
    await seedDemoHistory();
  } else {
    await progressDemo();
  }
}
