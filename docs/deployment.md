# Deploy the website, API and documentation

[Français](deployment.fr.md) · [Home](../README.md)

The public site, [documentation](https://242places.com/docs) and API use one public origin. The combined Next.js gateway serves the site at `/`; data routes use `/v1/...`; Fastify retains `/docs` and `/openapi.json`. The npm package is the standalone CLI and optional SDK, not the server distribution.

## Docker and Dokploy

The root `Dockerfile` builds the combined Next.js site and Fastify API with Node.js `24.18.0` and the npm lockfile. It runs the existing site supervisor as a non-root user and exposes port `3000`. Fastify remains internal, and the container checks `/health/ready`.

For a local smoke test, build and start the image from the repository root.

```sh
docker build --build-arg PUBLIC_SITE_URL=http://127.0.0.1:3000 -t 242places:local .
docker run --rm -p 127.0.0.1:3000:3000 242places:local
```

For continuous delivery, Dokploy uses the GHCR image selected by digest by the workflow. Only use the Dockerfile build type with the root context for manual builds outside that workflow. Route HTTPS traffic to container port `3000`. Configure `PUBLIC_SITE_URL=https://242places.com` as a build argument and keep the same value at runtime. The image defaults to `API_RATE_LIMIT_MAX=600`. The database and staff authentication settings are runtime environment variables only. For PostGIS-backed published content and staff tools, configure the appropriate database roles and secrets using the runtime settings. See [staff access](staff-access.md). Keep the repository's CI and reviewed release workflow in place when connecting automatic deployments.

### Continuous delivery with GitHub Actions

The CI workflow publishes a container to GitHub Container Registry after branch policy, the Linux and Windows quality jobs, and PostgreSQL integration all succeed on a push to `dev` or `main`. The image is smoke-tested before publication and identified by its immutable digest. An enabled deployment job updates the matching Dokploy application to that digest, requests a deployment, and waits for Dokploy to report success. Newer branch heads supersede older runs.

| GitHub environment | Protected branch | Build and runtime origin | Repository deployment switch |
|---|---|---|---|
| `dev` | `dev` | `https://dev.242places.com` | `DOKPLOY_DEV_ENABLED` |
| `production` | `main` | `https://242places.com` | `DOKPLOY_PRODUCTION_ENABLED` |

Restrict each GitHub environment to its matching branch. Set environment variables `DOKPLOY_URL` (the authorized HTTPS Dokploy endpoint), `DOKPLOY_APPLICATION_ID` and `DOKPLOY_ENVIRONMENT_ID`. Use an environment-specific `DOKPLOY_API_KEY` secret with service access and API permissions. Keep the direct panel port closed and configure authenticated HTTPS access. The registry package must allow the Dokploy server to pull the published image. The workflow expects a public image from this public repository.

Both deployment switches should remain `false` while provisioning HTTPS, registry access and the service credentials. Set the matching switch to `true` after verifying these prerequisites. Database credentials and Google OAuth configuration stay in each Dokploy application's runtime environment. Disable push-triggered auto-deploy in Dokploy so deployments originate from the checked GitHub workflow. Keep the development and production applications separate and retain the previous image digest for rollback.

## Render configuration

Use the repository root as the build directory, a Node web service, and Node.js `24.18.0`:

| Setting | Value |
|---|---|
| Build | `npm ci --include=dev && npm run build:site` |
| Start | `npm run start:site` |
| Readiness check | `/health/ready` |
| `NODE_VERSION` | `24.18.0` |
| `NODE_ENV` | `production` |
| `PUBLIC_SITE_URL` | `https://242places.com` |
| `PORT` | Provided by Render |
| `API_RATE_LIMIT_MAX` | `600` (see [Rate limit](#rate-limit)) |

The production origin is `https://242places.com`, and `www.242places.com` redirects to it. Point the root at Render with an `A` record to `216.24.57.1` and `www` with a `CNAME` to the service's `onrender.com` subdomain, and remove any `AAAA` records. Add the domain in Render and verify it once DNS has propagated. Keep `PUBLIC_SITE_URL` identical at build and runtime so canonical URLs, Open Graph metadata and the sitemap use the custom domain.

The reference is bundled in Git: no database, disk, runtime download or private environment secret is required. Build with development dependencies to compile the core, API and web workspaces. The Node supervisor exposes Next.js on `0.0.0.0`, keeps Fastify on loopback and forwards shutdown signals to both processes.

The production service follows `main` and automatically deploys only after CI checks pass. Task PRs target `dev`; reviewed releases go from `dev` to `main`. Applying the combined-site build/start commands is a separate delivery configuration change. Keep repository branch protections in place. Free web services can sleep when idle; their first request may take longer.

Verify a terminal `live` deploy, root/language redirects, a real `/v1/congo` response, `/v1/dataset`, both documentation locales, `/health/ready` and `npm run deployment:check -- https://two42places.onrender.com`. A successful creation or deploy trigger alone does not prove the service is live.

These are the combined-site production settings. See [the website guide](website.md) for the internal port, graceful shutdown, build-time proxy origin, SEO configuration and aggregate rate limit. The root opens the public frontend; `/docs` and `/v1` remain available. Verify `/robots.txt`, `/sitemap.xml` and `/fr/opengraph-image` after deployment as well.

## Rate limit

Set `API_RATE_LIMIT_MAX=600` on the production service: 600 requests per minute, so one client at 10 requests per second is not throttled. Without the variable, Fastify falls back to the development default of 60, which is what production still returns until the variable is applied.

- **Scope: aggregate.** Fastify only sees the gateway on loopback, so every visitor and API client shares the same 600 requests per minute. One client sending more than that still blocks the others until the window resets. Per-client limiting needs a verified forwarded address from the gateway and is not enabled yet ([#85](https://github.com/242places/242places/issues/85)).
- **Basis: a local load test.** `npm run build:site && npm run test:load` starts the built site on loopback with `API_RATE_LIMIT_MAX=600` and sends 10 requests per second for 60 seconds across `/v1` routes. It fails on any `429`, any failed request, or a p95 latency of 300 ms or more. Never load-test the shared production service.
- **Change procedure.** A maintainer with access to the Render service changes `API_RATE_LIMIT_MAX` under Environment, redeploys, then runs `npm run deployment:check -- https://two42places.onrender.com`. The check sends one request to `/v1/communes` and fails when `X-RateLimit-Limit` is missing, is 60 or is below 600. Raise the value with a new load test at the new budget, and update this section.
- **Limits.** The counter is in memory and per process: each Render instance or restart has its own budget.

## Private GHCR images

Keep the package private. For each GitHub environment, set GHCR_READ_USER to the login of a dedicated account with read access to this package only. Store a classic token with only read:packages in the GHCR_READ_TOKEN environment secret. Never reuse the publishing token. Dokploy stores the registry credentials for later pulls.

Before enabling rollout, verify a pull by digest on a clean host. The deploy job tests the pull and checks the account and token scope before saving the provider. On failure, keep rollout disabled, check package access, rotate the token in GitHub and Dokploy and repeat the pull. Never log the token.
