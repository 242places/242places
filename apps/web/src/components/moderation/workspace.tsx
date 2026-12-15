"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Check, ChevronRight, History, Inbox, LogOut } from "lucide-react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { text, type Locale } from "@/lib/i18n";
import { ContributionDossier } from "./dossier";
import { proposalType, statusLabels } from "./copy";
import {
  endSession, getContribution, getContributions, getSession, ModerationError,
  type Proposal, type ProposalSummary, type QueueFilter, type Session,
} from "./api";

const sections = ["review", "approved", "history"] as const;
type Section = typeof sections[number];
const sectionIcon = { review: Inbox, approved: Check, history: History };

function sectionLabel(locale: Locale, section: Section): string {
  if (section === "review") return text(locale, "File de revue", "Review queue");
  if (section === "approved") return text(locale, "Approuvées", "Approved");
  return text(locale, "Historique", "History");
}

function isExpired(error: unknown): boolean {
  return error instanceof ModerationError && error.status === 401;
}

function Sidebar({ locale, section, chooseSection, signOut }: {
  locale: Locale;
  section: Section;
  chooseSection?: (section: Section) => void;
  signOut?: () => void;
}) {
  const otherLocale = locale === "fr" ? "en" : "fr";
  return (
    <aside className="flex flex-col gap-6 border-b border-border bg-background px-5 py-6 md:sticky md:top-0 md:h-dvh md:border-r md:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-3 md:justify-start">
        <a href={"/" + locale} aria-label="242Places"><Brand /></a>
        <a
          className="rounded-full px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted"
          href={"/" + otherLocale + "/admin"}
          hrefLang={otherLocale}
          aria-label={text(locale, "Passer en anglais", "Switch to French")}
        >
          {otherLocale.toUpperCase()}
        </a>
      </div>
      {chooseSection && (
        <nav aria-label={text(locale, "Navigation de modération", "Moderation navigation")} className="flex flex-wrap gap-2 md:flex-col">
          {sections.map((item) => {
            const Icon = sectionIcon[item];
            return (
              <Button
                key={item}
                className="justify-start rounded-full"
                type="button"
                variant={section === item ? "secondary" : "ghost"}
                aria-current={section === item ? "page" : undefined}
                onClick={() => chooseSection(item)}
              >
                <Icon aria-hidden="true" /> {sectionLabel(locale, item)}
              </Button>
            );
          })}
        </nav>
      )}
      {signOut && (
        <Button variant="ghost" className="w-fit rounded-full md:mt-auto" type="button" onClick={signOut}>
          <LogOut aria-hidden="true" /> {text(locale, "Se déconnecter", "Sign out")}
        </Button>
      )}
    </aside>
  );
}

function Loading({ locale }: { locale: Locale }) {
  return <p role="status" className="text-sm text-muted-foreground">{text(locale, "Chargement…", "Loading…")}</p>;
}

function LoadError({ locale, retry }: { locale: Locale; retry: () => void }) {
  return (
    <div className="space-y-3">
      <p role="alert" className="text-sm">
        {text(locale, "La modération est momentanément indisponible.", "Moderation is temporarily unavailable.")}
      </p>
      <Button variant="outline" className="rounded-full" onClick={retry}>
        {text(locale, "Réessayer", "Try again")}
      </Button>
    </div>
  );
}

type LoadState<T> = { type: "pending" } | { type: "failed" } | { type: "loaded"; value: T };
const pending = { type: "pending" } as const;

function Dossier({ locale, id, session, onSaved, onConflict, onExpired }: {
  locale: Locale;
  id: string;
  session: Session;
  onSaved: () => void;
  onConflict: () => void;
  onExpired: () => void;
}) {
  const [state, setState] = useState<LoadState<Proposal>>(pending);
  const [version, setVersion] = useState(0);
  const reload = () => {
    setState(pending);
    setVersion((current) => current + 1);
  };
  useEffect(() => {
    const controller = new AbortController();
    getContribution(id, controller.signal).then(
      (value) => { if (!controller.signal.aborted) setState({ type: "loaded", value }); },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (isExpired(error)) onExpired();
        else setState({ type: "failed" });
      },
    );
    return () => controller.abort();
  }, [id, version, onExpired]);
  if (state.type === "pending") return <Loading locale={locale} />;
  if (state.type === "failed") return <LoadError locale={locale} retry={reload} />;
  return (
    <ContributionDossier
      proposal={state.value}
      locale={locale}
      csrfToken={session.csrfToken}
      onSaved={onSaved}
      onConflict={() => { onConflict(); reload(); }}
      onExpired={onExpired}
    />
  );
}

function Queue({ locale, session, section, onExpired }: {
  locale: Locale;
  session: Session;
  section: Section;
  onExpired: () => void;
}) {
  const [filter, setFilter] = useState<QueueFilter>(section === "review" ? "pending" : section === "approved" ? "approved" : "all");
  const [state, setState] = useState<LoadState<ProposalSummary[]>>(pending);
  const [selectedId, setSelectedId] = useState<string>();
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState<"saved" | "conflict">();
  const titles = statusLabels(locale);
  const reload = () => {
    setState(pending);
    setVersion((current) => current + 1);
  };

  useEffect(() => {
    const controller = new AbortController();
    getContributions(filter, controller.signal).then(
      (value) => { if (!controller.signal.aborted) setState({ type: "loaded", value }); },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (isExpired(error)) onExpired();
        else setState({ type: "failed" });
      },
    );
    return () => controller.abort();
  }, [filter, version, onExpired]);

  const items = state.type === "loaded" ? state.value : [];
  const current = items.find(({ id }) => id === selectedId) ?? items[0];
  const filters: QueueFilter[] = section === "review"
    ? ["pending", "changes-requested"]
    : section === "approved" ? ["approved", "published"] : ["all", "rejected", "published"];

  return (
    <>
      <h1 className="mb-5 text-3xl font-semibold tracking-tight">{sectionLabel(locale, section)}</h1>
      {notice === "saved" && (
        <p role="status" className="mb-4 text-sm">{text(locale, "La décision a été enregistrée.", "The decision was saved.")}</p>
      )}
      {notice === "conflict" && (
        <p role="alert" className="mb-4 text-sm">
          {text(locale, "La proposition a changé. Relisez sa dernière version avant de décider.", "This proposal changed. Review the latest version before deciding.")}
        </p>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(12rem,16rem)_minmax(0,1fr)]">
        <section className="min-w-0 space-y-4" aria-label={text(locale, "Contributions", "Contributions")}>
          <label className="block text-sm font-medium" htmlFor="moderation-filter">{text(locale, "Statut", "Status")}</label>
          <select
            id="moderation-filter"
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={filter}
            onChange={(event) => {
              setNotice(undefined);
              setSelectedId(undefined);
              setState(pending);
              setFilter(event.target.value as QueueFilter);
            }}
          >
            {filters.map((value) => (
              <option key={value} value={value}>
                {value === "all" ? text(locale, "Toutes", "All") : titles[value]}
              </option>
            ))}
          </select>
          {state.type === "pending" && <Loading locale={locale} />}
          {state.type === "failed" && <LoadError locale={locale} retry={reload} />}
          {state.type === "loaded" && (
            items.length ? (
              <ul className="divide-y divide-border">
                {items.map((item) => (
                  <li key={item.id}>
                    <Button
                      type="button"
                      className="h-auto min-h-14 w-full justify-between rounded-full px-4 py-2 text-left whitespace-normal"
                      variant={current?.id === item.id ? "secondary" : "ghost"}
                      aria-pressed={current?.id === item.id}
                      onClick={() => { setNotice(undefined); setSelectedId(item.id); }}
                    >
                      <span className="min-w-0 wrap-anywhere">
                        <span className="block font-semibold">{item.title}</span>
                        <span className="block text-xs text-muted-foreground">{proposalType(locale, item.type)}</span>
                      </span>
                      <ChevronRight aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">{text(locale, "Aucune contribution à afficher.", "No contributions to display.")}</p>
          )}
        </section>
        {current && (
          <Dossier
            key={current.id}
            id={current.id}
            locale={locale}
            session={session}
            onExpired={onExpired}
            onSaved={() => { setNotice("saved"); reload(); }}
            onConflict={() => setNotice("conflict")}
          />
        )}
      </div>
    </>
  );
}

type SessionState = LoadState<Session> | { type: "anonymous" };
export function ModerationWorkspace({ locale }: { locale: Locale }) {
  const [session, setSession] = useState<SessionState>(pending);
  const [section, setSection] = useState<Section>("review");
  const [version, setVersion] = useState(0);
  const [signOutError, setSignOutError] = useState(false);
  const expire = useCallback(() => setSession({ type: "anonymous" }), []);

  useEffect(() => {
    const controller = new AbortController();
    getSession(controller.signal).then(
      (value) => {
        if (controller.signal.aborted) return;
        if (value.member.roles.some((role) => role === "reviewer" || role === "publisher")) {
          setSession({ type: "loaded", value });
        } else setSession({ type: "failed" });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (isExpired(error)) expire();
        else setSession({ type: "failed" });
      },
    );
    return () => controller.abort();
  }, [version, expire]);

  async function signOut() {
    if (session.type !== "loaded") return;
    setSignOutError(false);
    try {
      await endSession(session.value.csrfToken);
      expire();
    } catch (error) {
      if (isExpired(error)) expire();
      else setSignOutError(true);
    }
  }

  let content: ReactNode;
  if (session.type === "pending") content = <Loading locale={locale} />;
  else if (session.type === "failed") content = <LoadError locale={locale} retry={() => {
    setSession(pending);
    setVersion((current) => current + 1);
  }} />;
  else if (session.type === "anonymous") {
    content = (
      <Button className="rounded-full" asChild>
        <a href="/staff/auth/start">{text(locale, "Se connecter", "Sign in")}</a>
      </Button>
    );
  } else content = <Queue key={section} locale={locale} session={session.value} section={section} onExpired={expire} />;

  return (
    <div lang={locale} className="min-h-dvh md:grid md:grid-cols-[14rem_minmax(0,1fr)]">
      <a className="skip-link" href="#moderation-main">{text(locale, "Aller au contenu", "Skip to content")}</a>
      <Sidebar
        locale={locale}
        section={section}
        chooseSection={session.type === "loaded" ? setSection : undefined}
        signOut={session.type === "loaded" ? () => void signOut() : undefined}
      />
      <main id="moderation-main" className="mx-auto w-full max-w-[90rem] min-w-0 px-5 py-7 md:px-8">
        {signOutError && (
          <p role="alert" className="mb-4 text-sm">{text(locale, "La déconnexion a échoué. Réessayez.", "Sign-out failed. Try again.")}</p>
        )}
        {content}
      </main>
    </div>
  );
}
