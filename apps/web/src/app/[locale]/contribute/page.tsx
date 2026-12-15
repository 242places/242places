import Link from "next/link";
import { ContributionForm } from "@/components/contribution-form";
import { contributionPlace } from "@/lib/catalog";
import { text, type Locale } from "@/lib/i18n";
import { pageMetadata } from "@/lib/seo";

type PageProps = {
  params: Promise<{ locale: Locale }>;
  searchParams: Promise<{ place?: string | string[] }>;
};

export async function generateMetadata({ params }: PageProps) {
  const { locale } = await params;
  return pageMetadata(
    locale,
    "/contribute",
    text(locale, "Contribuer", "Contribute"),
    text(locale, "Proposez une correction, un lieu ou une observation.", "Suggest a correction, a place or an observation."),
    false,
  );
}

export default async function ContributePage({ params, searchParams }: PageProps) {
  const { locale } = await params;
  const { place } = await searchParams;
  const initialPlace = typeof place === "string" ? await contributionPlace(place) : undefined;
  return (
    <section className="container contribution-page">
      <div className="page-head contribution-intro">
        <h1>{text(locale, "Améliorer une fiche", "Improve a place record")}</h1>
        <p>{text(locale, "Proposez une correction à partir d’une source.", "Suggest a correction backed by a source.")}</p>
        <Link className="contribution-link" href={`/${locale}/contribute/status`}>
          {text(locale, "Suivre ma proposition", "Track my proposal")}
        </Link>
      </div>
      <ContributionForm key={initialPlace?.id ?? "search"} locale={locale} initialPlace={initialPlace} />
    </section>
  );
}
