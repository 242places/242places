#!/usr/bin/env bash
# Integration checks inside the disposable Compose development or CI cluster.
set -euo pipefail
cd /workspace/database
export PGUSER="$POSTGRES_USER"
scratch=$(mktemp -d)
export PGDATABASE="places_test_${scratch##*.}"
restored="${PGDATABASE}_restore"
reader="${PGDATABASE}_reader"
archive="$scratch/test.dump"
cleanup() {
  if [[ -e "$scratch/restore-created" ]]; then dropdb "$restored"; fi
  if [[ -e "$scratch/db-created" ]]; then dropdb "$PGDATABASE"; fi
  if [[ -e "$scratch/role-created" ]]; then dropuser "$reader"; fi
  rm -f "$archive" "$scratch/restore-created" "$scratch/db-created" "$scratch/role-created"
  rmdir "$scratch"
}
trap cleanup EXIT
createdb --template=template0 "$PGDATABASE"
touch "$scratch/db-created"
sql() { psql -X -v ON_ERROR_STOP=1 "$@"; }
value() { sql -Atqc "$1"; }
# The bootstrap runs separately from the transactional migration runner.
sql -f bootstrap.sql
[[ "$(value "SELECT EXISTS (SELECT FROM pg_extension WHERE extname='postgis')")" == t ]] || {
  echo "Expected PostGIS in the empty application database" >&2; exit 1;
}
# Force a collision late in migration 001 and verify transactional rollback.
sql -c 'CREATE SCHEMA published AUTHORIZATION places_migrator'
if sql -f migrate.sql; then echo 'Expected migration failure' >&2; exit 1; fi
[[ "$(value "SELECT to_regnamespace('editorial') IS NULL")" == t ]]
sql -c 'DROP SCHEMA published'
sql -f migrate.sql & first=$!
sql -f migrate.sql & second=$!
wait "$first"
wait "$second"
sql -f migrate.sql
[[ "$(value "SELECT count(*) FROM migration.applied WHERE version='001'")" == 1 ]]
sql -f poi-test.sql
sql -f poi-review-test.sql
sql <<'SQL'
SET ROLE places_migrator;
CREATE TABLE editorial.probe (id integer PRIMARY KEY);
CREATE TABLE published.probe (position geometry(Point,4326));
INSERT INTO published.probe VALUES (ST_SetSRID(ST_Point(15,-4),4326));
SET ROLE places_editor;
INSERT INTO editorial.probe VALUES (1);
SQL
createuser --login --no-superuser --no-createrole --no-createdb --member-of=places_reader "$reader"
touch "$scratch/role-created"
[[ "$(PGUSER="$reader" value 'SELECT ST_X(position) FROM published.probe')" == 15 ]]
for query in 'SELECT * FROM editorial.probe' 'INSERT INTO published.probe VALUES (NULL)' 'INSERT INTO editorial.probe VALUES (2)'; do
  if PGUSER="$reader" sql -c "$query"; then echo "Unexpected reader privilege" >&2; exit 1; fi
done
# Staff access (migration 002): the ledger entry, constraints, least privilege and no public reader access.
[[ "$(value "SELECT count(*) FROM migration.applied WHERE version='002'")" == 1 ]]
sql <<'SQL'
INSERT INTO editorial.staff_member (email, roles) VALUES ('reviewer@example.test', ARRAY['reviewer']);
SET ROLE places_editor;
UPDATE editorial.staff_member SET oidc_subject = 'synthetic-subject' WHERE email = 'reviewer@example.test';
INSERT INTO editorial.staff_session (token_hash, staff_member_id, expires_at)
    SELECT decode(repeat('ab', 32), 'hex'), id, now() + interval '1 hour' FROM editorial.staff_member;
UPDATE editorial.staff_session SET revoked_at = now();
INSERT INTO editorial.staff_login_attempt (state_hash, binding_hash, nonce, code_verifier, expires_at)
    VALUES (decode(repeat('01', 32), 'hex'), decode(repeat('02', 32), 'hex'), 'synthetic-nonce', repeat('v', 43), now() + interval '10 minutes');
DELETE FROM editorial.staff_login_attempt WHERE nonce = 'synthetic-nonce';
SQL
for statement in \
    "INSERT INTO editorial.staff_member (email, roles) VALUES ('intruder@example.test', ARRAY['publisher'])" \
    "UPDATE editorial.staff_member SET roles = ARRAY['publisher']" \
    "UPDATE editorial.staff_member SET revoked_at = NULL" \
    "DELETE FROM editorial.staff_member" \
    "UPDATE editorial.staff_session SET expires_at = now() + interval '1 year'" \
    "DELETE FROM editorial.staff_session" \
    "UPDATE editorial.staff_login_attempt SET nonce = 'other'"; do
  if sql -c "SET ROLE places_editor; $statement"; then echo "Unexpected editor privilege: $statement" >&2; exit 1; fi
done
for statement in \
    "INSERT INTO editorial.staff_member (email, roles) VALUES ('Mixed@Example.test', ARRAY['reviewer'])" \
    "INSERT INTO editorial.staff_member (email, roles) VALUES ('other@example.test', ARRAY['administrator'])" \
    "INSERT INTO editorial.staff_member (email, roles) VALUES ('reviewer@example.test', ARRAY['publisher'])"; do
  if sql -c "$statement"; then echo "Unexpected staff constraint violation accepted: $statement" >&2; exit 1; fi
done
for table in staff_member staff_session staff_login_attempt staff_action; do
  if PGUSER="$reader" sql -c "SELECT count(*) FROM editorial.$table"; then echo "Unexpected reader access to $table" >&2; exit 1; fi
done
# Staff actions (migration 003): the application appends and reads, but never rewrites the audit trail.
[[ "$(value "SELECT count(*) FROM migration.applied WHERE version='003'")" == 1 ]]
sql <<'SQL'
SET ROLE places_editor;
INSERT INTO editorial.staff_action (staff_member_id, action, resource, target_id)
    SELECT id, 'review', 'communes', '00000000-0000-4000-8000-000000000001'::uuid
    FROM editorial.staff_member LIMIT 1;
SQL
for statement in "UPDATE editorial.staff_action SET action = 'publish'" "DELETE FROM editorial.staff_action"; do
  if sql -c "SET ROLE places_editor; $statement"; then echo "Unexpected editor privilege: $statement" >&2; exit 1; fi
done
for statement in \
    "INSERT INTO editorial.staff_action (staff_member_id, action, resource, target_id) SELECT id, 'administrator', 'communes', gen_random_uuid() FROM editorial.staff_member LIMIT 1" \
    "INSERT INTO editorial.staff_action (staff_member_id, action, resource, target_id) SELECT id, 'review', 'unknown', gen_random_uuid() FROM editorial.staff_member LIMIT 1"; do
  if sql -c "$statement"; then echo "Unexpected staff action constraint violation accepted: $statement" >&2; exit 1; fi
done
# The definer retention function is executable by the application login, never by the public reader.
sql -c "SET ROLE places_editor; SELECT editorial.purge_staff_sessions();" >/dev/null
if PGUSER="$reader" sql -c "SELECT editorial.purge_staff_sessions()"; then echo "Unexpected reader purge access" >&2; exit 1; fi
pg_dump -Fc -f "$archive" "$PGDATABASE"
createdb --template=template0 "$restored"
touch "$scratch/restore-created"
pg_restore --exit-on-error -d "$restored" "$archive"
PGDATABASE="$restored" sql -f bootstrap.sql
PGDATABASE="$restored" sql -f migrate.sql
[[ "$(PGDATABASE="$restored" value 'SET ROLE places_editor; SELECT id FROM editorial.probe')" == 1 ]]
[[ "$(PGDATABASE="$restored" value 'SET ROLE places_reader; SELECT ST_Y(position) FROM published.probe')" == -4 ]]
echo "Migration, privileges and restore checks passed"
