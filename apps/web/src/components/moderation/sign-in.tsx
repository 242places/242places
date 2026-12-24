import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/brand";
import { text, type Locale } from "@/lib/i18n";

export function ModerationSignIn({ locale, unavailable = false, reason }: {
  locale: Locale;
  unavailable?: boolean;
  reason?: "cancelled" | "retry" | "denied" | "unavailable" | undefined;
}) {
  const messages = {
    cancelled: text(locale, "La connexion a été annulée.", "Sign-in was cancelled."),
    retry: text(locale, "La connexion a échoué. Vous pouvez réessayer.", "Sign-in failed. You can try again."),
    denied: text(locale, "Ce compte Google n’est pas autorisé.", "This Google account is not authorized."),
    unavailable: text(locale, "Le service de connexion est momentanément indisponible.", "Sign-in is temporarily unavailable."),
  };
  const feedback = unavailable ? messages.unavailable : reason && messages[reason];
  return (
    <main className="grid min-h-dvh place-items-center bg-muted/25 px-5 py-12">
      <div className="w-full max-w-sm space-y-7">
        <a href={`/${locale}`} aria-label="242Places" className="inline-flex"><Brand /></a>
        <section className="space-y-5 rounded-xl border border-border bg-background px-6 py-7 sm:px-8">
          <div className="space-y-2">
            <h1 className="staff-sign-in-title font-semibold tracking-tight">
              {text(locale, "Connexion", "Sign in")}
            </h1>
            <p className="text-pretty text-sm text-muted-foreground">
              {text(locale, "Utilisez votre compte Google.", "Use your Google account.")}
            </p>
          </div>
          {feedback && <p role="alert" className="rounded-md border border-border bg-muted p-3 text-sm">
            {feedback}
          </p>}
          <Button asChild className="min-h-11 w-full">
          <a href={unavailable ? `/${locale}/admin` : "/staff/auth/start"}>
            {unavailable ? text(locale, "Réessayer", "Try again") : text(locale, "Se connecter avec Google", "Sign in with Google")}
            {!unavailable && <ArrowUpRight aria-hidden="true" className="size-4" />}
          </a>
          </Button>
        </section>
      </div>
    </main>
  );
}
