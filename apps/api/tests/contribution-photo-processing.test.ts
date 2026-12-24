import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { InvalidContributionPhoto, PhotoProcessorBusy, processContributionPhotos } from '../src/contributions/photos.ts';

function jpeg(width: number, height: number, progressive = false) {
  return sharp({ create: { width, height, channels: 3, background: '#507090' } })
    .jpeg({ progressive }).toBuffer();
}

test('oversized images and progressive JPEGs are rejected before producing variants', async () => {
  const ordinary = await jpeg(5000, 5000);
  await assert.rejects(processContributionPhotos([ordinary]), InvalidContributionPhoto);
});

test('large progressive JPEGs are rejected before producing variants', async () => {
  const progressive = await jpeg(3000, 3000, true);
  await assert.rejects(processContributionPhotos([progressive]), InvalidContributionPhoto);
});

test('normal JPEGs and smaller progressive JPEGs retain usable variants', async () => {
  const ordinary = await jpeg(6000, 4000);
  const progressive = await jpeg(4000, 2000, true);
  const result = await processContributionPhotos([ordinary, progressive]);
  assert.deepEqual(result.map(photo => photo.variants.map(variant => [variant.width, variant.height])), [
    [[384, 256], [768, 512], [1280, 853]],
    [[384, 192], [768, 384], [1280, 640]],
  ]);
});

test('only one submission is decoded at a time and capacity becomes available again', async () => {
  const photo = await jpeg(1200, 800);
  const first = processContributionPhotos([photo]);
  const rejected = assert.rejects(processContributionPhotos([photo]), PhotoProcessorBusy);
  await Promise.all([first, rejected]);
  assert.equal((await processContributionPhotos([photo])).length, 1);
});
