CREATE TABLE editorial.contribution (
    id uuid PRIMARY KEY,
    request_digest text UNIQUE NOT NULL CHECK (request_digest ~ '^[a-f0-9]{64}$'),
    payload_digest text NOT NULL CHECK (payload_digest ~ '^[a-f0-9]{64}$'),
    tracking_digest text NOT NULL CHECK (tracking_digest ~ '^[a-f0-9]{64}$'),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    proposal jsonb NOT NULL CHECK (jsonb_typeof(proposal) = 'object'),
    status text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'changes-requested', 'rejected', 'approved', 'published')),
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX contribution_status_created_idx ON editorial.contribution (status, created_at DESC, id);

-- Public intake uses a dedicated role provisioned by the cluster administrator.
-- A deployment login inherits this role, without the editorial or migration roles.
GRANT USAGE ON SCHEMA editorial TO places_intake;
GRANT INSERT (id, request_digest, payload_digest, tracking_digest, expires_at, proposal),
      SELECT (id, request_digest, payload_digest, tracking_digest, expires_at, revoked_at, status)
    ON editorial.contribution TO places_intake;
