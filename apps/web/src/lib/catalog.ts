import "server-only";
import { cache } from "react";
import { createRequire } from "node:module";
import { join } from "node:path";
import { createCatalogCache } from "./catalog-cache";
import { featuredCities } from "./discovery-cities";
import { createPublishedEditionReader } from "./published-edition-reader";
// Load the local Node SDK natively: its file-relative catalog paths must not be rewritten by the web bundler.
const { publishedPois, loadCatalog, placeSummary, placeAncestors, discoverPlaces, editionCatalog, editionDigest } =
  createRequire(join(process.cwd(), "package.json"))(
    "242places",
  ) as typeof import("242places");
const bundledCatalog = createCatalogCache(loadCatalog);
let readPublishedEdition: ReturnType<typeof createPublishedEditionReader> | undefined;
export const activePublishedEdition = cache(async () => {
  if (process.env.PUBLISHED_EDITION_READS !== "1") return null;
  const origin = process.env.API_INTERNAL_ORIGIN;
  const token = process.env.PUBLISHED_EDITION_INTERNAL_TOKEN;
  if (!origin || !token || !/^[a-f\d]{64}$/i.test(token)) {
    throw new Error("The published edition API origin and internal token are required");
  }
  readPublishedEdition ??= createPublishedEditionReader(origin, token, editionDigest);
  return readPublishedEdition();
});
export const catalog = cache(async () => {
  const edition = await activePublishedEdition();
  return edition ? editionCatalog(edition) : bundledCatalog();
});
export async function overview() {
  const c = await catalog();
  return {
    departments: c.resources.departments,
    coverage: c.coverage,
    version: c.metadata.datasetVersion,
    featured: featuredCities(c),
  };
}
export async function details(id: string) {
  const c = await catalog();
  return {
    ...placeSummary(c, id),
    points: publishedPois(c, id),
    ancestors: placeAncestors(c, id),
    children: discoverPlaces(c, { parent: id, direct: true, limit: 20 }),
    descendantCounts: Object.fromEntries(
      Object.entries(c.resources).map(([key, rows]) => [
        key,
        rows.filter((row) => c.hasAncestor(row.id, id)).length,
      ]),
    ),
  };
}

export async function contributionPlace(id: string) {
  const c = await catalog();
  try {
    const place = placeSummary(c, id);
    if (place.resource === "countries") return;
    return { ...place, ancestors: placeAncestors(c, id) };
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      ["NOT_FOUND", "INVALID_QUERY"].includes(String(error.code))
    ) return;
    throw error;
  }
}
