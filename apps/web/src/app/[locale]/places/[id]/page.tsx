import Link from "next/link";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { Suspense } from "react";
import { details } from "@/lib/catalog";
import { text, label, type Locale } from "@/lib/i18n";
import { PoiList } from "@/components/poi-list";
import { Explorer } from "@/components/explorer";
import { ShareLink } from "@/components/share-link";
import { Button } from "@/components/ui/button";
import { PlaceGallery } from "@/components/place-gallery";
import { placePhotos, poiPhotos } from "@/lib/place-photos";
import { describePlace } from "@/lib/place-description";
import { pageMetadata, siteOrigin, jsonLd } from "@/lib/seo";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: Locale; id: string }>;
}) {
  try {
    const { id, locale } = await params,
      place = await details(id);
    return pageMetadata(
      locale,
      "/places/" + id,
      place.name + " · " + label(place.resource, locale),
      describePlace(place, locale),
    );
  } catch {
    return { title: "242Places" };
  }
}
export default async function PlacePage({
  params,
}: {
  params: Promise<{ locale: Locale; id: string }>;
}) {
  const { locale, id } = await params;
  let place;
  try {
    place = await details(id);
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      ["NOT_FOUND", "INVALID_QUERY"].includes(String(error.code))
    )
      notFound();
    throw error;
  }
  const nonce = (await headers()).get("x-242places-csp-nonce") ?? undefined;
  return (
    <section className="container place-page">
      <script
        type="application/ld+json"
        nonce={nonce}
        dangerouslySetInnerHTML={{
          __html: jsonLd({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              {
                name: text(locale, "Accueil", "Home"),
                url: siteOrigin + "/" + locale,
              },
              ...place.ancestors
                .filter((p) => p.resource !== "countries")
                .map((p) => ({
                  name: p.name + " (" + label(p.resource, locale) + ")",
                  url: siteOrigin + "/" + locale + "/places/" + p.id,
                })),
              {
                name: place.name,
                url: siteOrigin + "/" + locale + "/places/" + id,
              },
            ].map((item, index) => ({
              "@type": "ListItem",
              position: index + 1,
              name: item.name,
              item: item.url,
            })),
          }),
        }}
      />
      <nav
        className="breadcrumbs"
        aria-label={text(locale, "Fil d’Ariane", "Breadcrumb")}
      >
        <Link href={"/" + locale}>{text(locale, "Accueil", "Home")}</Link>
        {place.ancestors
          .filter((p) => p.resource !== "countries")
          .map((p) => (
            <Link href={"/" + locale + "/places/" + p.id} key={p.id}>
              {p.name} <small>({label(p.resource, locale)})</small>
            </Link>
          ))}
        <span aria-current="page">{place.name}</span>
      </nav>
      <div className="page-head">
        <span className="kind-label" data-resource={place.resource}>{label(place.resource, locale)}</span>
        <div className="place-heading-row">
          <h1>{place.name}</h1>
          <ShareLink locale={locale} />
        </div>
        <p className="place-description">{describePlace(place, locale)}</p>
        {place.resource !== "countries" && (
          <Button asChild variant="outline" className="rounded-full">
            <Link href={`/${locale}/contribute?place=${encodeURIComponent(id)}`}>
              {text(locale, "Proposer une correction", "Suggest a correction")}
            </Link>
          </Button>
        )}
      </div>
      <PlaceGallery
        photos={await placePhotos(id)}
        contributionHref={`/${locale}/contribute?place=${encodeURIComponent(id)}#contribution-photos`}
        placeName={place.name}
        locale={locale}
      />
      <div className="place-detail-grid">
        <div>
          <h2>
            {text(
              locale,
              "Localités rattachées",
              "Localities within this territory",
            )}
          </h2>
          <p>
            {place.children.total}{" "}
            {text(
              locale,
              "lieux directement rattachés répertoriés.",
              "recorded places directly attached.",
            )}
          </p>
          <Suspense>
            <Explorer locale={locale} parent={id} direct />
          </Suspense>
          <PoiList key={id} photos={await poiPhotos(place.points.pois.map(item => item.id))} locale={locale} items={place.points.pois} categories={place.points.categories}
            parent={id} canAdd={!["countries","departments"].includes(place.resource)} />
        </div>
        <aside className="place-sidebar" data-reveal>
          <h2>
            {text(
              locale,
              "Où se situe ce lieu ?",
              "Where does this place belong?",
            )}
          </h2>
          <ol className="ancestry">
            {place.ancestors.map((p) => (
              <li key={p.id}>
                <Link href={"/" + locale + "/places/" + p.id}>{p.name}</Link>
                <small>{label(p.resource, locale)}</small>
              </li>
            ))}
            <li>
              <strong>{place.name}</strong>
              <small>{label(place.resource, locale)}</small>
            </li>
          </ol>
          <div className="coverage-panel">
            <h3>{text(locale, "Couverture partielle", "Partial coverage")}</h3>
            <p>
              {text(
                locale,
                "Les listes suivent les sources disponibles. Les limites géographiques ne sont pas encore disponibles.",
                "Lists follow available sources. Geographic boundaries are not yet available.",
              )}
            </p>
            <Link href={"/" + locale + "/project#sources"}>
              {text(locale, "Consulter les sources", "View sources")}
            </Link>
          </div>
          <Link href={"/" + locale + "/explore?parent=" + id}>
            {text(
              locale,
              "Explorer tous les descendants",
              "Explore all descendants",
            )}{" "}
          </Link>
        </aside>
      </div>
    </section>
  );
}
