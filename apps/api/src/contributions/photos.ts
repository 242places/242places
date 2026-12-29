import { createHash } from 'node:crypto';
import sharp from 'sharp';

const imageLimit = 12 * 1024 * 1024;
const rawLimit = 24 * 1024 * 1024;
export const photoSubmissionLimit = Math.ceil(rawLimit / 3) * 4 + 128 * 1024;
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const formats = new Set(['jpeg', 'png', 'webp']);
const widths = [384, 768, 1280] as const;
const maxInputPixels = 24_000_000;
// Progressive JPEG decoding needs substantially more working memory than baseline JPEG.
const maxProgressivePixels = 8_000_000;
export class InvalidContributionPhoto extends Error {}
export class ContributionPhotoTooLarge extends Error {}
export class PhotoProcessorBusy extends Error {}
let active = false;

export type ContributionPhoto = {
  digest: string;
  variants: { size: number; width: number; height: number; data: Buffer }[];
};

function supportedSignature(bytes: Buffer) {
  return (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
    bytes.subarray(0, 8).equals(pngSignature) ||
    (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP');
}

export function photoInputs(value: unknown): Buffer[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length < 1 || value.length > 3) throw new InvalidContributionPhoto();
  let total = 0;
  return value.map(encoded => {
    if (typeof encoded !== 'string' || !encoded || encoded.length % 4 !== 0) throw new InvalidContributionPhoto();
    if (encoded.length > Math.ceil(imageLimit / 3) * 4) throw new ContributionPhotoTooLarge();
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new InvalidContributionPhoto();
    const bytes = Buffer.from(encoded, 'base64');
    total += bytes.length;
    if (bytes.length > imageLimit || total > rawLimit) throw new ContributionPhotoTooLarge();
    if (!supportedSignature(bytes) || bytes.toString('base64') !== encoded) throw new InvalidContributionPhoto();
    return bytes;
  });
}

export const photoDigest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export async function processContributionPhotos(inputs: Buffer[]): Promise<ContributionPhoto[]> {
  if (!inputs.length) return [];
  if (active) throw new PhotoProcessorBusy();
  active = true;
  try {
    const result: ContributionPhoto[] = [];
    for (const bytes of inputs) {
      if (!supportedSignature(bytes)) throw new InvalidContributionPhoto();
      const image = sharp(bytes, { limitInputPixels: maxInputPixels, failOn: 'warning' });
      const metadata = await image.metadata();
      if (!metadata.format || !formats.has(metadata.format) || (metadata.pages ?? 1) !== 1)
        throw new InvalidContributionPhoto();
      if (metadata.format === 'jpeg' && metadata.isProgressive &&
          metadata.width * metadata.height > maxProgressivePixels)
        throw new InvalidContributionPhoto();
      const variants: ContributionPhoto['variants'] = [];
      for (const size of widths) {
        const { data, info } = await image.clone().autoOrient()
          .resize(size, size, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 83 }).timeout({ seconds: 15 }).toBuffer({ resolveWithObject: true });
        variants.push({ size, width: info.width, height: info.height, data });
        if (Math.max(info.width, info.height) < size) break;
      }
      result.push({ digest: photoDigest(bytes), variants });
    }
    return result;
  } catch {
    throw new InvalidContributionPhoto();
  } finally {
    active = false;
  }
}
