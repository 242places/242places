import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const migrations = ['001_roles_and_schemas.sql', '002_staff_access.sql'];

/** An in-process PostgreSQL with the group roles and the editorial migrations applied, for synthetic data only. */
export async function createEditorialDatabase(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec('CREATE ROLE places_migrator NOLOGIN; CREATE ROLE places_editor NOLOGIN; CREATE ROLE places_reader NOLOGIN;');
  for (const file of migrations) {
    await db.exec(readFileSync(new URL(`../../../../database/migrations/${file}`, import.meta.url), 'utf8'));
  }
  return db;
}

/** Runs one statement as another database role, then restores the administrator. */
export async function asRole<T>(db: PGlite, role: string, work: () => Promise<T>): Promise<T> {
  await db.exec(`SET ROLE ${role}`);
  try { return await work(); } finally { await db.exec('RESET ROLE'); }
}
