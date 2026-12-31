INSERT INTO editorial.poi_category (code, label_en, label_fr) VALUES
    ('hospital', 'Hospital', 'Hôpital'),
    ('post-office', 'Post office', 'Bureau de poste');

-- A reviewed place does not automatically grant reuse rights for its sources.
CREATE TABLE editorial.poi_evidence (
    poi_id uuid NOT NULL REFERENCES editorial.point_of_interest (id),
    revision integer NOT NULL CHECK (revision > 0),
    fact text NOT NULL CHECK (fact IN ('name', 'administrative_id', 'category', 'address', 'position')),
    source_ref text NOT NULL CHECK (source_ref ~ '[^[:space:]]'),
    observed_on date,
    reuse_decision text NOT NULL DEFAULT 'withheld' CHECK (reuse_decision IN ('withheld', 'approved')),
    public_credit text CHECK (public_credit ~ '[^[:space:]]'),
    private_notes text,
    PRIMARY KEY (poi_id, revision, fact, source_ref),
    CHECK (reuse_decision <> 'approved' OR public_credit IS NOT NULL)
);

-- Corrections and changes in clearance belong to a new revision.
REVOKE UPDATE, DELETE ON editorial.poi_evidence FROM places_editor;
