import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const DB_PATH = process.env.DB_PATH || join(here, '..', 'data', 'asiste.db');

mkdirSync(dirname(DB_PATH), { recursive: true });

const rawDb = new DatabaseSync(DB_PATH);

rawDb.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
`);

let txQueue = Promise.resolve();

function normalizeResult(result) {
  return {
    lastInsertRowid: result?.lastInsertRowid == null ? null : Number(result.lastInsertRowid),
    changes: Number(result?.changes ?? 0),
  };
}

export const db = {
  prepare(sql) {
    const stmt = rawDb.prepare(sql);
    return {
      all: (...params) => stmt.all(...params),
      get: (...params) => stmt.get(...params),
      run: (...params) => normalizeResult(stmt.run(...params)),
    };
  },
  exec(sql) {
    return rawDb.exec(sql);
  },
  transaction(work) {
    const run = async () => {
      rawDb.exec('BEGIN');
      try {
        const result = await work(db);
        rawDb.exec('COMMIT');
        return result;
      } catch (error) {
        try {
          rawDb.exec('ROLLBACK');
        } catch {
          // Ignora errores de rollback si la transacción ya fue cerrada.
        }
        throw error;
      }
    };
    const next = txQueue.then(run, run);
    txQueue = next.catch(() => {});
    return next;
  },
};

export const DB_BACKEND = `SQLite (${DB_PATH})`;

function ensureColumn(table, column, definition) {
  const columns = rawDb.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((item) => item.name === column)) {
    rawDb.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export async function initDb() {
  rawDb.exec(`
    CREATE TABLE IF NOT EXISTS areas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL UNIQUE,
      responsable TEXT,
      descripcion TEXT,
      color TEXT NOT NULL DEFAULT '#0d5c4a',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      hora_entrada TEXT NOT NULL,
      hora_salida TEXT NOT NULL,
      tolerancia_min INTEGER NOT NULL DEFAULT 10,
      dias TEXT NOT NULL DEFAULT '1,2,3,4,5',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS education_catalog (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo TEXT NOT NULL CHECK (tipo IN ('universidad', 'instituto', 'carrera')),
      nombre TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (tipo, nombre COLLATE NOCASE)
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dni TEXT NOT NULL UNIQUE,
      nombres TEXT NOT NULL,
      apellidos TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      rol TEXT NOT NULL DEFAULT 'practicante'
        CHECK (rol IN ('admin', 'supervisor', 'practicante')),
      area_id INTEGER REFERENCES areas(id) ON DELETE SET NULL,
      schedule_id INTEGER REFERENCES schedules(id) ON DELETE SET NULL,
      telefono TEXT,
      universidad TEXT,
      carrera TEXT,
      fecha_inicio TEXT,
      fecha_fin TEXT,
      estado TEXT NOT NULL DEFAULT 'activo'
        CHECK (estado IN ('activo', 'inactivo')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      fecha TEXT NOT NULL,
      entrada TEXT,
      salida TEXT,
      entrada_ts TEXT,
      salida_ts TEXT,
      estado TEXT NOT NULL DEFAULT 'presente'
        CHECK (estado IN ('presente', 'tarde', 'falta', 'justificado', 'permiso')),
      notas TEXT,
      lat REAL,
      lng REAL,
      origen TEXT NOT NULL DEFAULT 'app',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (user_id, fecha)
    );

    CREATE TABLE IF NOT EXISTS justifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      fecha TEXT NOT NULL,
      motivo TEXT NOT NULL,
      detalle TEXT,
      estado TEXT NOT NULL DEFAULT 'pendiente'
        CHECK (estado IN ('pendiente', 'aprobado', 'rechazado')),
      respuesta TEXT,
      revisado_por INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      revisado_at TEXT
    );

    CREATE TABLE IF NOT EXISTS settings (
      clave TEXT PRIMARY KEY,
      valor TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webauthn_credentials (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      public_key TEXT NOT NULL,
      counter INTEGER NOT NULL DEFAULT 0,
      transports TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_attendance_user_date ON attendance (user_id, fecha);
    CREATE INDEX IF NOT EXISTS idx_attendance_fecha ON attendance (fecha);
    CREATE INDEX IF NOT EXISTS idx_justifications_estado ON justifications (estado);
    CREATE INDEX IF NOT EXISTS idx_users_area ON users (area_id);
  `);

  ensureColumn('attendance', 'lat', 'REAL');
  ensureColumn('attendance', 'lng', 'REAL');
  ensureColumn('users', 'dias_asistencia', 'TEXT');
  ensureColumn('users', 'codigo_practicante', 'TEXT');

  const practitionersWithoutCode = rawDb.prepare(
    "SELECT id FROM users WHERE rol = 'practicante' AND COALESCE(codigo_practicante, '') = '' ORDER BY id",
  ).all();
  const assignPractitionerCode = rawDb.prepare('UPDATE users SET codigo_practicante = ? WHERE id = ?');
  for (const practitioner of practitionersWithoutCode) {
    assignPractitionerCode.run(`PRA-${String(practitioner.id).padStart(5, '0')}`, practitioner.id);
  }
  rawDb.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_users_codigo_practicante ON users(codigo_practicante) WHERE codigo_practicante IS NOT NULL',
  );

  const defaults = {
    muni_nombre: 'Municipalidad Distrital de Santa Rosa',
    muni_siglas: 'MDSR',
    muni_direccion: 'Jr. Los Alamos 145, Santa Rosa',
    muni_telefono: '(01) 555 0142',
    muni_correo: 'practicas@santarosa.gob.pe',
    muni_horario: 'Lunes a viernes, 7:30 a. m. - 4:30 p. m.',
    requerir_ubicacion: '1',
    requerir_biometria: '0',
    oficina_lat: '',
    oficina_lng: '',
    radio_m: '200',
    muni_logo: '/icons/muni-icon.png',
    muni_fondo: '/icons/muni-fondo.jpg',
    contraste_color: 'normal',
  };
  const insert = rawDb.prepare('INSERT OR IGNORE INTO settings (clave, valor) VALUES (?, ?)');
  for (const [key, value] of Object.entries(defaults)) insert.run(key, value);
}

export async function closeDb() {
  rawDb.close();
}
