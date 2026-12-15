import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ModerationWorkspace } from "@/components/moderation/workspace";

export const metadata: Metadata = {
  title: "Modération",
  robots: { index: false, follow: false },
};

export default async function ModerationPage({ params }: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (locale !== "fr" && locale !== "en") notFound();
  return <ModerationWorkspace locale={locale} />;
}
