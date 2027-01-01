import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { text, type Locale } from "@/lib/i18n";
import type { PlacePhoto } from "@/lib/place-photo";
import type { PublishedPoi } from "@/lib/poi-preview";
import type { Category } from "./poi-category";
import { PlaceGallery } from "./place-gallery";
import { ShareLink } from "./share-link";

export function PoiDetails({
  item,
  locality,
  categories,
  photos,
  locale,
}: {
  item: PublishedPoi;
  locality: string;
  categories: Category[];
  photos: PlacePhoto[];
  locale: Locale;
}) {
  const position = item.position;
  return (
    <>
      <div className="page-head">
        <div className="point-categories">
          {[item.category, ...(item.secondaryCategories ?? [])].map((code) => (
            <Link
              key={code}
              className="kind-label"
              href={`/${locale}/explore?mode=pois&category=${encodeURIComponent(code)}`}
            >
              {categories.find((c) => c.code === code)?.[locale] ?? code}
            </Link>
          ))}
        </div>
        <div className="place-heading-row">
          <h1>{item.name}</h1>
          <ShareLink locale={locale} />
        </div>
        <p>
          {item.address && item.address + " · "}
          <Link href={`/${locale}/places/${item.administrativeId}`}>{locality}</Link>
        </p>
      </div>
      <PlaceGallery photos={photos} locale={locale} placeName={item.name} />
      <div className="point-info">
        {position && (
          <section>
            <h2>{text(locale, "Coordonnées GPS", "GPS coordinates")}</h2>
            <p>
              {position.role === "entrance"
                ? text(locale, "Entrée", "Entrance")
                : text(locale, "Centre", "Centre")}
              {" · "}
              {position.latitude}, {position.longitude}
            </p>
            <p>{position.credit}</p>
          </section>
        )}
        <section>
          <h2>{text(locale, "Sources", "Sources")}</h2>
          <p>{item.credits.join(" · ")}</p>
        </section>
      </div>
      <Link
        className="all-points"
        href={`/${locale}/explore?mode=pois&parent=${item.administrativeId}`}
      >
        {text(locale, `Tous les lieux à ${locality}`, `All places in ${locality}`)}{" "}
        <ArrowRight size={17} aria-hidden />
      </Link>
    </>
  );
}
