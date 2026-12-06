import pg from 'pg';
import { buildApp } from './app.ts';
import { readServerConfig } from './config.ts';
import { installShutdown } from './shutdown.ts';
import { readStaffAccessConfig } from './staff/config.ts';
import { OidcClient } from './staff/oidc.ts';
import { PgStaffStore } from './staff/store.ts';
import type { StaffRouteOptions } from './staff/routes.ts';

const config = readServerConfig(process.env);
const staffConfig = readStaffAccessConfig(process.env);
let pool: pg.Pool | undefined;
let staff: StaffRouteOptions | undefined;
if (staffConfig) {
  pool = new pg.Pool({ connectionString: staffConfig.databaseUrl, max: 5 });
  staff = { config: staffConfig, store: new PgStaffStore(pool), oidc: new OidcClient(staffConfig) };
}
const app = await buildApp({
  logger: true, trustedProxies: config.trustedProxies, rateLimitMax: config.rateLimitMax,
  ...(staff ? { staff } : {}),
});
if (pool) {
  const connections = pool;
  app.addHook('onClose', async () => { await connections.end(); });
}
const dispose = installShutdown(app);
app.addHook('onClose', async () => { dispose(); });
try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.error({ err: error }, 'API startup failed');
  await app.close();
  process.exitCode = 1;
}
