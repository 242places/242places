import "server-only";
import { cache } from "react";
import { createRequire } from "node:module";
import { join } from "node:path";
import { createCatalogCache } from "./catalog-cache";
// Load the local Node SDK natively: its file-relative catalog paths must not be rewritten by the web bundler.
const { loadCatalog, placeSummary, placeAncestors, discoverPlaces, editionCatalog, editionDigest } =
  createRequire(join(process.cwd(), "package.json"))(
    "242places",
  ) as typeof import("242places");
const bundledCatalog = createCatalogCache(loadCatalog);
export const activePublishedEdition = cache(async () => {
  if (process.env.PUBLISHED_EDITION_READS !== "1") return null;
  const origin = process.env.API_INTERNAL_ORIGIN;
  if (!origin) throw new Error("The published edition API origin is required");
  const response = await fetch(new URL("/v1/edition", origin), { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("The published edition is temporarily unavailable");
  const payload = await response.text();
  const edition = JSON.parse(payload) as import("242places").PublishedEdition;
  if (editionDigest(payload) !== response.headers.get("x-content-sha256") ||
      edition.metadata.datasetVersion !== response.headers.get("x-242places-edition")) {
    throw new Error("The published edition failed integrity verification");
  }
  return edition;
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
    featured: (["brazzaville", "pointe-noire", "dolisie"] as const).map(
      (key, index) => {
        const name = ["Brazzaville", "Pointe-Noire", "Dolisie"][index];
        const city = c.resources.communes.find((row) => row.name === name)!;
        const coverage = c.coverage.communes.find((row) => row.id === city.id)!;
        return {
          key,
          id: city.id,
          name: city.name,
          department: c.resources.departments.find(
            (row) => row.id === city.departmentId,
          )!.name,
          arrondissements: coverage.arrondissements,
          neighborhoods: coverage.namedNeighborhoods,
        };
      },
    ),
  };
}
export async function details(id: string) {
  const c = await catalog();
  return {
    ...placeSummary(c, id),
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
