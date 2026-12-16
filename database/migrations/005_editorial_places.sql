CREATE TABLE editorial.poi_category (
    code text PRIMARY KEY CHECK (code ~ '^[a-z]+(-[a-z]+)*$'),
    label_en text NOT NULL CHECK (btrim(label_en) <> ''),
    label_fr text NOT NULL CHECK (btrim(label_fr) <> '')
);

INSERT INTO editorial.poi_category (code, label_en, label_fr) VALUES
    ('market', 'Market', 'Marché'),
    ('clinic', 'Clinic', 'Clinique'),
    ('restaurant', 'Restaurant', 'Restaurant');

CREATE TABLE editorial.point_of_interest (
    id uuid PRIMARY KEY REFERENCES editorial.place_identity (id),
    name text NOT NULL CHECK (btrim(name) <> ''),
    administrative_id uuid NOT NULL REFERENCES editorial.administrative_unit (id),
    address text CHECK (btrim(address) <> ''),
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved')),
    primary_category_code text REFERENCES editorial.poi_category (code),
    primary_category_key text GENERATED ALWAYS AS (COALESCE(primary_category_code, '')) STORED,
    CHECK (status <> 'approved' OR primary_category_code IS NOT NULL),
    UNIQUE (id, primary_category_key)
);
CREATE INDEX point_of_interest_administrative_id ON editorial.point_of_interest (administrative_id);

-- The cascading composite foreign key also checks changes to the primary category.
CREATE TABLE editorial.poi_secondary_category (
    poi_id uuid NOT NULL,
    category_code text NOT NULL REFERENCES editorial.poi_category (code),
    primary_category_key text NOT NULL,
    PRIMARY KEY (poi_id, category_code),
    CHECK (category_code <> primary_category_key),
    FOREIGN KEY (poi_id, primary_category_key)
        REFERENCES editorial.point_of_interest (id, primary_category_key) ON UPDATE CASCADE ON DELETE CASCADE
);

CREATE TABLE editorial.geographic_observation (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    administrative_id uuid REFERENCES editorial.administrative_unit (id),
    poi_id uuid REFERENCES editorial.point_of_interest (id),
    role text NOT NULL CHECK (role IN ('centre', 'entrance', 'boundary')),
    revision integer NOT NULL CHECK (revision > 0),
    source_key text NOT NULL CHECK (btrim(source_key) <> ''),
    provenance jsonb NOT NULL CHECK (jsonb_typeof(provenance) = 'object' AND provenance <> '{}'::jsonb),
    point geometry(Point, 4326),
    boundary geometry(Geometry, 4326),
    is_current boolean NOT NULL DEFAULT false,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    CHECK (num_nonnulls(administrative_id, poi_id) = 1),
    CHECK ((role = 'boundary' AND point IS NULL) OR (role <> 'boundary' AND boundary IS NULL)),
    CHECK (point IS NULL OR (NOT ST_IsEmpty(point) AND ST_X(point) BETWEEN -180 AND 180 AND ST_Y(point) BETWEEN -90 AND 90)),
    CHECK (boundary IS NULL OR (
        GeometryType(boundary) IN ('POLYGON', 'MULTIPOLYGON') AND NOT ST_IsEmpty(boundary)
        AND ST_IsValid(boundary) AND ST_CoveredBy(boundary, ST_MakeEnvelope(-180, -90, 180, 90, 4326))
    )),
    UNIQUE (administrative_id, role, revision),
    UNIQUE (poi_id, role, revision)
);

CREATE UNIQUE INDEX geographic_observation_current_administration
    ON editorial.geographic_observation (administrative_id, role) WHERE is_current AND administrative_id IS NOT NULL;
CREATE UNIQUE INDEX geographic_observation_current_poi
    ON editorial.geographic_observation (poi_id, role) WHERE is_current AND poi_id IS NOT NULL;
CREATE INDEX geographic_observation_current_point
    ON editorial.geographic_observation USING gist (point) WHERE is_current;
CREATE INDEX geographic_observation_current_boundary
    ON editorial.geographic_observation USING gist (boundary) WHERE is_current;

REVOKE INSERT, UPDATE, DELETE ON editorial.poi_category FROM places_editor;
REVOKE UPDATE, DELETE ON editorial.geographic_observation FROM places_editor;
GRANT UPDATE (is_current) ON editorial.geographic_observation TO places_editor;
