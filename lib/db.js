import pg from 'pg';

const { Pool } = pg;

const SCHEMA_VERSION = 1;

/* ---------------------------------------------------------------------------
 * Conexión PostgreSQL (única base de datos soportada)
 * ------------------------------------------------------------------------- */

function postgresConfig() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
  if (/^postgres(ql)?:\/\//i.test(url)) {
    const parsed = new URL(url);
    return {
      host: parsed.hostname || '127.0.0.1',
      port: parsed.port ? Number(parsed.port) : 5432,
      user: decodeURIComponent(parsed.username || 'postgres'),
      password: decodeURIComponent(parsed.password || ''),
      database: decodeURIComponent((parsed.pathname || '').replace(/^\/+/, ''))
        || 'asistemuni',
      ssl: false,
    };
  }
  if (url) {
    throw new Error(
      'DATABASE_URL debe ser una cadena postgresql://. '
      + 'MySQL/MariaDB/SQLite/Supabase ya no están soportados.',
    );
  }
  const sslMode = String(process.env.PGSSLMODE || process.env.PG_SSL_MODE || 'disable').toLowerCase();
  return {
    host: process.env.PGHOST || process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.PGPORT || process.env.DB_PORT || 5432),
    user: process.env.PGUSER || process.env.DB_USER || 'postgres',
    password: process.env.PGPASSWORD || process.env.DB_PASSWORD || '',
    database: process.env.PGDATABASE || process.env.DB_NAME || 'asistemuni',
    ssl: (sslMode === 'require' || sslMode === 'verify-full')
      ? { rejectUnauthorized: sslMode === 'verify-full' }
      : false,
  };
}

const pool = new Pool({
  ...postgresConfig(),
  max: Number(process.env.DB_POOL_MAX || 10),
  idleTimeoutMillis: 30000,
  application_name: 'asiste-muni',
});

pool.on('error', (error) => {
  console.error('[db] Error inesperado en conexión de PostgreSQL:', error.message);
});

export const DB_BACKEND = 'PostgreSQL';

/* ---------------------------------------------------------------------------
 * Traducción del SQL de la aplicación (marcadores `?`) a PostgreSQL ($n)
 * ------------------------------------------------------------------------- */

function toPgPlaceholders(sql) {
  let out = '';
  let index = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'" && !inDouble && !(inSingle && sql[i - 1] === '\\')) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    if (ch === '?' && !inSingle && !inDouble) {
      index += 1;
      out += `$${index}`;
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Recorre el SQL carácter a carácter, ignorando las coincidencias que caen
 * dentro de literales de texto entre comillas simples.
 * `replacer(match, insertAt)` devuelve el texto sustituto o null para dejar
 * la coincidencia intacta.
 */
function transformOutsideLiterals(text, pattern, replacer) {
  const source = String(text);
  let out = '';
  let index = 0;
  let inSingle = false;
  while (index < source.length) {
    const ch = source[index];
    if (ch === "'") {
      inSingle = !inSingle;
      out += ch;
      index += 1;
      continue;
    }
    if (!inSingle) {
      pattern.lastIndex = index;
      const match = pattern.exec(source);
      if (match && match.index === index) {
        const groups = match.slice(1);
        const replacement = replacer(groups, match[0]);
        if (replacement !== null) {
          out += replacement;
          index += match[0].length;
          continue;
        }
      }
    }
    out += ch;
    index += 1;
  }
  return out;
}

export function pgSql(sql) {
  let query = String(sql);

  // INSERT OR IGNORE INTO -> INSERT INTO ... ON CONFLICT DO NOTHING
  if (/^\s*INSERT\s+OR\s+IGNORE\s+INTO/i.test(query)) {
    query = query.replace(/^(\s*)INSERT\s+OR\s+IGNORE\s+INTO/i, '$1INSERT INTO');
    query = `${query.replace(/;\s*$/, '')} ON CONFLICT DO NOTHING`;
  }

  const usesUpsert = /\bON\s+CONFLICT\b[\s\S]*\bDO\s+UPDATE\b/i.test(query);

  // coloc = ? COLLATE NOCASE -> LOWER(coloc) = LOWER(?) (búsqueda sin
  // distinción de mayúsculas, equivalente al comportamiento anterior).
  query = transformOutsideLiterals(
    query,
    /([A-Za-z_][\w.]*)\s*=\s*\?\s+COLLATE\s+NOCASE/gi,
    ([column]) => `LOWER(${column}) = LOWER(?)`,
  );

  // WHERE tabla.col = excluded.col -> WHERE NOT (tabla.col IS DISTINCT FROM excluded.col):
  // conserva la semántica de "solo actualizar si cambia" y funciona con nulos.
  if (usesUpsert) {
    query = transformOutsideLiterals(
      query,
      /\bWHERE\s+([\w."]+)\s*=\s*excluded\.(\w+)/gi,
      ([column, excludedColumn]) => `WHERE NOT (${column} IS DISTINCT FROM excluded.${excludedColumn})`,
    );
  }

  return toPgPlaceholders(query);
}

function normalizeValue(value) {
  if (value === undefined) return null;
  if (typeof value === 'bigint') return Number(value);
  return value;
}

function wrapClient(client) {
  return {
    prepare(rawSql) {
      const sql = pgSql(rawSql);
      return {
        async all(...params) {
          const result = await client.query(sql, params.map(normalizeValue));
          return result.rows;
        },
        async get(...params) {
          const result = await client.query(sql, params.map(normalizeValue));
          return result.rows[0];
        },
        async run(...params) {
          const hasReturning = /\bRETURNING\b/i.test(sql);
          const effectiveParams = hasReturning ? params : [...params, 'id'];
          const withReturning = hasReturning ? sql : `${sql} RETURNING "id"`;
          const result = await client.query(withReturning, effectiveParams.map(normalizeValue));
          const first = result.rows[0] || {};
          return {
            lastInsertRowid: first.id ?? null,
            changes: result.rowCount,
            rows: result.rows,
          };
        },
      };
    },
    async exec(rawSql) {
      for (const statement of String(rawSql).split(';').map((part) => part.trim()).filter(Boolean)) {
        await client.query(statement);
      }
    },
  };
}

export const db = wrapClient(pool);

export async function transaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(wrapClient(client));
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export const dbTransaction = transaction;

/* ---------------------------------------------------------------------------
 * Esquema
 * ------------------------------------------------------------------------- */

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS schema_meta (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS areas (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  nombre VARCHAR(160) NOT NULL UNIQUE,
  responsable VARCHAR(160),
  descripcion TEXT,
  color VARCHAR(16) NOT NULL DEFAULT '#0d5c4a',
  created_at VARCHAR(64) NOT NULL
);

CREATE TABLE IF NOT EXISTS schedules (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  nombre VARCHAR(160) NOT NULL,
  hora_entrada VARCHAR(8) NOT NULL,
  hora_salida VARCHAR(8) NOT NULL,
  tolerancia_min INT NOT NULL DEFAULT 10,
  dias VARCHAR(32) NOT NULL DEFAULT '1,2,3,4,5',
  created_at VARCHAR(64) NOT NULL
);

CREATE TABLE IF NOT EXISTS education_catalog (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  tipo VARCHAR(20) NOT NULL,
  nombre VARCHAR(200) NOT NULL,
  created_at VARCHAR(64) NOT NULL,
  CONSTRAINT idx_education_catalog_tipo_nombre UNIQUE (tipo, nombre),
  CONSTRAINT chk_education_tipo CHECK (tipo IN ('universidad', 'instituto', 'carrera'))
);

CREATE TABLE IF NOT EXISTS users (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  dni VARCHAR(32) NOT NULL UNIQUE,
  nombres VARCHAR(160) NOT NULL,
  apellidos VARCHAR(160) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  rol VARCHAR(20) NOT NULL DEFAULT 'practicante',
  area_id BIGINT REFERENCES areas(id) ON DELETE SET NULL,
  schedule_id BIGINT REFERENCES schedules(id) ON DELETE SET NULL,
  telefono VARCHAR(64),
  universidad VARCHAR(200),
  carrera VARCHAR(200),
  fecha_inicio VARCHAR(32),
  fecha_fin VARCHAR(32),
  estado VARCHAR(20) NOT NULL DEFAULT 'activo',
  created_at VARCHAR(64) NOT NULL,
  dias_asistencia VARCHAR(64),
  codigo_practicante VARCHAR(64),
  CONSTRAINT idx_users_codigo_practicante UNIQUE (codigo_practicante),
  CONSTRAINT chk_users_rol CHECK (rol IN ('admin', 'supervisor', 'practicante')),
  CONSTRAINT chk_users_estado CHECK (estado IN ('activo', 'inactivo'))
);

CREATE TABLE IF NOT EXISTS attendance (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fecha VARCHAR(16) NOT NULL,
  entrada VARCHAR(8),
  salida VARCHAR(8),
  entrada_ts VARCHAR(40),
  salida_ts VARCHAR(40),
  estado VARCHAR(20) NOT NULL DEFAULT 'presente',
  notas TEXT,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  origen VARCHAR(20) NOT NULL DEFAULT 'app',
  created_at VARCHAR(64) NOT NULL,
  updated_at VARCHAR(64) NOT NULL,
  CONSTRAINT idx_attendance_user_fecha UNIQUE (user_id, fecha)
);

CREATE INDEX IF NOT EXISTS idx_attendance_fecha ON attendance(fecha);

CREATE TABLE IF NOT EXISTS justifications (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fecha VARCHAR(16) NOT NULL,
  motivo VARCHAR(200) NOT NULL,
  detalle TEXT,
  estado VARCHAR(20) NOT NULL DEFAULT 'pendiente',
  respuesta TEXT,
  revisado_por BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at VARCHAR(64) NOT NULL,
  revisado_at VARCHAR(64),
  CONSTRAINT chk_justifications_estado CHECK (estado IN ('pendiente', 'aprobado', 'rechazado'))
);

CREATE INDEX IF NOT EXISTS idx_justifications_estado ON justifications(estado);

CREATE TABLE IF NOT EXISTS settings (
  clave VARCHAR(191) PRIMARY KEY,
  valor TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS webauthn_credentials (
  id VARCHAR(255) PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0,
  transports VARCHAR(255) NOT NULL DEFAULT '[]',
  created_at VARCHAR(64) NOT NULL
);
`;

async function ensureColumn(table, column, definition) {
  const { rows } = await pool.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`,
    [table, column],
  );
  if (!rows.length) {
    await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

async function seedSettings() {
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
  const insert = db.prepare(
    'INSERT INTO settings (clave, valor) VALUES (?, ?) ON CONFLICT (clave) DO NOTHING',
  );
  for (const [key, value] of Object.entries(defaults)) await insert.run(key, value);
}

async function backfillPractitionerCodes() {
  const { rows } = await pool.query(
    "SELECT id FROM users WHERE rol = 'practicante' AND COALESCE(codigo_practicante, '') = '' ORDER BY id",
  );
  for (const practitioner of rows) {
    await pool.query('UPDATE users SET codigo_practicante = $1 WHERE id = $2', [
      `PRA-${String(practitioner.id).padStart(5, '0')}`,
      practitioner.id,
    ]);
  }
}

async function syncIdentitySequences() {
  const tables = ['users', 'areas', 'schedules', 'attendance', 'justifications', 'education_catalog'];
  for (const table of tables) {
    await pool.query(
      `SELECT setval(pg_get_serial_sequence('${table}', 'id'),
                     GREATEST((SELECT COALESCE(MAX(id), 1) FROM ${table}), 1), true)`,
    ).catch(() => {});
  }
}

async function isFreshDatabase() {
  const { rows } = await pool.query(
    `SELECT 1 FROM information_schema.tables
     WHERE table_schema = current_schema()
       AND table_name IN ('users', 'attendance', 'areas', 'settings')`,
  );
  return rows.length === 0;
}

export async function initDb() {
  const fresh = await isFreshDatabase();
  await pool.query(SCHEMA_SQL);

  // Columnas añadidas con el tiempo; compatibles con bases ya existentes.
  await ensureColumn('attendance', 'lat', 'DOUBLE PRECISION');
  await ensureColumn('attendance', 'lng', 'DOUBLE PRECISION');
  await ensureColumn('users', 'dias_asistencia', 'VARCHAR(64)');
  await ensureColumn('users', 'codigo_practicante', 'VARCHAR(64)');

  await backfillPractitionerCodes();
  await seedSettings();
  await syncIdentitySequences();

  const version = await pool.query("SELECT valor FROM schema_meta WHERE clave = 'version'");
  if (!version.rows.length) {
    await pool.query(
      "INSERT INTO schema_meta (clave, valor) VALUES ('version', $1) ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor",
      [String(SCHEMA_VERSION)],
    );
  }

  if (fresh && process.env.DEMO_SEED === '1') {
    const { seedDatabase } = await import('./seed.js');
    await seedDatabase();
  }
}

export async function closeDb() {
  await pool.end();
}
