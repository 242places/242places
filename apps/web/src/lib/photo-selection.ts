import type { PlacePhoto } from "./place-photo.ts";
export type PhotoRecord = PlacePhoto & { relatedPlaceIds?: string[] };
// Use explicit associations only. Limit public POI galleries independently of locality galleries.
export function selectPoiPhotos(records: PhotoRecord[], ids: string[], excluded: Record<string,string[]> = {}) {
  const result: Record<string,PlacePhoto[]> = {};
  const visible = new Set(ids);
  for (const photo of records) {
    if (photo.reviewStatus !== "approved" || !photo.src.endsWith(".webp")) continue;
    for (const id of new Set([photo.placeId,...(photo.relatedPlaceIds ?? [])])) {
      if (!visible.has(id) || excluded[id]?.includes(photo.id)) continue;
      const gallery = result[id] ??= [];
      if (gallery.length < 3 && !gallery.some(item => item.id === photo.id)) gallery.push(photo);
    }
  }
  return result;
}

export function selectPlacePhotos(
  records: PhotoRecord[],
  placeId: string,
  includePending = false,
  excluded: readonly string[] = [],
): PlacePhoto[] {
  return records.filter(
    (photo) =>
      (photo.placeId === placeId || photo.relatedPlaceIds?.includes(placeId)) &&
      (photo.reviewStatus === "approved" || includePending) &&
      !excluded.includes(photo.id),
  );
}
