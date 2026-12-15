import { buildApp } from './app.ts';
import { contributionAccess } from './contributions/config.ts';
import { readServerConfig } from './config.ts';
import { installShutdown } from './shutdown.ts';

const config = readServerConfig(process.env);
const access = contributionAccess(process.env);
const app = await buildApp({
  logger: true, trustedProxies: config.trustedProxies, rateLimitMax: config.rateLimitMax,
  ...(access.options ? { contributions: access.options } : {}),
});
if (access.invalid) app.log.warn('Invalid contribution database or receipt secret configuration');
if (access.close) app.addHook('onClose', access.close);
const dispose = installShutdown(app);
app.addHook('onClose', async () => { dispose(); });
try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.error({ err: error }, 'API startup failed');
  await app.close();
  process.exitCode = 1;
}
