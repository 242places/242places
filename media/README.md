# Place photographs

[Français](README.fr.md)

`photos.json` records explicit stable place UUIDs, localized captions, author, source and license for each photograph. Optional `relatedPlaceIds` are reviewed associations, never a same-name match or automatic inheritance from a parent. A photograph of a city is not silently reused for every neighborhood.

The initial batch contains three previously published city photographs and eight new **pending** candidates for Bacongo, Talangaï and Poto-Poto. It is partial photographic coverage, not a photograph for every catalog entry. Files that depict unrelated people, phone screens or redundant views were excluded during curation.

A second batch adds sixteen **pending** Wikimedia Commons candidates for communes, urban communities, arrondissements, districts and neighborhoods without a photograph: Djambala, Kinkala, Kintélé, Madingou, Ouesso, Owando, Mbamou Island, Loango, Loukoléla, Makoua, Mindouli, Mfilou, Ngoyo, Djéno, Marché Total and Stade municipal. Each photograph is attached to one record only, without `relatedPlaceIds`: a district sharing a town's name does not inherit its photograph before review. Two images were excluded: a general view of Brazzaville proposed for Makélékélé and a private residence in Oyo. Historical engravings and photographs (Loango, Mindouli) carry their date in the caption.

## Review

Normal servers show only `reviewStatus: "approved"`. To review candidates locally, set `PLACE_PHOTO_REVIEW=1` **before starting the server**. Do not enable this setting on production. The review site uses actual candidate photos; there is no demonstration badge and no generated photo pretending to document a place.

Review the original source, location association, caption, author and license, then set the accepted record to `approved` in a reviewed commit. Keep rejected photographs out of the manifest and website. A missing photograph displays a compact neutral placeholder, not another location's photo.

## Storage and delivery

The private Cloudflare R2 bucket `242places-media` stages optimized candidates under the content-addressed `candidates/<photo-id>/...` keys recorded in `variants`. No public bucket access, custom domain or production deployment is enabled by this change. Approved publishing remains a separate step after maintainer review.

This review branch serves the checked-in optimized WebP variants from `/media/`, so reviewers and CI can run without private R2 credentials. The original research downloads remain outside the repository. Original source URLs and SHA-256 hashes are recorded for reproducibility. Candidate derivatives use up to 384/768/1280px widths without upscaling; metadata is removed, no scene elements are changed, and the viewer preserves the entire frame. Thumbnails may crop through CSS. The existing city derivatives remain under `/images/`.

The viewer provides the individual author, original source and license. CC BY/CC BY-SA terms continue to apply to photographs and their derivatives; the repository's MIT code license does not replace them. CC0 works retain source credits as provenance.

## Contributor photos

The form keeps files in the browser until final submission. Photo-only proposals need a place and the contributor's consent. The form accepts up to three still JPEG, PNG or WebP photos, 12 MiB per file and 24 MiB in total. The API stores the originals and the proposal in one PostgreSQL operation.

Apply migration 014 before deploying the API and moderation UI. A worker in the existing API processes one upload at a time, producing private WebP variants with no upscaling and removing the originals. The receipt remains available while processing. Failed files are removed and the tracking page and review dossier report the failure. A restart can resume an expired job lease. Originals and review variants stay in PostgreSQL during review.

A reviewer can undo a photo removal while a proposal is pending or awaiting clarification. A definitive rejection immediately removes original uploads and private variants. The maintenance script `database/purge-contribution-photos.sql` still handles older rejected rows and individually removed variants retained for at least 30 days.

Migration 018 enables the same staff photo workflow for points of interest. Each submission accepts up to three JPEG, PNG or WebP images up to 12 MiB each and 24 MiB in total. Review each image and confirm rights before including an approved WebP in the manifest with the published POI UUID. The gallery shows up to three approved photos for that UUID. A photo attached to the parent locality is never inherited automatically.

## Automatic private R2 transfers

Apply migrations through 024 before enabling transfers. Configure staff access and all four API settings (`R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`). Use [Cloudflare S3 credentials](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-js-v3/) restricted to the private media bucket. Omit all four to disable transfers. Partial configuration or unavailable staff access disables transfers and logs an error. The public API stays available.

On startup the API synchronizes approved catalogue WebPs from the bundled manifest. Approval of a submission or staff draft, including a POI, queues retained derivatives in the same transaction. The migration includes prior documented approvals. The worker polls every five seconds, leases each variant for a minute and retries failures with backoff up to 64 minutes. Conditional writes use `approved/<sha256-of-webp>.webp`. Monitor `editorial.photo_transfer` for pending rows (`uploaded_at IS NULL`), attempts and object keys. A bucket change requires a separate backfill of completed rows.

The public gallery still reads the reviewed manifest. Private transfer does not publish a listing or delete objects when an association is withdrawn.

Transfers stop after eight worker attempts per variant. Inspect failed_at and last_error. After fixing the cause, reset attempts to zero, failed_at and last_error to NULL and available_at to now() for the affected failed rows only. Manifest synchronization stops after eight failed passes per process and resumes on restart.
