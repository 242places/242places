# Data reuse and attribution

[Français](data-reuse.fr.md) · [Sources and licensing](data-sources.md) · [Home](../README.md)

This guide tells map and application developers what each part of the dataset is based on, which credits must travel with it, and which questions remain open. It describes edition `cg-reference-2026-11-14.1`. It records the project's understanding of the sources; it is not legal advice.

The software and documentation are [MIT licensed](../LICENSE). The MIT license does not cover the geographic facts: each fact keeps the terms of its source.

## Source inventory

The edition lists eight sources. A record can cite several sources; the counts below are records citing each source.

| Source | What it provides | Records | Rights basis | Credit to keep |
|---|---|---|---|---|
| `cg-jo-2022-28` — Official Journal no. 28, 14 July 2022 | Departments, communes, arrondissements, districts, neighborhoods | 304 | Official administrative text, excluded from copyright by Congo law 24-82, article 14 | Secrétariat général du Gouvernement de la République du Congo |
| `arrete-1856-2025` — Ministry of Interior order 1856/2025 | Administrative units and parents | 135 | Same as above | Same as above |
| `jo-2024-42` — Official Journal, 8 October 2024 | Territorial law changes | 46 | Same as above | Same as above |
| `jo-2024-51` — Official Journal, 2 December 2024 | Territorial law changes | 5 | Same as above | Same as above |
| `law-2003-03` — Law 2003-03 | Legal basis for administrative organisation | 0 | Same as above | Same as above |
| `copyright-1982-24` — Law 24-82 on copyright | Legal basis for reusing official texts | 0 | Same as above | Same as above |
| `cg-par-tsieme-2024-01` — Brazzaville stormwater drainage programme, resettlement action plan | Neighborhood names and parents observed by municipalities in January 2024 | 24 | `NOASSERTION`: only factual labels are reused; no text, table layout or graphics are reproduced | République du Congo — government project report, municipal data January 2024 |
| `cg-administrative-cascade-2026-11-14` — Administrative cascade | Villages, rural and urban communities, neighborhoods, districts | 4,335 | `NOASSERTION`: supplied by the maintainer on 14 November 2026 from a public-administration contact; no written reuse terms are recorded | Public-administration contact, as confirmed by the maintainer |

Every generated export lists these sources with their URL, terms, credit and revision in `README.txt`. The API returns the same fields from `GET /v1/dataset`. Keep that list, or a link to it, when you redistribute the data.

### Open questions

- **Administrative cascade.** No written reuse terms are recorded. The cascade contains factual administrative records. Under the policy below, its records will be withheld from public outputs. If its originating administration publishes or confirms terms, record them in the source entry and in this guide, and keep or restore the records in public outputs.
- **Drainage programme report.** The report has no stated licence. Only factual names and parents are reused. Reproducing its text, tables or maps would need separate permission.
- **Facts versus database.** Individual administrative facts are generally not protected as such. A substantial extraction of a compiled list can raise separate database questions in some jurisdictions. Reusers distributing the full dataset outside the Republic of the Congo should check the rules that apply to them.

## Distribution by layer

Edition `cg-reference-2026-11-14.1` still ships all 4,353 records, including those whose sources are all `NOASSERTION`. The policy below is not applied yet: it takes effect with the release that implements it in the API, the exports and the CLI.

The maintainer decided this policy on #49 (30 November 2026). Starting with that release, public outputs will contain only records backed by documented open terms. A record whose sources are all `NOASSERTION` will be withheld from:

- public API responses;
- downloadable editions;
- the data bundled with the CLI;
- any output presented as open or reusable.

Withheld records will stay in the editorial and review history with their provenance and status. They will return to public distribution only after documented reuse terms are confirmed. Public consumers will receive an explicit open subset; they will not have to filter records themselves.

This review classifies each layer of edition `cg-reference-2026-11-14.1` by the strongest source behind its records, and shows what the policy will keep public or withhold.

| Layer | Records | To stay public: official text | To withhold: drainage report + cascade | To withhold: cascade only |
|---|---|---|---|---|
| Country | 1 | 1 | 0 | 0 |
| Departments | 15 | 15 | 0 | 0 |
| Communes | 16 | 16 | 0 | 0 |
| Arrondissements | 23 | 23 | 0 | 0 |
| Districts | 92 | 89 | 0 | 3 |
| Urban communities | 47 | 4 | 0 | 43 |
| Rural communities | 92 | 0 | 0 | 92 |
| Neighborhoods | 782 | 228 | 22 | 532 |
| Villages | 3,285 | 0 | 0 | 3,285 |

- **To stay public (376 records):** every record backed by an official text, distributed with the credit above. These records form a closed hierarchy: the parent of each one is also public, so the subset has no orphans.
- **To withhold (3,977 records):** every village, every rural community, 43 of the 47 urban communities and 554 of the 782 neighborhoods. The 22 neighborhoods in the drainage report column also cite the cascade; no record rests on the drainage report alone. The three districts known only from the cascade (Mouyondzi, Okoyo, Tchiamba-Nzassi) will be withheld with their descendants.

### Public projection from reference `cg-reference-2026-11-14.2`

The [source-by-source decision in #49](https://github.com/242places/242places/issues/49) applies the evidence policy in #83 to four additional official sources. The [2011 law](https://www.sgg.cg/JO/2011/congo-jo-2011-21.pdf), [decree 2025-183](https://www.sgg.cg/textes-officiels/decrets/2025/congo-decret-2025-183.pdf) and [order 1415/2025](https://www.sgg.cg/textes-officiels/arretes/2025/congo-arrete-2025-1415.pdf) document Mouyondzi, Okoyo and Tchiamba-Nzassi as districts. [Official Journal no. 22 of 2025](https://www.sgg.cg/JO/2025/congo-jo-2025-22.pdf) documents all 47 urban communities through decree 2025-184.

The reviewed web and API projection contains 422 eligible records, up from 376 in the earlier review: 3 additional districts and 43 additional urban communities. It publishes geographic facts with source credit. Official appointments establish a locality's name and type, and support its parent only where the source states it. Records backed solely by `NOASSERTION` sources stay editorial. The offline package and CLI still ship the bundled reference.

## Contributions from residents

Public proposals (corrections, new places, observations) are planned. These rules apply when they open.

**What a contributor agrees to.** By submitting, a contributor confirms the proposal is their own observation or comes from a source they may share. Accepted original facts, observations and coordinates are dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). This covers only what the contributor is entitled to submit. Third-party material (photographs, documents, maps, screenshots, imported datasets) keeps its own terms and is never placed under CC0 automatically. Coordinates must not be copied from a map or service whose terms forbid it, such as commercial map applications.

**What can be published:**

- the accepted fact (name, parent, category, point);
- the source link, observation date and reuse terms when given;
- a public credit only if the contributor asks for one.

**What stays private:**

- contact details (email, phone);
- the private tracking secret;
- uploaded evidence such as photos, receipts or documents;
- reviewer notes that mention a person.

The public geographic correction issue form (#46) follows the same rule: it asks for no personal contact details or private documents.

## OpenStreetMap and the ODbL

This edition contains no OpenStreetMap data. Geometry from OpenStreetMap is planned (#55, #56, #57). When it arrives, the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/) applies to it, as explained on the [OpenStreetMap copyright page](https://www.openstreetmap.org/copyright).

The ODbL asks for two things:

1. **Attribution.** Credit "© OpenStreetMap contributors" with a link to `https://www.openstreetmap.org/copyright`, and make clear that the data is available under the ODbL.
2. **Share-alike for databases.** A database derived from OpenStreetMap that is distributed or used publicly must be offered under the ODbL.

The OpenStreetMap Foundation's [Collective Database Guideline](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Collective_Database_Guideline_Guideline) states when OpenStreetMap data and other data combined in one database stay independent, forming a collective database rather than a derivative one: "so long as the data used for a particular data type is either all OSM or all non-OSM within the same regional cut". The project follows that rule:

- geometry for a given layer and area comes either entirely from OpenStreetMap or entirely from other sources;
- names, parents and identifiers never come from OpenStreetMap;
- an API response that returns both keeps each data type from a single side.

Filling gaps in the project's names from OpenStreetMap, or merging and de-duplicating the two datasets, falls outside the guideline and could place the combined data under the ODbL. Such a change needs its own licensing review.

How the project will meet these obligations:

| Output | Obligation | How |
|---|---|---|
| API responses | Attribution and share-alike | Any response containing OpenStreetMap geometry carries the credit and a link to the ODbL; the same geometry is downloadable as an ODbL file |
| Rendered maps | Attribution | The map shows the credit in a visible corner, linked to the copyright page |
| Downloads | Attribution and share-alike | OpenStreetMap layers ship as separate files under the ODbL, with the credit, extract date and object versions in the manifest |

### Examples

Map credit:

> © OpenStreetMap contributors

Download notice (`README.txt` of a GeoJSON export):

> Boundaries and points in `osm-*.geojson` come from OpenStreetMap (extract of 18 November 2026). © OpenStreetMap contributors. Available under the Open Database License: https://opendatacommons.org/licenses/odbl/1-0/. Other files keep the terms listed under "Sources and terms".

API response field, as a target shape for future map endpoints:

```json
{
  "attribution": "© OpenStreetMap contributors",
  "license": "ODbL-1.0",
  "licenseUrl": "https://opendatacommons.org/licenses/odbl/1-0/"
}
```

The French equivalents are in the [French guide](data-reuse.fr.md#exemples).
