import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { InvalidContributionPhoto, PhotoProcessorBusy, processContributionPhotos, type ContributionPhoto } from './photos.ts';

export async function processNextPhotoUpload(
  database: Pick<Pool, 'query'>,
  process = processContributionPhotos,
): Promise<boolean> {
  const lease = randomUUID();
  const { rows: [job] } = await database.query<{ id: string; files: string[] }>(
    'SELECT id, files FROM editorial.claim_contribution_photo_upload($1)', [lease]);
  if (!job) return false;

  let photos: ContributionPhoto[] | undefined;
  try {
    photos = await process(job.files.map(file => Buffer.from(file, 'base64')));
  } catch (error) {
    if (error instanceof PhotoProcessorBusy) {
      await database.query('SELECT editorial.defer_contribution_photo_upload($1,$2)', [job.id, lease]);
      return false;
    }
    if (!(error instanceof InvalidContributionPhoto)) throw error;
  }
  const variants = photos?.flatMap((photo, index) => photo.variants.map(({ size, width, height, data }) => ({
    slot: index + 1, size, width, height, digest: photo.digest, image: data.toString('base64'),
  })));
  await database.query('SELECT editorial.finish_contribution_photo_upload($1,$2,$3)',
    [job.id, lease, variants ? JSON.stringify(variants) : null]);
  return true;
}

export function runPhotoWorker(database: Pick<Pool, 'query'>, onError: () => void): () => Promise<void> {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  let task: Promise<void> | undefined;

  function schedule(delay: number) {
    timer = setTimeout(() => {
      task = processNextPhotoUpload(database).then(more => {
        if (!stopped) schedule(more ? 150 : 3000);
      }, () => {
        onError();
        if (!stopped) schedule(10000);
      });
    }, delay).unref();
  }

  schedule(0);
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await task;
  };
}
