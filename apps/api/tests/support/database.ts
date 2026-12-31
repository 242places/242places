import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const migrations = ['001_roles_and_schemas.sql', '002_staff_access.sql', '003_staff_actions.sql'];

/** An in-process PostgreSQL with the group roles and the editorial migrations applied, for synthetic data only. */
export async function createEditorialDatabase(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec('CREATE ROLE places_migrator NOLOGIN; CREATE ROLE places_editor NOLOGIN; CREATE ROLE places_reader NOLOGIN;');
  for (const file of migrations) {
    await db.exec(readFileSync(new URL(`../../../../database/migrations/${file}`, import.meta.url), 'utf8'));
  }
  return db;
}

// Locality subset for PGlite, which lacks the spatial POI migrations.
export async function installLocalityWorkflow(db: PGlite) {
  const sql = (name: string) => readFileSync(new URL('../../../../database/migrations/' + name + '.sql', import.meta.url), 'utf8');
  await db.exec('CREATE ROLE places_intake NOLOGIN');
  for (const name of ['006_contributions','007_contribution_review','009_contribution_photos','011_staff_place_drafts','013_staff_proposal_photos'])
    await db.exec(sql(name));
  await db.exec('ALTER FUNCTION editorial.save_staff_proposal(uuid,uuid,text,text,text,jsonb,jsonb) RENAME TO save_locality_proposal');
  await db.exec(sql('018_poi_photos'));
  const review = sql('022_staff_poi_workflow');
  await db.exec(review.slice(review.indexOf('ALTER TABLE editorial.contribution'), review.indexOf('CREATE FUNCTION editorial.retire_poi_links')));
  await db.exec(sql('023_staff_locality_workflow'));
  await db.exec(sql('025_locality_duplicates'));
  await db.exec(sql('005_editorial_places').split('CREATE TABLE editorial.geographic_observation')[0]!);
  await db.exec(sql('016_poi_review').split('CREATE TABLE editorial.poi_revision')[0]!);
  await db.exec(sql('026_catalogue_integrity'));
}

/** Runs one statement as another database role, then restores the administrator. */
export async function asRole<T>(db: PGlite, role: string, work: () => Promise<T>): Promise<T> {
  await db.exec(`SET ROLE ${role}`);
  try { return await work(); } finally { await db.exec('RESET ROLE'); }
}

/** Runs administrator work, such as adding a member or back-dating a session, then returns to the application role. */
export async function asAdministrator<T>(db: PGlite, work: () => Promise<T>): Promise<T> {
  await db.exec('RESET ROLE');
  try { return await work(); } finally { await db.exec('SET ROLE places_editor'); }
}

/** A database where the store runs with the application login's privileges, as it does in production. */
export async function createStoreDatabase(): Promise<PGlite> {
  const db = await createEditorialDatabase();
  await db.exec('SET ROLE places_editor');
  return db;
}
