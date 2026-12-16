CREATE TABLE published.edition (
    id text PRIMARY KEY CHECK (id ~ '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$'),
    payload text NOT NULL,
    sha256 text NOT NULL CHECK (sha256 = encode(sha256(convert_to(payload,'UTF8')), 'hex')),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE published.edition_pointer (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    edition_id text REFERENCES published.edition (id)
);
INSERT INTO published.edition_pointer DEFAULT VALUES;

CREATE FUNCTION published.immutable_edition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Published editions are immutable';
END
$$;
CREATE TRIGGER edition_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON published.edition
    FOR EACH STATEMENT EXECUTE FUNCTION published.immutable_edition();

GRANT SELECT ON published.edition, published.edition_pointer TO places_reader;
