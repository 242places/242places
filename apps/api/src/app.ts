import Fastify from 'fastify';
import { registerPublishedReads, type EditionSource } from './published.ts';
import { registerContributions, type ContributionOptions } from './contributions/routes.ts';
import { registerDiscoveryRoutes } from './routes/discovery.ts';
import { loadCatalog, type GeographicCatalog } from '242places';
import { registerErrors } from './plugins/errors.ts';
import { registerOpenApi } from './plugins/openapi.ts';
import { registerSecurity } from './plugins/security.ts';
import { registerCache } from './http/cache.ts';
import { registerAdministrationRoutes } from './routes/administration.ts';
import { registerHealthRoutes } from './routes/health.ts';
import { registerPois } from './routes/pois.ts';
import { registerPlacesRoutes } from './routes/places.ts';
import { registerReferenceRoutes } from './routes/reference.ts';
import { registerRepository, type RepositoryFetch } from './docs/repository.ts';
import { registerStaffRoutes, registerStaffUnavailable, type StaffRouteOptions } from './staff/routes.ts';

export interface AppOptions {
  catalog?: GeographicCatalog;
  editionSource?: EditionSource;
  editionInternalToken?: string;
  logger?: boolean;
  trustedProxies?: false | string[];
  rateLimitMax?: number;
  repositoryFetch?: RepositoryFetch;
  contributions?: ContributionOptions;
  staff?: StaffRouteOptions;
  /** The staff configuration is present but invalid: staff paths answer 503 while the public API serves. */
  staffUnavailable?: boolean;
}

export async function buildApp(options: AppOptions = {}) {
  const catalog = options.catalog ?? await loadCatalog();
  const app = Fastify({
    logger: options.logger ? { serializers: {
      req: request => ({ method: request.method }), res: response => ({ statusCode: response.statusCode }),
    } } : false,
    trustProxy: options.trustedProxies ?? false,
    bodyLimit: 1024,
    ajv: { customOptions: { removeAdditional: false, coerceTypes: true } },
  });
  registerErrors(app);
  registerCache(app);
  await registerSecurity(app, options.rateLimitMax ?? 60);
  await registerOpenApi(app, catalog);
  app.addHook('preValidation', async request => {
    const query = request.query as Record<string, unknown>;
    if (query && typeof query.q === 'string') query.q = query.q.trim();
  });
  if (options.editionSource) registerPublishedReads(app, options.editionSource, options.editionInternalToken);
  registerHealthRoutes(app);
  registerAdministrationRoutes(app, catalog);
  registerPlacesRoutes(app, catalog);
  registerPois(app, catalog);
  registerReferenceRoutes(app, catalog);
  registerDiscoveryRoutes(app, catalog);
  registerRepository(app, options.repositoryFetch);
  if (options.staff) registerStaffRoutes(app, catalog, options.staff);
  else if (options.staffUnavailable) registerStaffUnavailable(app);
  if (options.contributions) registerContributions(app, catalog, options.contributions);
  return app;
}
