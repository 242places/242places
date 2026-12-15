CREATE TABLE editorial.place_identity (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
);

CREATE TABLE editorial.identity_alias (
    namespace text NOT NULL CHECK (namespace IN ('canonical', 'cascade-row', 'cascade-code')),
    alias text NOT NULL CHECK (btrim(alias) <> ''),
    id uuid NOT NULL REFERENCES editorial.place_identity (id),
    PRIMARY KEY (namespace, alias, id)
);

CREATE UNIQUE INDEX identity_alias_single_value
    ON editorial.identity_alias (namespace, alias)
    WHERE namespace <> 'cascade-code';

CREATE TABLE editorial.administrative_unit (
    id uuid PRIMARY KEY REFERENCES editorial.place_identity (id),
    kind text NOT NULL,
    name text NOT NULL CHECK (btrim(name) <> ''),
    parent_id uuid,
    parent_kind text,
    attributes jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(attributes) = 'object'),
    issues jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(issues) = 'array'),
    UNIQUE (id, kind),
    CONSTRAINT administrative_unit_parent_kind CHECK (
        CASE kind
            WHEN 'country' THEN parent_id IS NULL AND parent_kind IS NULL
            WHEN 'department' THEN parent_kind = 'country'
            WHEN 'commune' THEN parent_kind = 'department'
            WHEN 'district' THEN parent_kind = 'department'
            WHEN 'arrondissement' THEN parent_kind = 'commune'
            WHEN 'urban-community' THEN parent_kind = 'district'
            WHEN 'rural-community' THEN parent_kind = 'district'
            WHEN 'neighborhood' THEN parent_kind IN ('commune', 'arrondissement', 'urban-community', 'rural-community')
            WHEN 'village' THEN parent_kind IN ('district', 'urban-community', 'rural-community')
            ELSE false
        END IS TRUE
    ),
    CONSTRAINT administrative_unit_parent FOREIGN KEY (parent_id, parent_kind)
        REFERENCES editorial.administrative_unit (id, kind) MATCH FULL DEFERRABLE INITIALLY DEFERRED
);

CREATE UNIQUE INDEX administrative_unit_single_country
    ON editorial.administrative_unit (kind) WHERE kind = 'country';
CREATE INDEX administrative_unit_parent_id ON editorial.administrative_unit (parent_id);

CREATE TABLE editorial.reference_import (
    dataset_version text PRIMARY KEY CHECK (btrim(dataset_version) <> ''),
    fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
    coverage jsonb NOT NULL CHECK (jsonb_typeof(coverage) = 'object'),
    imported_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE editorial.reference_source (
    dataset_version text NOT NULL REFERENCES editorial.reference_import (dataset_version),
    id text NOT NULL CHECK (btrim(id) <> ''),
    detail jsonb NOT NULL CHECK (jsonb_typeof(detail) = 'object'),
    PRIMARY KEY (dataset_version, id)
);

CREATE TABLE editorial.administrative_evidence (
    dataset_version text NOT NULL,
    unit_id uuid NOT NULL REFERENCES editorial.administrative_unit (id),
    ordinal int NOT NULL CHECK (ordinal > 0),
    source_id text NOT NULL,
    detail jsonb NOT NULL CHECK (jsonb_typeof(detail) = 'object'),
    PRIMARY KEY (dataset_version, unit_id, ordinal),
    FOREIGN KEY (dataset_version, source_id) REFERENCES editorial.reference_source (dataset_version, id)
);

CREATE INDEX administrative_evidence_unit ON editorial.administrative_evidence (unit_id);

REVOKE UPDATE, DELETE ON editorial.place_identity FROM places_editor;
REVOKE INSERT, UPDATE, DELETE ON editorial.identity_alias, editorial.reference_import,
    editorial.reference_source, editorial.administrative_evidence FROM places_editor;
