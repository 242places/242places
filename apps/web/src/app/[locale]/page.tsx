import Link from "next/link";
import { headers } from "next/headers";
import { FeaturedPlaces } from "@/components/featured-places";
import { CityImage } from "@/components/city-image";
import { notFound } from "next/navigation";
import { ArrowUpRight, ArrowRight } from "lucide-react";
import { SearchForm } from "@/components/search-form";
import { overview } from "@/lib/catalog";
import { text, type Locale } from "@/lib/i18n";
import { pageMetadata, siteOrigin, jsonLd } from "@/lib/seo";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  return pageMetadata(
    locale,
    "",
    text(
      locale,
      "Localités et lieux du Congo",
      "Explore the Republic of the Congo",
    ),
    text(
      locale,
      "Explorez les localités de la République du Congo et recherchez un lieu par nom ou par catégorie dans une commune, un quartier ou un village.",
      "Explore localities in the Republic of the Congo and find places by name or category in a commune, neighborhood or village.",
    ),
  );
}
export default async function Home({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params,
    { coverage, featured } = await overview();
  const brazzaville = featured.find(city => city.key === "brazzaville");
  const nonce = (await headers()).get("x-242places-csp-nonce") ?? undefined;
  if (locale !== "fr" && locale !== "en") notFound();
  return (
    <>
      <script
        type="application/ld+json"
        nonce={nonce}
        dangerouslySetInnerHTML={{
          __html: jsonLd({
            "@context": "https://schema.org",
            "@type": "WebSite",
            "@id": siteOrigin + "/#website",
            name: "242Places",
            url: siteOrigin + "/",
            inLanguage: ["fr", "en"],
          }),
        }}
      />
      <section className="home-hero">
        <div className="hero-intro container">
          <h1>
            {text(locale, "Un pays à découvrir.", "A country to discover.")}
            <br />
            {text(locale, "Des lieux à explorer.", "Places to explore.")}
          </h1>
          <p>
            {text(
              locale,
              "Trouvez une ville, un quartier ou un village.",
              "Find a city, neighborhood or village.",
            )}
            <br />
            {text(
              locale,
              "Découvrez ses marchés, hôtels et restaurants.",
              "Discover its markets, hotels and restaurants.",
            )}
          </p>
          <SearchForm locale={locale} />
        </div>
        <div className="map-scene">
          <img
            className="map-art"
            src="/images/map.webp"
            alt=""
            fetchPriority="high"
            width="1536"
            height="1024"
          />
          <FeaturedPlaces locale={locale} cities={featured} />
        </div>
      </section>
      <section className="container stats" data-reveal>
        <div>
          <strong>
            {new Intl.NumberFormat(locale).format(
              Object.values(coverage.counts).reduce((a, b) => a + b, 0),
            )}
          </strong>
          <span>{text(locale, "localités répertoriées", "recorded localities")}</span>
        </div>
        <div>
          <strong>{coverage.counts.departments}</strong>
          <span>
            {text(locale, "départements répertoriés", "recorded departments")}
          </span>
        </div>
        <div>
          <strong>{coverage.counts.neighborhoods}</strong>
          <span>
            {text(locale, "quartiers répertoriés", "recorded neighborhoods")}
          </span>
        </div>
        <Link href={"/" + locale + "/project#sources"}>
          {text(locale, "Voir les sources", "View sources")}{" "}
          <ArrowUpRight size={14} />
        </Link>
      </section>
      <section className="container understand" data-reveal>
        <div>
          <p className="eyebrow">
            {text(
              locale,
              "Comprendre les territoires",
              "Understand the territories",
            )}
          </p>
          <h2>
            {text(
              locale,
              "Du département au quartier.",
              "From department to neighborhood.",
            )}
          </h2>
          <p>
            {text(
              locale,
              "Suivez les liens entre les localités et découvrez les lieux qui s’y trouvent.",
              "Discover administrative relationships and recorded places.",
            )}
          </p>
        </div>
        <div className="hierarchy-preview">
          <span>République du Congo</span>
          <span> Brazzaville</span>
          <span> Bacongo</span>
          <Link href={"/" + locale + "/congo"}>
            {text(
              locale,
              "Comprendre les liens",
              "Understand the relationships",
            )}{" "}
          </Link>
        </div>
        {brazzaville && <Link
          href={"/" + locale + "/places/" + brazzaville.id}
          className="destination-preview"
        >
          <CityImage
            city="brazzaville"
            sizes="(max-width:700px) calc(100vw - 40px), 400px"
          />
          <span>
            {text(
              locale,
              "Commencer par Brazzaville",
              "Start with Brazzaville",
            )}{" "}
            <ArrowRight size={18} />
          </span>
        </Link>}
      </section>
    </>
  );
}
