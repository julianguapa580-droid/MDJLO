import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { db, initDb, closeDb } from '../lib/db.js';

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
const identityTables = ['areas', 'schedules', 'education_catalog', 'users', 'attendance', 'justifications'];

try {
  if (!process.env.DATABASE_URL) {
    throw new Error('Configura DATABASE_URL con la cadena de conexión de Supabase.');
  }

  await initDb();

  for (const table of tables.filter((name) => name !== 'settings')) {
    const existing = Number((await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).n);
    if (existing > 0) {
      throw new Error(`La tabla ${table} de Supabase ya contiene datos; la migración se detuvo para evitar mezclarlos.`);
    }
  }

  await db.transaction(async (tx) => {
    for (const table of tables) {
      const rows = source.prepare(`SELECT * FROM ${table}`).all();
      if (!rows.length) continue;
      const columns = Object.keys(rows[0]);
      const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
      const conflictKey = table === 'settings' ? 'clave' : 'id';
      const conflictAction = table === 'settings'
        ? 'DO UPDATE SET valor = EXCLUDED.valor'
        : 'DO NOTHING';
      const sql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders}) ON CONFLICT (${conflictKey}) ${conflictAction}`;
      const statement = tx.prepare(sql);
      for (const row of rows) {
        await statement.run(...columns.map((column) => row[column]));
      }
    }

    for (const table of identityTables) {
      await tx.exec(
        `SELECT setval(pg_get_serial_sequence('${table}', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM ${table}`,
      );
    }
  });

  console.log(`Migración completada desde ${sourcePath}. Se transfirieron datos a Supabase; no se imprimieron valores de filas.`);
} finally {
  source.close();
  await closeDb();
}
