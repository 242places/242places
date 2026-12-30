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

The public gallery reads the reviewed photo manifest. Automatically promoting new approved photos to R2 and linking them to a published place still depend on the editorial revision application workflow.
