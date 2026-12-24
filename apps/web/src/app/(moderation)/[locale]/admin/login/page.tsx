import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ModerationSignIn } from "@/components/moderation/sign-in";

export const metadata: Metadata = { title: "Connexion", robots: { index: false, follow: false } };

export default async function LoginPage({ params, searchParams }: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ reason?: string }>;
}) {
  const { locale } = await params;
  if (locale !== "fr" && locale !== "en") notFound();
  const available = process.env.STAFF_GATEWAY === "1" && Boolean(process.env.API_INTERNAL_ORIGIN);
  const { reason } = await searchParams;
  const feedback = reason === "cancelled" || reason === "retry" || reason === "denied" || reason === "unavailable"
    ? reason
    : undefined;
  return <ModerationSignIn locale={locale} unavailable={!available} reason={feedback} />;
}
