import pg from 'pg';

const { Pool } = pg;
pg.types.setTypeParser(20, Number);

const DATABASE_URL = process.env.DATABASE_URL || '';
const MYSQL_URL = process.env.MYSQL_URL
  || (/^(mysql|mariadb):\/\//i.test(DATABASE_URL) ? DATABASE_URL : '');
const USE_MYSQL = process.env.DB_CLIENT === 'mysql' || Boolean(MYSQL_URL);
const USE_POSTGRES = !USE_MYSQL && Boolean(DATABASE_URL);

if (!USE_MYSQL && !USE_POSTGRES && process.env.NODE_ENV === 'production') {
  throw new Error(
    'Configura DATABASE_URL con una cadena de PostgreSQL, MySQL o MariaDB en producción.',
  );
}

const sqlite = USE_MYSQL || USE_POSTGRES ? null : await import('./db-sqlite.js');

const pool = USE_POSTGRES ? new Pool({
  connectionString: DATABASE_URL,
  ssl:
    process.env.DATABASE_SSL === 'disable'
      ? false
      : process.env.DATABASE_SSL === 'no-verify'
        ? { rejectUnauthorized: false }
        : { rejectUnauthorized: true },
  max: Number(process.env.DB_POOL_MAX || 5),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
}) : null;

/* ---------------------------------------------------------------------------
 * MySQL / MariaDB
 * ------------------------------------------------------------------------- */

function mysqlConfigFromUrl(raw) {
  const url = new URL(raw);
  return {
    host: url.hostname || '127.0.0.1',
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username || 'root'),
    password: decodeURIComponent(url.password || ''),
    database: decodeURIComponent((url.pathname || '').replace(/^\/+/, ''))
      || process.env.MYSQL_DATABASE
      || process.env.DB_NAME
      || 'asistemuni',
  };
}

function mysqlSslOption() {
  const setting = String(process.env.MYSQL_SSL ?? process.env.DATABASE_SSL ?? '').toLowerCase();
  if (!setting || setting === 'disable' || setting === 'false' || setting === '0') return undefined;
  if (setting === 'no-verify') return { rejectUnauthorized: false };
  return { rejectUnauthorized: true };
}

let mysqlPool = null;
if (USE_MYSQL) {
  const mysqlModule = await import('mysql2/promise');
  const mysql = mysqlModule.default ?? mysqlModule;
  const connection = MYSQL_URL
    ? mysqlConfigFromUrl(MYSQL_URL)
    : {
        host: process.env.MYSQL_HOST || process.env.DB_HOST || '127.0.0.1',
        port: Number(process.env.MYSQL_PORT || process.env.DB_PORT || 3306),
        user: process.env.MYSQL_USER || process.env.DB_USER || 'root',
        password: process.env.MYSQL_PASSWORD || process.env.DB_PASSWORD || '',
        database: process.env.MYSQL_DATABASE || process.env.DB_NAME || 'asistemuni',
      };

  const ssl = mysqlSslOption();
  mysqlPool = mysql.createPool({
    ...connection,
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_POOL_MAX || 10),
    charset: 'utf8mb4',
    supportBigNumbers: true,
    bigNumberStrings: false,
    multipleStatements: false,
    ...(ssl ? { ssl } : {}),
  });

  // MariaDB/MySQL con ONLY_FULL_GROUP_BY rechaza algunas consultas de reportes.
  mysqlPool.pool.on('connection', (conn) => {
    conn.query(
      "SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'",
      () => {},
    );
  });
}

/**
 * Traduce el SQL compartido (estilo SQLite con algunos añadidos de PostgreSQL)
 * al dialecto de MySQL/MariaDB.
 */
export function mysqlSql(sql) {
  let query = String(sql).replace(/COLLATE\s+NOCASE/gi, '');
  query = query.replace(/^\s*INSERT\s+OR\s+IGNORE\s+INTO/i, 'INSERT IGNORE INTO');

  // ON CONFLICT (...) DO UPDATE SET -> ON DUPLICATE KEY UPDATE
  query = query.replace(
    /ON\s+CONFLICT\s*\([^)]*\)\s*DO\s+UPDATE\s+SET/gi,
    'ON DUPLICATE KEY UPDATE',
  );
  // ON CONFLICT (...) DO NOTHING -> no-op update sobre la primera clave.
  query = query.replace(/ON\s+CONFLICT\s*\(([^)]*)\)\s*DO\s+NOTHING/gi, (match, columns) => {
    const first = String(columns).split(',')[0].trim().replace(/[`\s]/g, '');
    return first ? `ON DUPLICATE KEY UPDATE ${first} = ${first}` : 'ON DUPLICATE KEY UPDATE id = id';
  });
  // PostgreSQL usa excluded.col; MySQL/MariaDB usan VALUES(col).
  query = query.replace(/excluded\.(\w+)/gi, 'VALUES($1)');
  // Al actualizar la fila existente, MySQL no necesita el nombre de la tabla.
  query = query.replace(/\battendance\.(lat|lng)\b/gi, '$1');

  // MySQL no admite WHERE dentro de ON DUPLICATE KEY UPDATE.
  if (/ON\s+DUPLICATE\s+KEY\s+UPDATE/i.test(query)) {
    query = query.replace(/\s+WHERE\s+[\w.]+\s*=\s*VALUES\(\w+\)\s*$/i, '');
  }

  return query;
}

function makeMysqlDb(client) {
  const query = (sql, params = []) => client.query(mysqlSql(sql), params);
  return {
    prepare(sql) {
      return {
        all: async (...params) => (await query(sql, params))[0],
        get: async (...params) => (await query(sql, params))[0][0],
        run: async (...params) => {
          const [result] = await query(sql, params);
          return {
            lastInsertRowid: result.insertId ?? null,
            changes: result.affectedRows,
            rows: Array.isArray(result) ? result : [],
          };
        },
      };
    },
    async exec(sql) {
      let result;
      for (const statement of String(sql).split(';').map((part) => part.trim()).filter(Boolean)) {
        result = await client.query(statement);
      }
      return result;
    },
    async transaction(work) {
      if (client !== mysqlPool) throw new Error('Nested database transactions are not supported.');
      const connection = await mysqlPool.getConnection();
      const tx = makeMysqlDb(connection);
      try {
        await connection.beginTransaction();
        const result = await work(tx);
        await connection.commit();
        return result;
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },
  };
}

async function initMysqlDb() {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS areas (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      nombre VARCHAR(160) NOT NULL UNIQUE,
      responsable VARCHAR(160),
      descripcion TEXT,
      color VARCHAR(16) NOT NULL DEFAULT '#0d5c4a',
      created_at VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE IF NOT EXISTS schedules (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      nombre VARCHAR(160) NOT NULL,
      hora_entrada VARCHAR(8) NOT NULL,
      hora_salida VARCHAR(8) NOT NULL,
      tolerancia_min INT NOT NULL DEFAULT 10,
      dias VARCHAR(32) NOT NULL DEFAULT '1,2,3,4,5',
      created_at VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE IF NOT EXISTS education_catalog (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      tipo VARCHAR(20) NOT NULL,
      nombre VARCHAR(200) NOT NULL,
      created_at VARCHAR(64) NOT NULL,
      UNIQUE KEY idx_education_catalog_tipo_nombre (tipo, nombre),
      CONSTRAINT chk_education_tipo CHECK (tipo IN ('universidad', 'instituto', 'carrera'))
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE IF NOT EXISTS users (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      dni VARCHAR(32) NOT NULL UNIQUE,
      nombres VARCHAR(160) NOT NULL,
      apellidos VARCHAR(160) NOT NULL,
      email VARCHAR(190) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      rol VARCHAR(20) NOT NULL DEFAULT 'practicante',
      area_id BIGINT NULL,
      schedule_id BIGINT NULL,
      telefono VARCHAR(64),
      universidad VARCHAR(200),
      carrera VARCHAR(200),
      fecha_inicio VARCHAR(32),
      fecha_fin VARCHAR(32),
      estado VARCHAR(20) NOT NULL DEFAULT 'activo',
      created_at VARCHAR(64) NOT NULL,
      dias_asistencia VARCHAR(64),
      codigo_practicante VARCHAR(64),
      UNIQUE KEY idx_users_codigo_practicante (codigo_practicante),
      CONSTRAINT chk_users_rol CHECK (rol IN ('admin', 'supervisor', 'practicante')),
      CONSTRAINT chk_users_estado CHECK (estado IN ('activo', 'inactivo')),
      CONSTRAINT fk_users_area FOREIGN KEY (area_id) REFERENCES areas(id) ON DELETE SET NULL,
      CONSTRAINT fk_users_schedule FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE IF NOT EXISTS attendance (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id BIGINT NOT NULL,
      fecha VARCHAR(16) NOT NULL,
      entrada VARCHAR(8),
      salida VARCHAR(8),
      entrada_ts VARCHAR(40),
      salida_ts VARCHAR(40),
      estado VARCHAR(20) NOT NULL DEFAULT 'presente',
      notas TEXT,
      lat DOUBLE,
      lng DOUBLE,
      origen VARCHAR(20) NOT NULL DEFAULT 'app',
      created_at VARCHAR(64) NOT NULL,
      updated_at VARCHAR(64) NOT NULL,
      UNIQUE KEY idx_attendance_user_fecha (user_id, fecha),
      KEY idx_attendance_fecha (fecha),
      CONSTRAINT chk_attendance_estado CHECK (estado IN ('presente', 'tarde', 'falta', 'justificado', 'permiso')),
      CONSTRAINT fk_attendance_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE IF NOT EXISTS justifications (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id BIGINT NOT NULL,
      fecha VARCHAR(16) NOT NULL,
      motivo VARCHAR(200) NOT NULL,
      detalle TEXT,
      estado VARCHAR(20) NOT NULL DEFAULT 'pendiente',
      respuesta TEXT,
      revisado_por BIGINT NULL,
      created_at VARCHAR(64) NOT NULL,
      revisado_at VARCHAR(64),
      KEY idx_justifications_estado (estado),
      CONSTRAINT chk_justifications_estado CHECK (estado IN ('pendiente', 'aprobado', 'rechazado')),
      CONSTRAINT fk_justifications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_justifications_revisor FOREIGN KEY (revisado_por) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE IF NOT EXISTS settings (
      clave VARCHAR(191) PRIMARY KEY,
      valor TEXT NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE IF NOT EXISTS webauthn_credentials (
      id VARCHAR(255) PRIMARY KEY,
      user_id BIGINT NOT NULL,
      public_key TEXT NOT NULL,
      counter BIGINT NOT NULL DEFAULT 0,
      transports VARCHAR(255) NOT NULL DEFAULT '[]',
      created_at VARCHAR(64) NOT NULL,
      CONSTRAINT fk_webauthn_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  // Columnas añadidas con el tiempo; compatibles con bases ya existentes.
  const ensureColumn = async (table, column, definition) => {
    const [rows] = await mysqlPool.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [table, column],
    );
    if (!rows.length) {
      await mysqlPool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  };
  await ensureColumn('attendance', 'lat', 'DOUBLE');
  await ensureColumn('attendance', 'lng', 'DOUBLE');
  await ensureColumn('users', 'dias_asistencia', 'VARCHAR(64)');
  await ensureColumn('users', 'codigo_practicante', 'VARCHAR(64)');
  await ensureColumn('users', 'created_at', "VARCHAR(64) NOT NULL DEFAULT ''");

  const [practitioners] = await mysqlPool.query(
    "SELECT id FROM users WHERE rol = 'practicante' AND COALESCE(codigo_practicante, '') = '' ORDER BY id",
  );
  for (const practitioner of practitioners) {
    await mysqlPool.query('UPDATE users SET codigo_practicante = ? WHERE id = ?', [
      `PRA-${String(practitioner.id).padStart(5, '0')}`,
      practitioner.id,
    ]);
  }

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
  const insert = db.prepare('INSERT IGNORE INTO settings (clave, valor) VALUES (?, ?)');
  for (const [key, value] of Object.entries(defaults)) await insert.run(key, value);
}

function postgresSql(sql) {
  let query = String(sql).replace(/COLLATE\s+NOCASE/gi, '');
  query = query.replace(/\bLIKE\b/gi, 'ILIKE');
  const ignoreDuplicate = /^\s*INSERT\s+OR\s+IGNORE\s+INTO/i.test(query);
  query = query.replace(/^\s*INSERT\s+OR\s+IGNORE\s+INTO/i, (match) => match.replace(/OR\s+IGNORE\s+/i, ''));
  if (ignoreDuplicate && !/\bON\s+CONFLICT\b/i.test(query)) query = query.replace(/;?\s*$/, ' ON CONFLICT DO NOTHING');
  let index = 0;
  query = query.replace(/\?/g, () => `$${++index}`);
  return query;
}

function makeDb(client) {
  const query = async (sql, params = []) => client.query(postgresSql(sql), params);
  return {
    prepare(sql) {
      return {
        all: async (...params) => (await query(sql, params)).rows,
        get: async (...params) => (await query(sql, params)).rows[0],
        run: async (...params) => {
          let statement = String(sql).trim().replace(/;$/, '');
          const isInsert = /^INSERT\b/i.test(statement);
          if (isInsert && !/\bRETURNING\b/i.test(statement)) statement += ' RETURNING *';
          const result = await query(statement, params);
          return {
            lastInsertRowid: result.rows[0]?.id ?? null,
            changes: result.rowCount,
            rows: result.rows,
          };
        },
      };
    },
    async exec(sql) {
      let result;
      for (const statement of String(sql).split(';').map((part) => part.trim()).filter(Boolean)) {
        result = await client.query(statement);
      }
      return result;
    },
    async transaction(work) {
      if (client !== pool) throw new Error('Nested database transactions are not supported.');
      const connection = await pool.connect();
      const tx = makeDb(connection);
      try {
        await connection.query('BEGIN');
        const result = await work(tx);
        await connection.query('COMMIT');
        return result;
      } catch (error) {
        await connection.query('ROLLBACK');
        throw error;
      } finally {
        connection.release();
      }
    },
  };
}

function makeSqliteDb(client) {
  const adapter = {
    prepare: (sql) => client.prepare(sql),
    exec: (sql) => client.exec(sql),
    async transaction(work) {
      client.exec('BEGIN');
      try {
        const result = await work(adapter);
        client.exec('COMMIT');
        return result;
      } catch (error) {
        client.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return adapter;
}

export const db = USE_MYSQL
  ? makeMysqlDb(mysqlPool)
  : USE_POSTGRES
    ? makeDb(pool)
    : makeSqliteDb(sqlite.db);

export const DB_BACKEND = USE_MYSQL ? 'MySQL/MariaDB' : USE_POSTGRES ? 'PostgreSQL' : 'SQLite';

export async function initDb() {
  if (USE_MYSQL) return initMysqlDb();
  if (!USE_POSTGRES) return sqlite.initDb();
  await db.exec(`
    CREATE TABLE IF NOT EXISTS areas (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      nombre TEXT NOT NULL UNIQUE,
      responsable TEXT,
      descripcion TEXT,
      color TEXT NOT NULL DEFAULT '#0d5c4a',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS schedules (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      nombre TEXT NOT NULL,
      hora_entrada TEXT NOT NULL,
      hora_salida TEXT NOT NULL,
      tolerancia_min INTEGER NOT NULL DEFAULT 10,
      dias TEXT NOT NULL DEFAULT '1,2,3,4,5',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS education_catalog (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      tipo TEXT NOT NULL CHECK (tipo IN ('universidad', 'instituto', 'carrera')),
      nombre TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      dni TEXT NOT NULL UNIQUE,
      nombres TEXT NOT NULL,
      apellidos TEXT NOT NULL,
      email TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      rol TEXT NOT NULL DEFAULT 'practicante' CHECK (rol IN ('admin', 'supervisor', 'practicante')),
      area_id BIGINT REFERENCES areas(id) ON DELETE SET NULL,
      schedule_id BIGINT REFERENCES schedules(id) ON DELETE SET NULL,
      telefono TEXT,
      universidad TEXT,
      carrera TEXT,
      fecha_inicio TEXT,
      fecha_fin TEXT,
      estado TEXT NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo', 'inactivo')),
      created_at TEXT NOT NULL,
      dias_asistencia TEXT,
      codigo_practicante TEXT
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      fecha TEXT NOT NULL,
      entrada TEXT,
      salida TEXT,
      entrada_ts TEXT,
      salida_ts TEXT,
      estado TEXT NOT NULL DEFAULT 'presente' CHECK (estado IN ('presente', 'tarde', 'falta', 'justificado', 'permiso')),
      notas TEXT,
      lat DOUBLE PRECISION,
      lng DOUBLE PRECISION,
      origen TEXT NOT NULL DEFAULT 'app',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (user_id, fecha)
    );

    CREATE TABLE IF NOT EXISTS justifications (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      fecha TEXT NOT NULL,
      motivo TEXT NOT NULL,
      detalle TEXT,
      estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobado', 'rechazado')),
      respuesta TEXT,
      revisado_por BIGINT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      revisado_at TEXT
    );

    CREATE TABLE IF NOT EXISTS settings (
      clave TEXT PRIMARY KEY,
      valor TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webauthn_credentials (
      id TEXT PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      public_key TEXT NOT NULL,
      counter BIGINT NOT NULL DEFAULT 0,
      transports TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_education_catalog_tipo_nombre ON education_catalog (tipo, lower(nombre));
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_ci ON users (lower(email));
    CREATE INDEX IF NOT EXISTS idx_attendance_user_date ON attendance (user_id, fecha);
    CREATE INDEX IF NOT EXISTS idx_attendance_fecha ON attendance (fecha);
    CREATE INDEX IF NOT EXISTS idx_justifications_estado ON justifications (estado);
    CREATE INDEX IF NOT EXISTS idx_users_area ON users (area_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_codigo_practicante ON users(codigo_practicante) WHERE codigo_practicante IS NOT NULL;

    ALTER TABLE areas ENABLE ROW LEVEL SECURITY;
    ALTER TABLE schedules ENABLE ROW LEVEL SECURITY;
    ALTER TABLE education_catalog ENABLE ROW LEVEL SECURITY;
    ALTER TABLE users ENABLE ROW LEVEL SECURITY;
    ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;
    ALTER TABLE justifications ENABLE ROW LEVEL SECURITY;
    ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
    ALTER TABLE webauthn_credentials ENABLE ROW LEVEL SECURITY;
  `);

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
  const insert = db.prepare('INSERT INTO settings (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO NOTHING');
  for (const [key, value] of Object.entries(defaults)) await insert.run(key, value);
}

export async function closeDb() {
  if (USE_MYSQL) await mysqlPool.end();
  if (USE_POSTGRES) await pool.end();
}
