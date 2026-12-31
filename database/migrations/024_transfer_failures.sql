ALTER TABLE editorial.photo_transfer
    ADD COLUMN last_error text,
    ADD COLUMN failed_at timestamptz;
GRANT UPDATE (last_error, failed_at) ON editorial.photo_transfer TO places_editor;
