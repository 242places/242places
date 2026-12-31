import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { Queryable } from '../staff/store.ts';

type Put = (key: string, bytes: Uint8Array) => Promise<void>;
type Claim = { contribution_id: string; slot: number; size: number; attempts: number; image: Uint8Array };
type RecordPhoto = { reviewStatus: string; src: string; srcSet?: string };

export function r2Config(env: NodeJS.ProcessEnv) {
  const { R2_ACCOUNT_ID: account, R2_BUCKET: bucket, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey } = env;
  if (!account && !bucket && !accessKeyId && !secretAccessKey) return;
  if (!account || !/^[a-f0-9]{32}$/.test(account) || !bucket || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)
    || !accessKeyId || !secretAccessKey) throw new Error('Invalid R2 photo transfer configuration');
  return { bucket, endpoint: `https://${account}.r2.cloudflarestorage.com`, credentials: {accessKeyId, secretAccessKey} };
}

export function r2Writer(client: S3Client, bucket: string): Put {
  return async (key, bytes) => {
    try {
      await client.send(new PutObjectCommand({
        Bucket: bucket, Key: key, Body: bytes, ContentType: 'image/webp', IfNoneMatch: '*',
      }), {abortSignal: AbortSignal.timeout(20_000)});
    } catch (error) {
      // A retry after a lost acknowledgement can find the same content-addressed object.
      if ((error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode !== 412) throw error;
    }
  };
}

function objectKey(image: Uint8Array) {
  const bytes = Buffer.from(image);
  if (bytes.toString('ascii',0,4) !== 'RIFF' || bytes.toString('ascii',8,12) !== 'WEBP')
    throw new Error('Expected a WebP derivative');
  return 'approved/' + createHash('sha256').update(bytes).digest('hex') + '.webp';
}

const maxAttempts = 8;

function failureCode(error: unknown) {
  const e = error as { code?: string; name?: string; $metadata?: { httpStatusCode?: number } };
  const status = e?.$metadata?.httpStatusCode;
  if (Number.isInteger(status)) return 'HTTP_' + status;
  const code = e?.code ?? e?.name;
  return code && ['ETIMEDOUT','ECONNRESET','ENOTFOUND','EAI_AGAIN','TimeoutError','AbortError','AccessDenied','SlowDown'].includes(code)
    ? code : 'TRANSFER_FAILED';
}

export async function transferNext(db: Queryable, put: Put): Promise<boolean> {
  // Lease a single variant without holding a connection or transaction during network I/O.
  // Recover expired final leases after a worker crash.
  await db.query(`UPDATE editorial.photo_transfer SET failed_at=now(), last_error='LEASE_EXPIRED'
    WHERE attempts >= $1 AND uploaded_at IS NULL AND failed_at IS NULL AND available_at<=now()`, [maxAttempts]);
  const { rows: [job] } = await db.query<Claim>(`
    WITH due AS (
      SELECT q.contribution_id,q.slot,q.size,p.image FROM editorial.photo_transfer q
      JOIN editorial.contribution_photo p USING (contribution_id,slot,size)
      JOIN editorial.contribution c ON c.id=q.contribution_id
      WHERE q.uploaded_at IS NULL AND q.failed_at IS NULL AND q.attempts < $1 AND q.available_at<=now() AND p.removed_at IS NULL
        AND p.consent='own-photo-cc0-v1' AND c.status IN ('approved','published')
      ORDER BY q.available_at,q.contribution_id,q.slot,q.size LIMIT 1 FOR UPDATE OF q SKIP LOCKED
    )
    UPDATE editorial.photo_transfer q SET attempts=q.attempts+1,
      available_at=now()+interval '1 minute' * (1 << least(q.attempts,6))
    FROM due WHERE (q.contribution_id,q.slot,q.size)=(due.contribution_id,due.slot,due.size)
    RETURNING q.contribution_id,q.slot,q.size,q.attempts,due.image`, [maxAttempts]);
  if (!job) return false;
  let key: string;
  try {
    key = objectKey(job.image);
    await put(key,job.image);
  } catch (error) {
    await db.query(`UPDATE editorial.photo_transfer SET last_error=$1,
        failed_at=CASE WHEN attempts >= $6 THEN now() END
      WHERE contribution_id=$2 AND slot=$3 AND size=$4 AND attempts=$5 AND uploaded_at IS NULL`,
      [failureCode(error),job.contribution_id,job.slot,job.size,job.attempts,maxAttempts]);
    throw error;
  }
  await db.query(`UPDATE editorial.photo_transfer SET uploaded_at=now(),object_key=$1,last_error=NULL,failed_at=NULL
    WHERE contribution_id=$2 AND slot=$3 AND size=$4 AND attempts=$5 AND uploaded_at IS NULL`,
    [key,job.contribution_id,job.slot,job.size,job.attempts]);
  return true;
}

export function approvedPaths(records: RecordPhoto[]) {
  const paths = new Set<string>();
  for (const photo of records) {
    if (photo.reviewStatus !== 'approved') continue;
    for (const entry of [photo.src,...(photo.srcSet?.split(',') ?? [])]) {
      const path = entry.trim().split(/\s+/)[0]!;
      if (/^\/images\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.webp$/i.test(path)) paths.add(path);
    }
  }
  return [...paths];
}

async function syncCatalogue(put: Put, done: Set<string>) {
  const manifest = await readFile(new URL('../../../../media/photos.json',import.meta.url),'utf8');
  for (const path of approvedPaths(JSON.parse(manifest))) {
    if (done.has(path)) continue;
    const image = await readFile(new URL('../../../web/public' + path,import.meta.url));
    await put(objectKey(image),image);
    done.add(path);
  }
}

export function startTransfers(db: Queryable, put: Put, warn: (message: string) => void) {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let nextSync = 0;
  let failures = 0;
  const done = new Set<string>();
  async function tick() {
    try {
      for (let i=0; i<24 && !stopped; i++) if (!await transferNext(db,put)) break;
    } catch (error) { warn('Photo transfer failed (' + failureCode(error) + ')'); }
    if (!stopped && Date.now() >= nextSync) {
      nextSync = Date.now() + 60_000;
      try { await syncCatalogue(put,done); nextSync = Infinity; }
      catch (error) {
        if (++failures >= maxAttempts) nextSync = Infinity;
        warn('Catalogue transfer failed (' + failureCode(error) + ') ' + failures + '/' + maxAttempts);
      }
    }
    if (!stopped) timer = setTimeout(() => { running = tick(); },5000).unref();
  }
  let running = tick();
  return async () => { stopped = true; clearTimeout(timer); await running; };
}

export function connectTransfers(db: Queryable, config: NonNullable<ReturnType<typeof r2Config>>, warn: (message: string) => void) {
  const client = new S3Client({ region:'auto', endpoint:config.endpoint, credentials:config.credentials,
    forcePathStyle:true, requestChecksumCalculation:'WHEN_REQUIRED', maxAttempts:2 });
  const stop = startTransfers(db,r2Writer(client,config.bucket),warn);
  return async () => { await stop(); client.destroy(); };
}
