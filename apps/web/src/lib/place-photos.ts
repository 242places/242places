import "server-only";
import photoRecords from "../../../../media/photos.json";
import { selectPlacePhotos, selectPoiPhotos, type PhotoRecord } from "./photo-selection";
import type { PhotoThumbnail } from "./place-photo";
import { activePublishedEdition } from "./catalog";

export async function poiPhotos(ids: string[]) {
  const edition = await activePublishedEdition();
  return selectPoiPhotos(photoRecords as PhotoRecord[],ids,edition?.photoExclusions);
}

export async function placePhotos(placeId: string) {
  const edition = await activePublishedEdition();
  // Candidate photographs are visible only in an explicitly enabled review server.
  return selectPlacePhotos(
    photoRecords as PhotoRecord[],
    placeId,
    process.env.PLACE_PHOTO_REVIEW === "1",
    edition?.photoExclusions?.[placeId],
  );
}

export async function catalogueThumbnails(): Promise<Record<string, PhotoThumbnail[]>> {
  const edition = await activePublishedEdition();
  const records = photoRecords as PhotoRecord[];
  const ids = new Set(records.filter(photo => photo.reviewStatus === "approved")
    .flatMap(photo => [photo.placeId, ...(photo.relatedPlaceIds ?? [])]));
  return Object.fromEntries([...ids].map(id => [
    id, selectPlacePhotos(records, id, false, edition?.photoExclusions?.[id]).map(({ id, src }) => ({ id, src })),
  ]));
}
