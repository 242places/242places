\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE places_migrator;
-- Serialize the ledger check and all pending DDL on the same connection.
SELECT pg_advisory_xact_lock(24250, 1);
CREATE SCHEMA IF NOT EXISTS migration;
CREATE TABLE IF NOT EXISTS migration.applied (
    version text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
);


SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '001') AS pending
\gset
\if :pending
    \ir migrations/001_roles_and_schemas.sql
    INSERT INTO migration.applied (version) VALUES ('001');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '002') AS pending
\gset
\if :pending
    \ir migrations/002_staff_access.sql
    INSERT INTO migration.applied (version) VALUES ('002');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '003') AS pending
\gset
\if :pending
    \ir migrations/003_staff_actions.sql
    INSERT INTO migration.applied (version) VALUES ('003');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '004') AS pending
\gset
\if :pending
    \ir migrations/004_editorial_reference.sql
    INSERT INTO migration.applied (version) VALUES ('004');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '005') AS pending
\gset
\if :pending
    \ir migrations/005_editorial_places.sql
    INSERT INTO migration.applied (version) VALUES ('005');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '006') AS pending
\gset
\if :pending
    \ir migrations/006_contributions.sql
    INSERT INTO migration.applied (version) VALUES ('006');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '007') AS pending
\gset
\if :pending
    \ir migrations/007_contribution_review.sql
    INSERT INTO migration.applied (version) VALUES ('007');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '008') AS pending
\gset
\if :pending
    \ir migrations/008_published_editions.sql
    INSERT INTO migration.applied (version) VALUES ('008');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '009') AS pending
\gset
\if :pending
    \ir migrations/009_contribution_photos.sql
    INSERT INTO migration.applied (version) VALUES ('009');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '010') AS pending
\gset
\if :pending
    \ir migrations/010_staff_access_management.sql
    INSERT INTO migration.applied (version) VALUES ('010');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '011') AS pending
\gset
\if :pending
    \ir migrations/011_staff_place_drafts.sql
    INSERT INTO migration.applied (version) VALUES ('011');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '012') AS pending
\gset
\if :pending
    \ir migrations/012_catalogue_archiving.sql
    INSERT INTO migration.applied (version) VALUES ('012');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '013') AS pending
\gset
\if :pending
    \ir migrations/013_staff_proposal_photos.sql
    INSERT INTO migration.applied (version) VALUES ('013');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '014') AS pending
\gset
\if :pending
    \ir migrations/014_contribution_photo_uploads.sql
    INSERT INTO migration.applied (version) VALUES ('014');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '015') AS pending
\gset
\if :pending
    \ir migrations/015_poi_evidence.sql
    INSERT INTO migration.applied (version) VALUES ('015');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '016') AS pending
\gset
\if :pending
    \ir migrations/016_poi_review.sql
    INSERT INTO migration.applied (version) VALUES ('016');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '017') AS pending
\gset
\if :pending
    \ir migrations/017_poi_categories.sql
    INSERT INTO migration.applied (version) VALUES ('017');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '018') AS pending
\gset
\if :pending
    \ir migrations/018_poi_photos.sql
    INSERT INTO migration.applied (version) VALUES ('018');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '019') AS pending
\gset
\if :pending
    \ir migrations/019_photo_transfers.sql
    INSERT INTO migration.applied (version) VALUES ('019');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '020') AS pending
\gset
\if :pending
    \ir migrations/020_poi_details.sql
    INSERT INTO migration.applied (version) VALUES ('020');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '021') AS pending
\gset
\if :pending
    \ir migrations/021_category_management.sql
    INSERT INTO migration.applied (version) VALUES ('021');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '022') AS pending
\gset
\if :pending
    \ir migrations/022_staff_poi_workflow.sql
    INSERT INTO migration.applied (version) VALUES ('022');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '023') AS pending
\gset
\if :pending
    \ir migrations/023_staff_locality_workflow.sql
    INSERT INTO migration.applied (version) VALUES ('023');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '024') AS pending
\gset
\if :pending
    \ir migrations/024_transfer_failures.sql
    INSERT INTO migration.applied (version) VALUES ('024');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '025') AS pending
\gset
\if :pending
    \ir migrations/025_locality_duplicates.sql
    INSERT INTO migration.applied (version) VALUES ('025');
\endif

SELECT NOT EXISTS (SELECT FROM migration.applied WHERE version = '026') AS pending
\gset
\if :pending
    \ir migrations/026_catalogue_integrity.sql
    INSERT INTO migration.applied (version) VALUES ('026');
\endif

COMMIT;
