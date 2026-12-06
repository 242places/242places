# Staff access

The API can authenticate allowlisted staff for editorial work. Staff access is **optional**: when no staff variable is set, the public API is exactly the same and no staff route exists. When it is configured, the private routes stay outside the public OpenAPI document and Scalar reference.

Two roles exist. A **reviewer** may review catalog records; a **publisher** may review and publish. A member can hold both roles. Roles are read from the database on every request, so a change or a revocation applies to the next request, without waiting for the session to expire.

## Configuration

| Variable | Required | Meaning |
| --- | --- | --- |
| `STAFF_OIDC_CLIENT_ID` | yes | OpenID Connect client identifier. |
| `STAFF_OIDC_CLIENT_SECRET` | yes | Client secret. Never logged or returned. |
| `STAFF_PUBLIC_ORIGIN` | yes | Public site origin, for example `https://places.example`. The callback is `<origin>/staff/auth/callback`. |
| `EDITORIAL_DATABASE_URL` | yes | PostgreSQL URL for the private editorial schema. |
| `STAFF_OIDC_ISSUER` | no | Provider issuer. Defaults to `https://accounts.google.com`. A loopback `http://` issuer is accepted for local testing. |
| `STAFF_SESSION_TTL_SECONDS` | no | Session lifetime, from 5 minutes to 1 day. Defaults to 8 hours. |

A partial configuration fails at startup instead of silently leaving staff access off. Invalid values are rejected without echoing the secret or the database URL.

## Database

Run `database/bootstrap.sql` then `database/migrate.sql` on the editorial database. Migrations `002_staff_access.sql` and `003_staff_actions.sql` create:

- `editorial.staff_member`: the allowlist (normalized e-mail, roles, pinned provider subject, revocation).
- `editorial.staff_session`: server-side sessions that store only the SHA-256 digest of the cookie.
- `editorial.staff_login_attempt`: one-time sign-in attempts (hashed state and binding, nonce, PKCE verifier, expiry).
- `editorial.staff_action`: an append-only audit of review and publish decisions.

The application login (`places_editor`) can read members, pin a subject, record attempts and sessions, revoke a session and append actions. It cannot add or change a member, change a session expiry, rewrite an attempt or alter the audit trail. Members are managed by an administrator with the migration role. The public reader role cannot see any of these tables. Expired or revoked sessions are retained for a week, then removed by `editorial.purge_staff_sessions()`, a definer function the application may execute but which never deletes a live session.

## Sign-in flow

1. `GET /staff/auth/start` creates a one-time attempt (state, binding, nonce, PKCE verifier), stores only their digests, sets an HttpOnly binding cookie on `/staff/auth`, and redirects to the provider with `state`, `nonce` and an S256 `code_challenge`.
2. The provider redirects to `GET /staff/auth/callback?code=...&state=...`. The callback consumes the attempt with the state and binding cookie (a replay or another browser fails), exchanges the code with the PKCE verifier, and validates the identity token: signature from the provider keys, issuer, audience, nonce, expiry, and a verified e-mail.
3. The e-mail must match an active allowlist member. The provider subject is pinned on first sign-in and can never be replaced or shared with another member.
4. A session is opened, only its digest is stored, and an HttpOnly session cookie is set (`Secure` on HTTPS, `SameSite=Lax`, and on HTTPS the `__Host-` prefix with `Path=/` and no `Domain`, so a sibling subdomain cannot set a cookie with the same name). The callback redirects to the public origin.

`GET /staff/session` returns the current member, roles, expiry and the CSRF token. `POST /staff/auth/sign-out` revokes the session and clears the cookie.

## Private actions

`POST /staff/records/:resource/:id/:action` records a `review` or `publish` decision on a catalog record. The server checks the action, the resource and record identifier against the catalog, and the current role: a reviewer cannot publish. Every mutation also requires:

- an `Origin` header equal to `STAFF_PUBLIC_ORIGIN`;
- the `X-242Places-CSRF` header equal to the CSRF token from `GET /staff/session`;
- a live session cookie whose member is not revoked.

All staff responses, success or error, use `Cache-Control: no-store`. Errors never include a token, a verifier, a client secret or the database URL.

## Local setup

Use the disposable PostgreSQL from `compose.yaml` and placeholders, never real secrets:

```bash
docker compose up -d db
docker compose exec -T db psql -X -U georeference_test -d places_dev -f /workspace/database/bootstrap.sql
docker compose exec -T db psql -X -U georeference_test -d places_dev -f /workspace/database/migrate.sql
```

Export the staff variables with your own test OIDC client (a Google client accepts `http://localhost:3000/staff/auth/callback` as a loopback redirect):

```bash
export EDITORIAL_DATABASE_URL='postgres://georeference_test:local_test_only@127.0.0.1:55432/places_dev'
export STAFF_OIDC_CLIENT_ID='your-test-client-id'
export STAFF_OIDC_CLIENT_SECRET='your-test-client-secret'
export STAFF_PUBLIC_ORIGIN='http://localhost:3000'
npm run dev:api
```

Add a member with the migration role, for example:

```sql
INSERT INTO editorial.staff_member (email, roles)
VALUES ('reviewer@example.test', ARRAY['reviewer']);
```

The web app proxies `/staff/*` to the API so the browser stays on one origin. The automated tests use synthetic identities and a local fake identity provider: `apps/api/tests/staff-*.test.ts`; the PostgreSQL integration test runs with `DATABASE_URL` set.
