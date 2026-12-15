import { ArrowUpRight, LockKeyhole } from "lucide-react";
import { Brand } from "@/components/brand";
import { text, type Locale } from "@/lib/i18n";

export function ModerationSignIn({ locale, unavailable = false, denied = false }: {
  locale: Locale;
  unavailable?: boolean;
  denied?: boolean;
}) {
  return (
    <main className="grid min-h-dvh place-items-center bg-muted/25 px-5 py-12">
      <div className="w-full max-w-sm space-y-7">
        <a href={`/${locale}`} aria-label="242Places" className="inline-flex"><Brand /></a>
        <section className="space-y-5 rounded-xl border border-border bg-background px-6 py-7 sm:px-8">
          <div className="space-y-2">
            <div className="mb-4 grid size-10 place-items-center rounded-lg border border-border bg-muted">
              <LockKeyhole aria-hidden="true" className="size-4" />
            </div>
            <h1 className="text-balance text-2xl font-semibold tracking-tight">
              {text(locale, "Connexion au back-office", "Sign in to the back office")}
            </h1>
            <p className="text-pretty text-sm text-muted-foreground">
              {text(locale, "Utilisez le compte Google autorisé par l’équipe 242Places.",
                "Use the Google account authorized by the 242Places team.")}
            </p>
          </div>
          {(unavailable || denied) && <p role="alert" className="rounded-md border border-border bg-muted p-3 text-sm">
            {denied ? text(locale, "Ce compte Google n’est pas autorisé.", "This Google account is not authorized.")
              : text(locale, "Le service de connexion est momentanément indisponible.", "Sign-in is temporarily unavailable.")}
          </p>}
          <a href={unavailable ? `/${locale}/admin` : "/staff/auth/start"}
            className="moderation-signin-action flex min-h-11 w-full items-center justify-center gap-2 rounded-md px-4 py-2.5 text-center text-sm font-semibold">
            {unavailable ? text(locale, "Réessayer", "Try again") : text(locale, "Se connecter avec Google", "Sign in with Google")}
            {!unavailable && <ArrowUpRight aria-hidden="true" className="size-4" />}
          </a>
        </section>
      </div>
    </main>
  );
}
