# Public website

[Français](website.fr.md) · [Architecture](architecture.md)

The private Next.js App Router workspace in `apps/web` presents the Republic of the Congo to the public. The homepage, territory overview, project/sources page, explorer and place profiles share the approved design tokens and illustrated footer. The UI supports French and English, system theme/primary language defaults and saved overrides. The public site and product guides use **242Places**; native API reference pages use **242Places API**. The Project page distinguishes decorative artwork from documentary city photographs and measured geography.

## Run locally

```sh
npm ci
npm run build:site
npm run start:site
```

Open http://localhost:3000 . The supervisor starts Next.js on `PORT` (3000 by default) and Fastify on loopback port 3001. Public `/v1/*`, `/docs/*`, `/openapi.json` and `/health/*` are forwarded to Fastify. `/staff/*` is forwarded only when `STAFF_GATEWAY=1` is set for the Next.js process; it is off by default, so staff routes are not reachable through the public site unless enabled. Both processes stop together if either fails or the supervisor receives SIGTERM. The npm CLI remains independent.

For frontend development, run the API on port 3001 in one terminal (`PORT=3001 npm run dev:api` with the shell's environment syntax), then `npm run dev:web`. If port 3001 is occupied, set `API_INTERNAL_ORIGIN=http://127.0.0.1:4101` before building Next.js, and `API_INTERNAL_PORT=4101` when starting the supervisor. Next rewrites are resolved at build time; keep these settings consistent. Never point the internal origin at an untrusted service.

## URL state and data

Homepage search also offers place suggestions after two characters and a 250ms typing pause, scoped by the shadcn category selector. Each result shows its type and ancestors to distinguish homonyms. Arrow keys choose a suggestion, Enter opens its stable UUID profile, and Escape closes suggestions without discarding the typed search. Submitting without a selection opens the explorer with `q` and `resource`. Failed suggestions still permit a full search. The Congo overview reuses this control scoped to departments.

Explorer URLs use `q`, `resource`, `parent` and `offset`. Submitting a search or choosing a filter adds a browser history entry; changing filters resets pagination, while page changes retain filters. Back/forward and locale changes preserve the query. No auto-submission on each keystroke. TanStack Query caches requests for five minutes and cancels stale requests using AbortSignal. Error, empty and skeleton states are provided. Category controls use shadcn/ui Select and mobile navigation uses Sheet, with focus handling from Radix. The components configuration and CSS semantic tokens are in the web workspace.

Server-rendered pages read the same versioned catalog through the Node SDK, loaded natively to retain file-relative data paths. Interactive exploration consumes the HTTP API. No second data store or duplicated administrative rules. Names remain unchanged between locales; labels and explanatory copy are translated. UUIDs remain canonical; same-name department/commune records stay separate.

`GET /v1/congo` is the public country entry point. `GET /v1/search` supports search, typed resources, ancestor selection and pagination; `direct=true` limits results to direct children. `GET /v1/places/{id}` returns the typed place and ordered ancestors. Old country routes remain compatible, are deprecated in OpenAPI and are absent from primary documentation navigation. Countries remain an internal extensible category, not a worldwide product promise.

## Place descriptions and discovery

Profiles render deterministic FR/EN descriptions from the place's type, actual ancestors and recorded descendant counts. Neighborhoods name their immediate parent and, when applicable, commune. Communes can mention recorded arrondissements and neighborhoods. Counts use the full catalog rather than a paginated result; the wording deliberately says “recorded” because coverage is partial. Zero counts never imply that a territory contains no places. There are no fabricated histories or randomly varied descriptions.

The homepage always shows three city cards: Brazzaville, Pointe-Noire and Dolisie, each with its own sourced photograph. They sit side by side on desktop. On mobile, horizontal touch/trackpad scrolling remains available with the next card peeking into view; the scrollbar is hidden without blocking vertical page scrolling. There are no city tabs. Global search still covers all catalogued places; discovery never silently restricts its scope.

Location is optional and processed only in the browser. On arrival, the site reuses an already-granted geolocation permission to place the nearby city first, keeping all three cards visible. There is no location button or automatic permission prompt. Coordinates are neither stored nor sent to this API or a geocoding service. Denied, unavailable, inaccurate or distant locations retain the default card order.

The proximity check uses three separate, coarse discovery anchors ([Brazzaville](https://www.wikidata.org/wiki/Q3844), [Pointe-Noire](https://www.wikidata.org/wiki/Q223920), [Dolisie](https://www.wikidata.org/wiki/Q246554)). It rejects accuracy worse than 20km and requires a city within 30km. This provides a nearby suggestion, never an assertion of administrative containment. Anchors do not add measured geometry to catalog records. See the [browser geolocation documentation](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API) for permission and secure-context requirements.

## Layout, artwork and motion

Reading content is capped at 1280px. Footer/background surfaces fill the viewport width; the footer uses a minimum viewport height, allowing content-fit growth on mobile. Its panorama is the final page element, with no caption or copyright strip below. The blue daytime sky and matching starry nighttime sky follow the active theme with scoped contrasting text colors. All 640/960/1440/2172px panorama variants resize the same wide composition; landmarks are never brought closer on mobile. The frame only trims transparent sky. Hero discovery grows with its controls and cards, avoiding overlap with search. Reveal and route-arrival transitions use opacity/transform; controls are interruptible. Reduced-motion preferences disable motion and smooth scrolling.

Fonts, photographs and artwork are served locally. City photographs use 384/768/1200-or-1280px WebP variants selected through `srcset`/`sizes`. Footer panorama variants range from about 25KB to 200KB; each sky is about 11KB. Photograph credits and CC BY-SA 4.0 terms appear on the Project page and in `apps/web/public/images/README.md`; the code's MIT license does not replace their license. Generated map/skyline/skies remain illustrations, not administrative boundaries.

Search inputs use a subtle surface change and caret on focus, without outline, ring or bottom border; keyboard focus on links and category buttons remains visible. When the original search bar leaves above the viewport, the same form docks at the bottom on mobile and at the top on desktop. Its input, category and query are preserved; there is no duplicate form. Mobile suggestions open upward and safe-area insets protect the bottom edge. Scrolling back restores its original position without a layout jump. Reduced motion disables the arrival animation.

Mobile/tablet place ancestry has extra space below its heading. The project page keeps source documents in an expandable disclosure, with coverage caveats always visible. `npm run test:web` covers URL state, description grammar/counts, proximity filtering, location permission/card order, docking/input preservation and search interactions with React Testing Library/jsdom.

Theme controls display only the resolved sun/moon icon. The first visit follows system light/dark, with dark as the unavailable-information fallback. Clicking toggles directly between light and dark and stores an override; system changes are followed until that explicit choice. Unicode arrows in interface text are replaced by plain labels or Lucide icons where direction is useful.

## Search engines and sharing

Public pages have localized titles/descriptions, self-canonical URLs and reciprocal FR/EN `hreflang` links. Place descriptions include their actual type and ancestry. The unfiltered homepage is the root destination selected by language; the Documentation link opens `/docs/{locale}/introduction`. Search results use `noindex, follow` and a canonical URL without query parameters to avoid indexing combinations of filters. Place profiles and editorial pages remain indexable.

`/sitemap.xml` lists the canonical home/Congo/project pages and every stable place UUID in both languages, with language alternates. It excludes search variants and does not invent a fresh modification date on every request. `/robots.txt` points to the sitemap and excludes machine API/health routes. Home `WebSite` and profile `BreadcrumbList` structured data describe the visible product and ancestry; JSON is escaped before HTML embedding.

`/{locale}/opengraph-image` generates a local 1200×630 PNG with the shared brand, translated tagline and resized skyline. Open Graph and Twitter large-image metadata use absolute public URLs. `PUBLIC_SITE_URL` sets the public origin and must stay consistent at build and runtime. It defaults to `https://242places.com`.

These choices follow [Next.js metadata](https://nextjs.org/docs/app/getting-started/metadata-and-og-images), [Google canonical URLs](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls), [localized versions](https://developers.google.com/search/docs/specialty/international/localized-versions) and [sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap). Indexing and ranking remain search-engine decisions. After domain ownership is verified in Google Search Console, the owner can submit `/sitemap.xml` and inspect URLs; no verification token or claimed indexing is fabricated.

## Validation and hosting

`npm run check` includes core/API/web checks and a production web build. `npm run test:site` launches the combined built server and checks locale routing, pages, assets, docs CSP and actual API data. Set `SITE_URL` to test an already-running local server. Browser validation separately covers search/filter/history, mobile menus, viewport bounds and native Scalar interactions.

Public HTML responses carry a per-request nonce CSP. `script-src` allows only same-origin and nonce-tagged scripts, so the proxy passes the nonce to the theme bootstrap and JSON-LD tags, and Next.js applies it to its own inline scripts. `/docs/*` keeps its independent API nonce policy. HTTPS responses send `Strict-Transport-Security` with `max-age=300` on the serving host, without `includeSubDomains` or `preload`; raise it to `86400`, then `31536000`, after a clean week. `Permissions-Policy` allows geolocation for the site itself, which the home page uses to reorder the featured cities, and disables camera, microphone, payment and USB. The decision recorded on #70 is direct enforcement for the first release, because every inline script is nonce-tagged and covered by `npm run test:site`; the `Content-Security-Policy-Report-Only` form remains the rollback path if a deployment reports a violation. `npm run test:site` asserts the policy, the nonce on rendered scripts and the HSTS value. Development builds add `'unsafe-eval'` for bundler reloads; production does not.

The existing free Render Node service uses build `npm ci --include=dev && npm run build:site`, start `npm run start:site`, health `/health/ready`. It tracks `main` after CI checks pass. Keep internal origin/port consistent if overridden. Fastify receives gateway connections from loopback, so its direct-IP rate limit is aggregate for this topology; configure `API_RATE_LIMIT_MAX` for the expected gateway traffic (set 600 in production, see [the deployment guide](deployment.md#rate-limit)). No unverified forwarded-IP trust is enabled. This topology keeps the public frontend, `/docs/*` and `/v1/*` on one origin without a second paid service.

## Place galleries and branding

Place profiles use the approved photo mosaic below their introduction. One or two photographs get simpler layouts; three use the mosaic; additional photographs appear through a numeric overflow tile. The full-screen viewer supports keyboard navigation, Escape, restored focus, original framing and per-image credits. Missing and failed images have neutral localized replacements. Photos are associated by stable UUID and do not change the geographic API or CLI exports. See [photo review and R2 staging](../media/README.md) and [shared brand assets](../assets/brand/README.md).

The same search component is used on the home page, explorer and place details. From a detail page it searches all Congo places and opens the selected place or global results, without a hidden descendant restriction. The attached-place list is independent and retains URL pagination. Once scrolled out of view, the search docks at the bottom on desktop and mobile; suggestions open above it.

The full-screen gallery keeps the page visible behind a translucent black scrim, with no opaque container around the photograph. Floating arrows, Escape and focus restoration remain available. Page transitions follow the full pathname (including navigation between two place UUIDs); scroll reveals also register streamed sections. Animations respect reduced-motion preferences.

## Accessibility and performance checks

Both checks run against the built site. Build it once, then run either check:

```sh
npm run build:site
npx playwright install chromium   # first run only
npm run test:a11y
npm run test:lighthouse
```

`npm run test:a11y` starts the combined server on port 3100 (`A11Y_PORT` overrides it; `SITE_URL` scans a server that is already running) and runs [axe](https://github.com/dequelabs/axe-core-npm/tree/develop/packages/playwright) with the WCAG 2.0, 2.1 and 2.2 A/AA rules. It scans the home, Congo, project, explorer and Bacongo place pages in French and English, each in desktop light, desktop dark and mobile light. Serious and critical violations fail the check. Moderate, minor and unrated findings are reported as advisory: in the Playwright HTML report (`playwright-report/`), and in the job summary on CI. Reduced motion is emulated so the scan reads settled pages rather than mid-transition opacity.

A known false positive or third-party finding goes in `tests/a11y/allowlist.json`, one entry per page, rule and target: `{ "rule", "target", "path", "reason", "issue" }`, with an optional `projects` list to limit it to some viewports or themes. The reason and the tracking issue are required, and an entry that no longer matches any finding fails the check, so the list stays short and current. Add an entry only through a reviewed pull request. axe catches a useful subset of barriers; it does not prove WCAG 2.2 conformance, and manual keyboard and screen reader checks remain necessary.

`npm run test:lighthouse` runs [Lighthouse CI](https://github.com/GoogleChrome/lighthouse-ci) on the French home page and the Bacongo place page with the default mobile emulation, three runs each, and asserts the median run: Largest Contentful Paint ≤ 2,500 ms, Cumulative Layout Shift ≤ 0.1 and Total Blocking Time ≤ 200 ms. Both pages currently exceed the LCP budget and the place page exceeds the CLS budget, a regression that predates these checks and is tracked in [#102](https://github.com/242places/242places/issues/102). Until it is fixed, LCP and CLS are reported as warnings and only TBT fails the check; the pull request that closes #102 sets them back to errors. It starts the server on port 3000 and writes reports to `.lighthouseci/`. These are lab metrics. Interaction to Next Paint (INP) is a field metric measured on real visits; Lighthouse does not measure it and uses Total Blocking Time as its lab proxy. Field INP needs real-user monitoring or the [Chrome UX Report](https://developer.chrome.com/docs/crux), which this project does not collect yet.

On GitHub Actions, the `Accessibility` workflow runs on every pull request to `dev` or `main` and on pushes to those branches. The `Lighthouse` workflow runs on pull requests that change `apps/web`, the site server, `lighthouserc.json` or the lockfile, nightly on the default branch, and on demand. Both run on Ubuntu only, cache the Playwright Chromium, measure with that pinned browser and upload their HTML reports as workflow artifacts for 14 days. Neither is a required check. Re-measure the Lighthouse baseline once the published catalog edition (#54) is enabled, and adjust a budget only in a reviewed pull request that records the measured median.
