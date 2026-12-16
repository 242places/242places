-- Staff identities, server-side sessions and one-time sign-in attempts.
-- These tables live in the private editorial schema: places_reader cannot see them.

CREATE TABLE editorial.staff_member (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- The allowlist key: the verified e-mail of the identity provider account, lower case.
    email text NOT NULL,
    roles text[] NOT NULL,
    -- The provider's stable subject, pinned on the first sign-in so that a recycled e-mail address
    -- cannot take over an existing member.
    oidc_subject text,
    created_at timestamptz NOT NULL DEFAULT now(),
    -- Revoking a member stops every session of that member on the next protected request.
    revoked_at timestamptz,
    CONSTRAINT staff_member_email_key UNIQUE (email),
    CONSTRAINT staff_member_oidc_subject_key UNIQUE (oidc_subject),
    CONSTRAINT staff_member_email_normalized
        CHECK (email = lower(btrim(email)) AND email ~ '^[^@[:space:]]+@[^@[:space:]]+$'),
    CONSTRAINT staff_member_roles_known
        CHECK (cardinality(roles) BETWEEN 1 AND 2 AND roles <@ ARRAY['reviewer', 'publisher']::text[]),
    CONSTRAINT staff_member_oidc_subject_present CHECK (oidc_subject IS NULL OR oidc_subject <> '')
);

CREATE TABLE editorial.staff_session (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- SHA-256 of the opaque cookie value. The value itself is never stored.
    token_hash bytea NOT NULL,
    staff_member_id uuid NOT NULL REFERENCES editorial.staff_member (id),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    CONSTRAINT staff_session_token_hash_key UNIQUE (token_hash),
    CONSTRAINT staff_session_token_hash_sha256 CHECK (octet_length(token_hash) = 32),
    CONSTRAINT staff_session_expires_after_creation CHECK (expires_at > created_at)
);
CREATE INDEX staff_session_staff_member_idx ON editorial.staff_session (staff_member_id);

CREATE TABLE editorial.staff_login_attempt (
    -- SHA-256 of the OpenID Connect state, so one callback consumes at most one attempt.
    state_hash bytea PRIMARY KEY,
    -- SHA-256 of the value held by the browser that started the sign-in.
    binding_hash bytea NOT NULL,
    nonce text NOT NULL,
    code_verifier text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    CONSTRAINT staff_login_attempt_state_sha256 CHECK (octet_length(state_hash) = 32),
    CONSTRAINT staff_login_attempt_binding_sha256 CHECK (octet_length(binding_hash) = 32),
    CONSTRAINT staff_login_attempt_nonce_present CHECK (nonce <> ''),
    CONSTRAINT staff_login_attempt_verifier_length CHECK (char_length(code_verifier) BETWEEN 43 AND 128),
    CONSTRAINT staff_login_attempt_expires_after_creation CHECK (expires_at > created_at)
);
CREATE INDEX staff_login_attempt_expires_idx ON editorial.staff_login_attempt (expires_at);

-- Least privilege for the application login. It may record sessions and sign-in attempts, pin a subject and
-- revoke a session. It cannot add, change or delete a member, so a compromised API connection cannot grant
-- itself a role. Members are managed by an administrator with the migration role.
REVOKE INSERT, UPDATE, DELETE ON editorial.staff_member FROM places_editor;
GRANT UPDATE (oidc_subject) ON editorial.staff_member TO places_editor;
REVOKE UPDATE, DELETE ON editorial.staff_session FROM places_editor;
GRANT UPDATE (revoked_at) ON editorial.staff_session TO places_editor;
REVOKE UPDATE ON editorial.staff_login_attempt FROM places_editor;
