# Local PostgreSQL and PostGIS

[Français](local-database.fr.md)

From the repository root, set `POSTGRES_PASSWORD` to a local-only value in your shell (PowerShell: `$env:POSTGRES_PASSWORD = '<local-password>'`, Bash: `export POSTGRES_PASSWORD='<local-password>'`). The Docker Compose service uses the same digest-pinned PostgreSQL 18 / PostGIS 3.6 Linux image as CI. The database listens on loopback port 55432. Override `POSTGRES_PORT` if needed. Docker retains the database in its project volume between restarts.

```sh
docker compose up -d --wait db
docker compose exec -T db psql -X -U georeference_test -d places_dev -f /workspace/database/bootstrap.sql
docker compose exec -T db psql -X -U georeference_test -d places_dev -f /workspace/database/migrate.sql
docker compose exec -T db bash /workspace/database/test.sh
docker compose stop db
```

Bootstrap is an administrator operation on a dedicated development cluster. It enables PostGIS and creates the application group roles without passwords. The local container account is the development administrator. Give any future application login only its required group membership. The migration script switches to `places_migrator`, which owns the application schemas and creates tables. New editorial tables allow `places_editor` to read and write. New published tables allow `places_reader` to read. The reader has no access to the editorial schema. Run future schema changes as the migrator so these default privileges apply. The staff access tables of migration 002 are the exception: `places_editor` can record sessions and sign-in attempts and pin a provider subject, but cannot add, change or delete a staff member.

Add each numbered SQL migration to the ordered dispatch in `database/migrate.sql`. Keep applied versions immutable. An advisory transaction lock serializes runners on one database. Schema changes and ledger entries commit together. After an error, correct the pending migration and rerun the same command.

The integration test creates disposable databases, migrates concurrently, exercises privileges, dumps synthetic records with `pg_dump -Fc`, and restores with `pg_restore --exit-on-error` into a new database from `template0`. It checks both data and permissions before cleaning up. For a restore to a fresh cluster, create the group roles first and use a server with the matching PostGIS extension available. After restoring into a named database, rerun bootstrap to grant database-level privileges on that target, then rerun migrations. Keep dumps and real credentials outside Git.

The hosted target is Render Managed PostgreSQL. When provisioning is approved, verify the available extension version on the selected PostgreSQL major and run the administrator bootstrap with the provider's supported privileges. The current API still reads its bundled dataset. [Supported Render extensions](https://render.com/docs/postgresql-extensions)

## Seed the editorial reference

After bootstrap and migrations, set `EDITORIAL_MIGRATION_DATABASE_URL` in the shell or secret store to a connection for a login granted `places_migrator`. From the repository root, run `node database/seed-reference.mjs`. The importer switches to that role and uses the checked-in Congo reference and identity registry. It writes the administrative hierarchy, sources, evidence, unresolved coverage and reserved identities to the `editorial` schema in one transaction. This operation does not populate the `published` schema or change what the public API reads.

Run the same command again to verify the edition. It reports `unchanged` and leaves later editorial corrections intact. Modified contents for an already imported edition are rejected. Public UUIDs are shareable references. Private operations require server-side authorization, and private contribution tracking uses a separate credential.

Changes limited to sources or evidence need a new `datasetVersion`. Importing that version records its evidence alongside the previous version without rewriting existing units. A revision that renames, moves or removes existing units needs a separate reconciliation step before publication.

Run `node --test database/reference.test.mjs` for the embedded PostgreSQL check. CI also runs it with `DATABASE_URL` and a disposable database on the Compose server.

## Draft places and geographic observations

Migration 015 adds `hospital` and `post-office` alongside `market`, `clinic` and `restaurant`. Record each supporting source in `editorial.poi_evidence` by POI, revision and fact. Reuse defaults to `withheld`. An `approved` decision requires a public credit. Keep private notes separate and append a new revision when a decision changes. Private evidence stays in the editorial database.

Allocate a UUID in `editorial.place_identity` before creating a point of interest. A POI needs an administrative anchor and may omit its address and location. Approved POIs require one primary category and may have additional categories. Set secondary categories using the current `primary_category_key` from the POI row. PostgreSQL carries later primary category changes to those rows and rejects a duplicate primary and secondary category.

Store location and boundary evidence in `editorial.geographic_observation`. Each observation targets one administrative unit or one POI. Point and polygon geometries use SRID 4326. Replace an approved observation by marking it historical and inserting a new current revision in the same transaction. The database integration test exercises the constraints, historical retention and the current-point spatial index.

The public submission process uses a dedicated PostgreSQL login with membership in `places_intake` only. Configure its URL with `CONTRIBUTIONS_DATABASE_URL` and set `CONTRIBUTIONS_RECEIPT_SECRET` to 32 random bytes encoded as 64 hexadecimal characters. Keep both values in the environment. The feature stays disabled unless both are set. Contributor evidence stays in the editorial schema, and receipts expire after 90 days.

## Verify a POI pilot

After bootstrap on the isolated development cluster, set `POI_PILOT_TEST_URL` to the local administrator connection URL on 127.0.0.1. Run `node --test database/poi-pilot.test.mjs`. The test creates and drops a separate database. It imports the administrative baseline, reviews a synthetic market, verifies withheld and cleared locations, corrects the name and restores the earlier edition. A skipped test means the URL was absent.

Migration 020 stores optional POI addresses, additional categories and WGS84 positions on approval. Run it before accepting these fields. Use **Points of interest** to submit a complete correction to an approved record. A new revision supersedes the prior current point and needs fresh evidence. Verify address reuse separately from the name, category set and parent. Approving an edit does not clear the address or position for public use.

The location form accepts decimal degrees or a draggable marker. Opening the map loads tiles from [OpenStreetMap](https://www.openstreetmap.org/copyright) and shares the viewed area with the tile provider. The initial Brazzaville viewport does not select coordinates. You can enter coordinates without opening the map. The form accepts up to ten distinct secondary categories.

Migration 017 imports the 478 [Google Places Table A type identifiers](https://developers.google.com/maps/documentation/places/web-service/place-types) with local English and French labels. Existing codes such as `clinic` and `post-office` stay stable. Publishers can add bilingual categories in **Place categories**. Staff can use them immediately. Publish a new edition to make them available for public submissions.

Migration 023 applies publisher locality forms directly to the editorial catalogue. A reviewer needs another staff member to approve their proposal. Rejection requires a reason. Only publishers may replace pending staff corrections after confirming their exact revisions. Public reports remain separate. The public edition stays unchanged. Until the approved reference includes the supporting evidence, publication skips staff-created localities and their places and retains the reference names of renamed localities. Other changes to the baseline still block publication.

Migration 026 prevents archiving a locality with active places. An archived locality frees its name for another locality of the same kind under the same parent. Restore it only after resolving any name conflict. Concurrent place replacements and approvals now lock the place before the proposal.

Migration 016 applies an approved `new-poi` submission once. A staff draft can use `edit-poi` or `withdraw-poi` with the current `poiId` and `baseRevision`. Check the source and public attribution for the name, parent and category separately. The publication command includes only approved facts matching the current review. Keep unresolved sources withheld. For a verified position, the approved evidence must reference the exact current observation UUID in `source_ref` for that POI revision. A verified entrance takes precedence over a centre. The next revision requires renewed clearance.

Use `poiGeoJson(edition)` from the built SDK on a downloaded public edition to create an offline GeoJSON FeatureCollection. Only confirmed points appear. Each feature retains the edition ID, parent UUID, category, role and credits. Coordinates use longitude then latitude. Inspect the full edition for unlocated records.

## Publish and roll back an edition

Run `database/migrate.sql` before the first publication. From a migration session, specify the expected active edition explicitly.

```sh
node database/publish-edition.mjs publish EDITION EXPECTED_ACTIVE_ID
node database/publish-edition.mjs rollback PREVIOUS_EDITION EXPECTED_ACTIVE_ID
```

Use `none` as the expected value for the first publication. The release command verifies the reviewed administrative baseline and its source fingerprint, checks a closed public subset, stores an immutable JSON artifact and atomically changes the pointer. It rejects changed editorial rows until there is a separately approved revision. It excludes records with no approved source and descendants of withheld parents. Unresolved evidence and third-party geometries remain private. Rolling back selects a stored checksum-verified edition.

Set `PUBLISHED_DATABASE_URL` in the combined site service to a PostgreSQL login granted only `places_reader`. The service reads the active pointer for each public read and returns 503 if the configured edition is unavailable. Without that variable the existing bundled-catalog mode remains available. The web server uses the combined service's internal API. It does not require database credentials.

The combined service generates a private token for edition reads. For separate deployments, set `PUBLISHED_EDITION_READS=1` on the web service, point `API_INTERNAL_ORIGIN` at the edition-enabled API over a private network or HTTPS, and set the same random 32-byte hexadecimal token as `PUBLISHED_EDITION_INTERNAL_TOKEN` on both services. Web renders revalidate their verified copy with an ETag against the authenticated `/internal/edition` endpoint. The public gateway does not forward this route. Public reads of `/v1/edition` use the normal per-IP quota.

Check `/v1/dataset` and the `data-dataset-edition` attribute on a public page. The `X-242Places-Edition` header identifies a public API response. `/v1/editions/EDITION` serves the immutable JSON file and its `X-Content-SHA256` header. Back up and restore the published schema alongside the editorial schema and migration ledger.
