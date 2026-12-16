import { createHash } from 'node:crypto';
import sharp from 'sharp';

export const photoSubmissionLimit = 9 * 1024 * 1024;
const rawLimit = 6 * 1024 * 1024;
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const formats = new Set(['jpeg', 'png', 'webp']);
const widths = [384, 768, 1280] as const;
export class InvalidContributionPhoto extends Error {}
export class PhotoProcessorBusy extends Error {}
let active = 0;

export type ContributionPhoto = {
  digest: string;
  variants: { size: number; width: number; height: number; data: Buffer }[];
};

export function photoInputs(value: unknown): Buffer[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 3) throw new InvalidContributionPhoto();
  let total = 0;
  return value.map(encoded => {
    if (typeof encoded !== 'string' || !encoded || encoded.length % 4 !== 0 ||
        !/^[\w+/]+={0,2}$/.test(encoded)) throw new InvalidContributionPhoto();
    const bytes = Buffer.from(encoded, 'base64');
    total += bytes.length;
    if (!bytes.length || total > rawLimit || bytes.toString('base64') !== encoded) throw new InvalidContributionPhoto();
    return bytes;
  });
}

export const photoDigest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export async function processContributionPhotos(inputs: Buffer[]): Promise<ContributionPhoto[]> {
  if (!inputs.length) return [];
  if (active >= 2) throw new PhotoProcessorBusy();
  active++;
  try {
    const result: ContributionPhoto[] = [];
    for (const bytes of inputs) {
      const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      const isPng = bytes.subarray(0, 8).equals(pngSignature);
      const isWebP = bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
      if (!isJpeg && !isPng && !isWebP) throw new InvalidContributionPhoto();
      const image = sharp(bytes, { limitInputPixels: 24_000_000, failOn: 'warning' });
      const metadata = await image.metadata();
      if (!metadata.format || !formats.has(metadata.format) || (metadata.pages ?? 1) !== 1)
        throw new InvalidContributionPhoto();
      const variants: ContributionPhoto['variants'] = [];
      for (const size of widths) {
        const { data, info } = await image.clone().autoOrient()
          .resize(size, size, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 83 }).toBuffer({ resolveWithObject: true });
        variants.push({ size, width: info.width, height: info.height, data });
        if (Math.max(info.width, info.height) < size) break;
      }
      result.push({ digest: photoDigest(bytes), variants });
    }
    return result;
  } catch {
    throw new InvalidContributionPhoto();
  } finally {
    active--;
  }
}
