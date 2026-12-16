import { readFile } from 'node:fs/promises';

type ManifestPhoto = { id: string; placeId: string; relatedPlaceIds?: string[]; reviewStatus: string; src: string };
let photoManifest: Promise<ManifestPhoto[]> | undefined;

export async function publishedPhotosById(placeId: string, ids: string[]) {
  photoManifest ??= readFile(new URL('../../../../media/photos.json', import.meta.url), 'utf8')
    .then(content => JSON.parse(content) as ManifestPhoto[])
    .catch(error => { photoManifest = undefined; throw error; });
  const photos = await photoManifest;
  return photos.filter(photo => ids.includes(photo.id) && photo.reviewStatus === 'approved' &&
    (photo.placeId === placeId || photo.relatedPlaceIds?.includes(placeId)))
    .map(({ id, src }) => ({ id, src }));
}
