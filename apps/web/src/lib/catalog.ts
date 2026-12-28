import "server-only";
import { previewPoints } from "./poi-preview";
import { cache } from "react";
import { createRequire } from "node:module";
import { join } from "node:path";
import { createCatalogCache } from "./catalog-cache";
import { featuredCities } from "./discovery-cities";
import { createPublishedEditionReader } from "./published-edition-reader";
// Load the local Node SDK natively: its file-relative catalog paths must not be rewritten by the web bundler.
const { publishedPois, loadCatalog, placeSummary, placeAncestors, editionCatalog, editionDigest } =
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
    categories: publishedPois(c).categories,
    coverage: c.coverage,
    version: c.metadata.datasetVersion,
    featured: featuredCities(c),
  };
}
export const details = cache(async (id: string) => {
  const c = await catalog();
  const points = publishedPois(c, id);
  return {
    ...placeSummary(c, id),
    points: {
      categories: points.categories,
      pois: previewPoints(points.pois).map(item => ({
        ...item, locality: placeSummary(c,item.administrativeId).name,
      })),
    },
    ancestors: placeAncestors(c, id),
    descendantCounts: Object.fromEntries(
      Object.entries(c.resources).map(([key, rows]) => [
        key,
        rows.filter((row) => c.hasAncestor(row.id, id)).length,
      ]),
    ),
  };
});

export const publicPoint = cache(async (id: string) => {
  const c = await catalog();
  const {pois,categories} = publishedPois(c);
  const item = pois.find(row => row.id === id);
  if (!item) return;
  const locality = placeSummary(c, item.administrativeId);
  return {item, categories, locality, ancestors: placeAncestors(c, locality.id)};
});

export async function publishedPointIds() {
  return publishedPois(await catalog()).pois.map(item => item.id);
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
