import "server-only";
import photoRecords from "../../../../media/photos.json";
import { selectPlacePhotos, type PhotoRecord } from "./photo-selection";

export function placePhotos(placeId: string) {
  // Candidate photographs are visible only in an explicitly enabled review server.
  return selectPlacePhotos(
    photoRecords as PhotoRecord[],
    placeId,
    process.env.PLACE_PHOTO_REVIEW === "1",
  );
}

export function catalogueThumbnails(): Record<string, string[]> {
  const records = photoRecords as PhotoRecord[];
  const ids = new Set(records.filter(photo => photo.reviewStatus === "approved")
    .flatMap(photo => [photo.placeId, ...(photo.relatedPlaceIds ?? [])]));
  return Object.fromEntries([...ids].map(id => [
    id, selectPlacePhotos(records, id, false).slice(0, 3).map(photo => photo.src),
  ]));
}
