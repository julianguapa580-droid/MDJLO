import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { db, initDb, closeDb } from '../lib/db.js';

/*
 * Copia los datos de la base local SQLite a la base MySQL/MariaDB configurada
 * con DATABASE_URL (mysql://... o mariadb://...) o MYSQL_URL.
 *
 * Uso:
 *   $env:DATABASE_URL="mysql://usuario:clave@127.0.0.1:3306/asistemuni"
 *   node tools/migrate-sqlite-to-mysql.js
 *
 * Conserva IDs y relaciones. Se detiene si las tablas de destino ya tienen
 * datos, salvo que se defina MIGRATE_FORCE=1 (en ese caso omite duplicados).
 */

const sourcePath = resolve(process.env.DB_PATH || 'data/asiste.db');
const source = new DatabaseSync(sourcePath, { readOnly: true });
const tables = [
  'areas',
  'schedules',
  'education_catalog',
  'users',
  'attendance',
  'justifications',
  'settings',
  'webauthn_credentials',
];

const configured = process.env.MYSQL_URL
  || (/^(mysql|mariadb):\/\//i.test(process.env.DATABASE_URL || '') ? process.env.DATABASE_URL : '');

try {
  if (!configured && process.env.DB_CLIENT !== 'mysql') {
    throw new Error(
      'Configura DATABASE_URL con una cadena mysql:// o mariadb:// (o MYSQL_URL / DB_CLIENT=mysql).',
    );
  }

  await initDb();

  if (process.env.MIGRATE_FORCE !== '1') {
    for (const table of tables.filter((name) => name !== 'settings')) {
      const existing = Number((await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).n);
      if (existing > 0) {
        throw new Error(
          `La tabla ${table} de MySQL ya contiene datos; la migración se detuvo para evitar mezclarlos. `
          + 'Usa MIGRATE_FORCE=1 para insertar solo los registros que falten.',
        );
      }
    }
  }

  await db.transaction(async (tx) => {
    for (const table of tables) {
      const rows = source.prepare(`SELECT * FROM ${table}`).all();
      if (!rows.length) continue;
      const columns = Object.keys(rows[0]);
      const placeholders = columns.map(() => '?').join(', ');
      const sql = table === 'settings'
        ? `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})
           ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor`
        : `INSERT OR IGNORE INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`;
      const statement = tx.prepare(sql);
      for (const row of rows) {
        await statement.run(...columns.map((column) => row[column] ?? null));
      }
    }
  });

  console.log(
    `Migración completada desde ${sourcePath}. Los datos quedaron almacenados en MySQL/MariaDB; `
    + 'no se imprimieron valores de filas.',
  );
} finally {
  source.close();
  await closeDb();
}
