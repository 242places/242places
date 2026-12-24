import Link from "next/link";
import { ContributionTracking } from "@/components/contribution-tracking";
import { text, type Locale } from "@/lib/i18n";

export const metadata = { robots: { index: false, follow: true } };

export default async function ContributionStatusPage({
  params,
}: {
  params: Promise<{ locale: Locale }>;
}) {
  const { locale } = await params;
  return (
    <section className="container contribution-page">
      <div className="page-head contribution-intro">
        <h1>{text(locale, "Suivre ma proposition", "Track my proposal")}</h1>
        <p>{text(locale, "Saisissez la référence et le code privé indiqués sur votre reçu.", "Enter the reference and private code from your receipt.")}</p>
        <Link className="contribution-link" href={`/${locale}/contribute`}>
          {text(locale, "Nouvelle proposition", "New proposal")}
        </Link>
      </div>
      <ContributionTracking locale={locale} />
    </section>
  );
}
