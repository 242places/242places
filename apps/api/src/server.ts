import { connectTransfers, r2Config } from './contributions/r2.ts';
import { postgresStaffCatalog } from './staff/catalog.ts';
import { postgresPlaceDrafts } from './staff/place-drafts.ts';
import { postgresStaffAccess } from './staff/access-management.ts';
import pg from 'pg';
import { postgresEditions } from './published.ts';
import { buildApp } from './app.ts';
import { contributionAccess } from './contributions/config.ts';
import { postgresModeration } from './contributions/moderation-store.ts';
import { readServerConfig } from './config.ts';
import { installShutdown } from './shutdown.ts';
import { resolveStaffAccess } from './staff/access.ts';
import { OidcClient } from './staff/oidc.ts';
import { PgStaffStore } from './staff/store.ts';
import type { StaffRouteOptions } from './staff/routes.ts';

const config = readServerConfig(process.env);
const access = resolveStaffAccess(process.env);
let pool: pg.Pool | undefined;
let staff: StaffRouteOptions | undefined;
if (access.config) {
  pool = new pg.Pool({ connectionString: access.config.databaseUrl, max: 5 });
  pool.on('error', () => console.warn('Staff database connection closed'));
  staff = { config: access.config, store: new PgStaffStore(pool), oidc: new OidcClient(access.config), moderation: postgresModeration(pool), placeDrafts: postgresPlaceDrafts(pool), staffCatalog: postgresStaffCatalog(pool), accessManagement: postgresStaffAccess(pool) };
}

const intake = contributionAccess(process.env);
const editionPool = process.env.PUBLISHED_DATABASE_URL ? new pg.Pool({
  connectionString: process.env.PUBLISHED_DATABASE_URL, max: 3, connectionTimeoutMillis: 3000,
}) : undefined;
const editionInternalToken = process.env.PUBLISHED_EDITION_INTERNAL_TOKEN;
const app = await buildApp({
  ...(editionPool ? { editionSource: postgresEditions(editionPool) } : {}),
  ...(editionInternalToken ? { editionInternalToken } : {}),
  ...(intake.options ? { contributions: intake.options } : {}),
  logger: true, trustedProxies: config.trustedProxies, rateLimitMax: config.rateLimitMax,
  ...(staff ? { staff } : access.unavailable ? { staffUnavailable: true } : {}),
});
if (access.unavailable) {
  // Names the variables to fix; the message never contains a value, a secret or the database URL.
  app.log.error({ reason: access.unavailable }, 'Staff access disabled: invalid configuration');
}
if (editionPool) {
  editionPool.on('error', () => app.log.warn('Published edition database connection closed'));
  app.addHook('onClose', async () => { await editionPool.end(); });
}
let stop: ReturnType<typeof connectTransfers> | undefined;
try {
  const photos = r2Config(process.env);
  if (photos && pool) stop = connectTransfers(pool,photos,message => app.log.warn(message));
  else if (photos) app.log.error('R2 transfers disabled: staff database unavailable');
} catch {
  app.log.error('R2 transfers disabled: check server configuration');
}
if (pool) {
  const connections = pool;
  app.addHook('onClose', async () => { await stop?.(); await connections.end(); });
}
if (intake.invalid) app.log.warn('Invalid contribution database or receipt secret configuration');
const stopPhotoWorker = intake.startPhotoWorker?.(() => app.log.warn('Contribution photo worker could not complete an upload'));
if (intake.close) app.addHook('onClose', async () => {
  await stopPhotoWorker?.();
  await intake.close?.();
});
const dispose = installShutdown(app);
app.addHook('onClose', async () => { dispose(); });
try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.error({ err: error }, 'API startup failed');
  await app.close();
  process.exitCode = 1;
}
