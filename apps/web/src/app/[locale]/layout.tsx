import { notFound } from "next/navigation";
import { catalog } from "@/lib/catalog";
import { Header, Footer } from "@/components/site-shell";
export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (locale !== "fr" && locale !== "en") notFound();
  const edition = process.env.PUBLISHED_EDITION_READS === "1" ? (await catalog()).metadata.datasetVersion : undefined;
  return (
    <>
      <a className="skip-link" href="#main">
        {locale === "fr" ? "Aller au contenu" : "Skip to content"}
      </a>
      <Header locale={locale} />
      <main id="main" data-dataset-edition={edition}>{children}</main>
      <Footer locale={locale} />
    </>
  );
}
