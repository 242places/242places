import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { validateCongoReference } from '../src/congo.ts';
import { canonicalJson } from '../src/validation.ts';

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function identityAliases(registry, entities) {
  if (registry?.version !== 1 || !registry.ids || typeof registry.ids !== 'object' || Array.isArray(registry.ids)) {
    throw new Error('Invalid editorial identity registry');
  }
  const ids = Object.values(registry.ids);
  const registered = new Set(ids);
  if (registered.size !== ids.length || entities.some(({ id }) => !registered.has(id))) {
    throw new Error('Reference UUIDs must match the persistent identity registry');
  }

  const groups = [
    ['canonical', registry.ids],
    ['cascade-row', registry.cascadeRecords ?? {}],
    ['cascade-code', registry.cascadeCodes ?? {}],
  ];
  return groups.flatMap(([namespace, entries]) => Object.entries(entries).flatMap(([alias, value]) => {
    const values = namespace === 'cascade-code' && Array.isArray(value) ? value : [value];
    if (!alias.trim() || !values.length || values.some((id) => typeof id !== 'string' || !uuidV4.test(id))) {
      throw new Error(`Invalid UUID alias in ${namespace}`);
    }
    return values.map((id) => ({ namespace, alias, id }));
  }));
}

function referenceRows(reference) {
  const kinds = new Map(reference.entities.map(({ id, kind }) => [id, kind]));
  return reference.entities.map(({ id, kind, name, parentId, ...attributes }) => ({
    id,
    kind,
    name,
    parent_id: parentId,
    parent_kind: parentId ? kinds.get(parentId) : null,
    attributes,
    issues: reference.issues[id],
  }));
}

async function insertIdentities(client, aliases) {
  const identities = [...new Set(aliases.map(({ id }) => id))];
  await client.query(`
    INSERT INTO editorial.place_identity (id)
    SELECT id FROM unnest($1::uuid[]) AS ids(id)
    ON CONFLICT (id) DO NOTHING`, [identities]);

  await client.query(`
    INSERT INTO editorial.identity_alias (namespace, alias, id)
    SELECT namespace, alias, id
    FROM jsonb_to_recordset($1::jsonb) AS alias(namespace text, alias text, id uuid)
    ON CONFLICT (namespace, alias, id) DO NOTHING`, [JSON.stringify(aliases)]);
}

async function insertCatalog(client, version, reference) {
  await client.query(`
    INSERT INTO editorial.administrative_unit (id, kind, name, parent_id, parent_kind, attributes, issues)
    SELECT id, kind, name, parent_id, parent_kind, attributes, issues
    FROM jsonb_to_recordset($1::jsonb) AS unit(
      id uuid, kind text, name text, parent_id uuid, parent_kind text, attributes jsonb, issues jsonb
    )
    ON CONFLICT (id) DO NOTHING`, [JSON.stringify(referenceRows(reference))]);

  await client.query(`
    INSERT INTO editorial.reference_source (dataset_version, id, detail)
    SELECT $1, source->>'id', source FROM jsonb_array_elements($2::jsonb) AS source`,
  [version, JSON.stringify(reference.metadata.sources)]);

  await client.query(`
    INSERT INTO editorial.administrative_evidence (dataset_version, unit_id, ordinal, source_id, detail)
    SELECT $1, unit.id::uuid, source.ordinal, source.detail->>'sourceId', source.detail
    FROM jsonb_each($2::jsonb) AS unit(id, evidence)
    CROSS JOIN LATERAL jsonb_array_elements(unit.evidence) WITH ORDINALITY AS source(detail, ordinal)`,
  [version, JSON.stringify(reference.provenance)]);
}

/** Import one validated edition without overwriting existing editorial changes. */
export async function importEditorialReference(client, catalog, registry) {
  const reference = validateCongoReference(catalog);
  const aliases = identityAliases(registry, reference.entities);
  const version = reference.metadata.datasetVersion;
  const fingerprint = createHash('sha256').update(canonicalJson({ catalog, registry })).digest('hex');

  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock(24250, 1)');
    const { rows: [previous] } = await client.query(
      'SELECT fingerprint FROM editorial.reference_import WHERE dataset_version = $1', [version],
    );
    if (previous) {
      if (previous.fingerprint !== fingerprint) throw new Error(`Reference edition ${version} already has a different fingerprint`);
      await client.query('COMMIT');
      return 'unchanged';
    }

    await client.query('INSERT INTO editorial.reference_import (dataset_version, fingerprint, coverage) VALUES ($1, $2, $3)',
      [version, fingerprint, JSON.stringify(reference.coverage)]);
    await insertIdentities(client, aliases);
    await insertCatalog(client, version, reference);
    await client.query('COMMIT');
    return 'imported';
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function main() {
  if (!process.env.EDITORIAL_MIGRATION_DATABASE_URL) {
    throw new Error('Set EDITORIAL_MIGRATION_DATABASE_URL to the intended migrated database using a migrator login');
  }
  const read = async (name) => JSON.parse(await readFile(new URL(`../reference/${name}`, import.meta.url), 'utf8'));
  const [catalog, registry] = await Promise.all([read('congo.json'), read('identities.json')]);
  const client = new pg.Client({
    connectionString: process.env.EDITORIAL_MIGRATION_DATABASE_URL,
    connectionTimeoutMillis: 10_000,
    application_name: '242places-editorial-import',
  });
  try {
    await client.connect();
    await client.query('SET ROLE places_migrator');
    const result = await importEditorialReference(client, catalog, registry);
    console.log(`${catalog.datasetVersion}: ${result} (${catalog.entries.length} records)`);
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`Editorial reference import failed: ${error.message}`);
    process.exitCode = 1;
  });
}
