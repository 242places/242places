import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ModerationWorkspace } from "@/components/moderation/workspace";
import { ModerationSignIn } from "@/components/moderation/sign-in";
import { catalogueThumbnails } from "@/lib/place-photos";
import type { Session } from "@/components/moderation/api";

export const metadata: Metadata = { title: "Modération", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ModerationPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (locale !== "fr" && locale !== "en") notFound();

  const jar = await cookies();
  const name = jar.has("__Host-242staff_session") ? "__Host-242staff_session" : "242staff_session";
  if (!jar.has(name)) redirect(`/${locale}/admin/login`);
  const cookie = (await headers()).get("cookie") ?? "";
  const api = process.env.API_INTERNAL_ORIGIN;
  if (!api || process.env.STAFF_GATEWAY !== "1") return <ModerationSignIn locale={locale} unavailable />;
  const response = await fetch(new URL("/staff/session", api), {
    headers: { cookie },
    cache: "no-store",
    signal: AbortSignal.timeout(4000),
  }).catch(() => null);
  if (response?.status === 401) redirect(`/${locale}/admin/login`);
  if (!response?.ok) return <ModerationSignIn locale={locale} unavailable />;
  const session = await response.json().catch(() => null) as Session | null;
  if (!session?.member.roles.some(role => ["reviewer", "publisher", "access-admin"].includes(role)))
    redirect(`/${locale}/admin/login?reason=denied`);
  return <ModerationWorkspace locale={locale} initialSession={session} cataloguePhotos={await catalogueThumbnails()} />;
}
