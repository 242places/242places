import type { PublishedEdition } from "242places";

export type PublishedPoi = NonNullable<PublishedEdition["pois"]>[number];

const previewLimit = 8;

// Show one example of each category first, keeping edition order within each group.
export function previewPoints(items: PublishedPoi[]) {
  const seen = new Set<string>();
  const first: PublishedPoi[] = [];
  const rest: PublishedPoi[] = [];
  for (const item of items) {
    if (!seen.has(item.category)) {
      first.push(item);
      seen.add(item.category);
    } else if (rest.length < previewLimit) rest.push(item);
    if (first.length === previewLimit) break;
  }
  return first.concat(rest).slice(0, previewLimit);
}
