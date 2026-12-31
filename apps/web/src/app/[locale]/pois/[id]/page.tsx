import Link from "next/link";
import { notFound } from "next/navigation";
import { PoiDetails } from "@/components/poi-details-public";
import { publicPoint } from "@/lib/catalog";
import { poiPhotos } from "@/lib/place-photos";
import { label, text, type Locale } from "@/lib/i18n";
import { pageMetadata } from "@/lib/seo";

type Props = { params: Promise<{ locale: Locale; id: string }> };
export async function generateMetadata({ params }: Props) {
  const { locale, id } = await params;
  const point = await publicPoint(id);
  if (!point) notFound();
  const { item, categories, locality } = point;
  const kind = categories.find((c) => c.code === item.category)?.[locale] ?? item.category;
  return pageMetadata(
    locale,
    "/pois/" + id,
    item.name + " · " + locality.name,
    [item.name, kind, item.address, locality.name].filter(Boolean).join(" · "),
  );
}
export default async function PointPage({ params }: Props) {
  const { id, locale } = await params;
  const point = await publicPoint(id);
  if (!point) notFound();
  const { item, categories, locality, ancestors } = point;
  const photos = await poiPhotos([id]);
  return (
    <section className="container place-page point-page">
      <nav className="breadcrumbs" aria-label={text(locale, "Fil d’Ariane", "Breadcrumb")}>
        <Link href={"/" + locale}>{text(locale, "Accueil", "Home")}</Link>
        {[...ancestors, locality]
          .filter((p) => p.resource !== "countries")
          .map((p) => (
            <Link key={p.id} href={`/${locale}/places/${p.id}`}>
              {p.name} <small>({label(p.resource, locale)})</small>
            </Link>
          ))}
        <span aria-current="page">{item.name}</span>
      </nav>
      <PoiDetails
        item={item}
        locale={locale}
        categories={categories}
        locality={locality.name}
        photos={photos[id] ?? []}
      />
    </section>
  );
}
