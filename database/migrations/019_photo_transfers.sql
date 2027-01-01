-- Record the reviewed set in the same transaction as approval, without copying image bytes.
CREATE TABLE editorial.photo_transfer (
    contribution_id uuid NOT NULL,
    slot smallint NOT NULL,
    size smallint NOT NULL,
    available_at timestamptz NOT NULL DEFAULT now(),
    attempts integer NOT NULL DEFAULT 0,
    object_key text,
    uploaded_at timestamptz,
    PRIMARY KEY (contribution_id,slot,size),
    FOREIGN KEY (contribution_id,slot,size)
        REFERENCES editorial.contribution_photo(contribution_id,slot,size) ON DELETE CASCADE,
    CHECK ((uploaded_at IS NULL) = (object_key IS NULL))
);
CREATE INDEX photo_transfer_due ON editorial.photo_transfer(available_at) WHERE uploaded_at IS NULL;
REVOKE INSERT, DELETE, UPDATE ON editorial.photo_transfer FROM places_editor;
GRANT UPDATE (available_at,attempts,object_key,uploaded_at) ON editorial.photo_transfer TO places_editor;

CREATE FUNCTION editorial.enqueue_approved_photos() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    INSERT INTO editorial.photo_transfer(contribution_id,slot,size)
        SELECT contribution_id,slot,size FROM editorial.contribution_photo
        WHERE contribution_id=NEW.id AND removed_at IS NULL AND consent='own-photo-cc0-v1'
        ON CONFLICT DO NOTHING;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION editorial.enqueue_approved_photos() FROM PUBLIC;
CREATE TRIGGER approved_photo_transfer AFTER UPDATE OF status ON editorial.contribution
    FOR EACH ROW WHEN (NEW.status='approved' AND OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION editorial.enqueue_approved_photos();

INSERT INTO editorial.photo_transfer(contribution_id,slot,size)
    SELECT p.contribution_id,p.slot,p.size FROM editorial.contribution_photo p
    JOIN editorial.contribution c ON c.id=p.contribution_id
    WHERE c.status IN ('approved','published') AND p.removed_at IS NULL AND p.consent='own-photo-cc0-v1'
      AND EXISTS (SELECT FROM editorial.contribution_decision d WHERE d.contribution_id=c.id AND d.decision='approve');
