import { Suspense } from "react";
import { contributionPlace, overview } from "@/lib/catalog";
import { Explorer } from "@/components/explorer";
import { text, type Locale } from "@/lib/i18n";
import { pageMetadata } from "@/lib/seo";
export async function generateMetadata({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  return pageMetadata(
    locale,
    "/explore",
    text(locale, "Localités et lieux du Congo", "Localities and places in the Congo"),
    text(
      locale,
      "Trouvez une localité ou cherchez un lieu par nom et catégorie dans une ville, un quartier ou un village du Congo.",
      "Find a locality or search for a place by name and category within a city, neighborhood or village in the Congo.",
    ),
    false,
  );
}
export default async function ExplorePage({
  params,
  searchParams,
}: {
  searchParams: Promise<{ parent?: string | string[] }>;
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params,
    { parent } = await searchParams,
    area = typeof parent === "string" ? await contributionPlace(parent) : undefined,
    { departments, categories } = await overview();
  return (
    <section className="container explorer-page">
      <div className="page-head">
        <h1>{text(locale, "Explorer le Congo", "Explore the Congo")}</h1>
        <p>
          {text(locale, "Recherchez une localité ou un lieu.", "Search for a locality or a place.")}
        </p>
      </div>
      <Suspense>
        <Explorer
          locale={locale}
          departments={[...departments]}
          parentName={area?.name}
          categories={categories}
        />
      </Suspense>
    </section>
  );
}
