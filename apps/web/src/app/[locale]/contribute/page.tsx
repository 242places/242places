import Link from "next/link";
import { ContributionForm } from "@/components/contribution-form";
import { contributionPlace } from "@/lib/catalog";
import { text, type Locale } from "@/lib/i18n";
import { pageMetadata } from "@/lib/seo";

type PageProps = {
  params: Promise<{ locale: Locale }>;
  searchParams: Promise<{ place?: string | string[]; type?: string | string[] }>;
};

export async function generateMetadata({ params }: PageProps) {
  const { locale } = await params;
  return pageMetadata(
    locale,
    "/contribute",
    text(locale, "Contribuer", "Contribute"),
    text(locale, "Proposez une correction, une localité ou un lieu.", "Suggest a correction, a locality or a place."),
    false,
  );
}

export default async function ContributePage({ params, searchParams }: PageProps) {
  const { locale } = await params;
  const { place, type } = await searchParams;
  const initialPlace = typeof place === "string" ? await contributionPlace(place) : undefined;
  const initialType = type === "new-place" || type === "photos" || type === "new-poi" ? type : "correction";
  return (
    <section className="container contribution-page">
      <div className="page-head contribution-intro">
        <h1>{text(locale, "Contribuer à 242Places", "Contribute to 242Places")}</h1>
        <p>{initialType === "photos"
          ? text(locale, "Proposez des photos pour cette fiche.", "Suggest photos for this place.")
          : text(locale, "Corrigez une localité ou proposez un lieu ou une localité.", "Correct a locality or suggest a missing place or locality.")}</p>
        <Link className="contribution-link" href={`/${locale}/contribute/status`}>
          {text(locale, "Suivre ma proposition", "Track my proposal")}
        </Link>
      </div>
      <ContributionForm key={initialType + (initialPlace?.id ?? "")} initialType={initialType} locale={locale} initialPlace={initialPlace} />
    </section>
  );
}
