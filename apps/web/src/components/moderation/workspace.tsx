"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, MapPin, Tags, ChevronRight, Globe2, Inbox, LogOut, Plus, PanelLeft, ShieldCheck } from "lucide-react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Table, TableHead, TableCell } from "@/components/ui/table";
import { text, type Locale } from "@/lib/i18n";
import type { PhotoThumbnail } from "@/lib/place-photo";
import { ContributionDossier } from "./dossier";
import { ProposalPhotoStack } from "./photo-stack";
import { StaffPanel, TablePagination, TableSearch, TableViews } from "./table-tools";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { proposalType, statusLabels, statusTone } from "./copy";
import { ModerationSignIn } from "./sign-in";
import { StaffAccessPanel } from "./staff-access";
import { Categories } from "./categories";
import { StaffPois } from "./staff-pois";
import { StaffCatalog } from "./staff-catalog";
import { StaffPlacePanel } from "./place-draft";
import {
  endSession, getContribution, getContributions, getSession, ModerationError,
  type Proposal, type ProposalSummary, type Session,
} from "./api";

type Section = "pois" | "queue" | "categories" | "catalog" | "access";
type LoadState<T> = { type: "pending" } | { type: "failed" } | { type: "loaded"; value: T };
const pending = { type: "pending" } as const;
const contributionViews = ["pending", "changes-requested", "resolved"] as const;
const isExpired = (error: unknown) => error instanceof ModerationError && error.status === 401;

function Loading({ locale }: { locale: Locale }) {
  return <div className="space-y-3 p-4" role="status">
    <span className="sr-only">{text(locale, "Chargement…", "Loading…")}</span>
    <Skeleton className="h-7 w-full" /><Skeleton className="h-7 w-3/4" /><Skeleton className="h-7 w-full" />
  </div>;
}

function LoadError({ locale, retry }: { locale: Locale; retry: () => void }) {
  return <div className="space-y-3 p-5">
    <p role="alert" className="text-sm">{text(locale, "Impossible de charger les données.", "Could not load the data.")}</p>
    <Button variant="outline" onClick={retry}>{text(locale, "Réessayer", "Try again")}</Button>
  </div>;
}

function Dossier({ locale, id, session, onDecided, onExpired }: {
  locale: Locale;
  id: string;
  session: Session;
  onDecided: (decision: string) => void;
  onExpired: () => void;
}) {
  const [state, setState] = useState<LoadState<Proposal>>(pending);
  const [version, setVersion] = useState(0);
  const [conflict, setConflict] = useState(false);
  const reload = () => {
    setState(pending);
    setVersion(current => current + 1);
  };
  useEffect(() => {
    const controller = new AbortController();
    getContribution(id, controller.signal).then(
      value => { if (!controller.signal.aborted) setState({ type: "loaded", value }); },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (isExpired(error)) onExpired();
        else setState({ type: "failed" });
      },
    );
    return () => controller.abort();
  }, [id, version, onExpired]);
  return <>
    {conflict && <p role="alert" className="mb-4 rounded-md border border-border p-3 text-sm">
      {text(locale, "La proposition a changé. Relisez la dernière version.", "This proposal changed. Review the latest version before deciding.")}
    </p>}
    {state.type === "pending" && <Loading locale={locale} />}
    {state.type === "failed" && <LoadError locale={locale} retry={reload} />}
    {state.type === "loaded" && <ContributionDossier
      proposal={state.value} locale={locale} csrfToken={session.csrfToken}
      onSaved={onDecided} onPhotoSaved={reload}
      onConflict={() => { setConflict(true); reload(); }} onExpired={onExpired}
    />}
  </>;
}

function Queue({ locale, session, onExpired }: { locale: Locale; session: Session; onExpired: () => void }) {
  const [filter, setFilter] = useState<(typeof contributionViews)[number]>("pending");
  const [state, setState] = useState<LoadState<{ items: ProposalSummary[]; total: number }>>(pending);
  const [selected, setSelected] = useState<string>();
  const [poi, setPoi] = useState(false);
  const [adding, setAdding] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState("");
  const draft = useRef<string>(undefined);
  const opener = useRef<HTMLElement>(undefined);
  const addButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titles = statusLabels(locale);
  const labels = {
    pending: text(locale, "À examiner", "Needs review"),
    "changes-requested": text(locale, "À préciser", "Needs details"),
    resolved: text(locale, "Traitées", "Processed"),
  };
  const reload = () => { setState(pending); setVersion(current => current + 1); };
  const [filtersReady, setFiltersReady] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const review = contributionViews.find(value => value === params.get("review"));
    if (review) setFilter(review);
    setQuery((params.get("rq") ?? "").slice(0, 100));
    const rawPage = params.get("rp");
    if (rawPage && /^[1-9]\d{0,5}$/.test(rawPage)) setPage(Number(rawPage));
    setFiltersReady(true);
  }, []);
  useEffect(() => {
    if (!filtersReady) return;
    const url = new URL(window.location.href);
    if (filter !== "pending") url.searchParams.set("review", filter);
    else url.searchParams.delete("review");
    if (query.trim()) url.searchParams.set("rq", query.trim());
    else url.searchParams.delete("rq");
    if (page > 1) url.searchParams.set("rp", String(page));
    else url.searchParams.delete("rp");
    window.history.replaceState(window.history.state, "", url);
    const controller = new AbortController();
    const delay = setTimeout(() => {
      getContributions(filter, controller.signal, { page, query }).then(
        value => { if (!controller.signal.aborted) setState({ type: "loaded", value }); },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          if (isExpired(error)) onExpired();
          else setState({ type: "failed" });
        },
      );
    }, query ? 200 : 0);
    return () => { clearTimeout(delay); controller.abort(); };
  }, [filter, page, query, version, onExpired, filtersReady]);

  const items = state.type === "loaded" ? state.value.items : [];
  const total = state.type === "loaded" ? state.value.total ?? items.length : 0;
  const lastPage = Math.max(1, Math.ceil(total / 12));
  useEffect(() => {
    if (state.type === "loaded" && page > lastPage) setPage(lastPage);
  }, [state.type, page, lastPage]);

  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "Africa/Brazzaville" });
  return <>
    <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold tracking-tight">{text(locale, "Contributions", "Contributions")}</h1>
    <div className="mb-4 mt-5">
      <TableViews label={text(locale, "Filtrer les contributions", "Filter contributions")} value={filter}
        options={contributionViews.map(view => ({ value: view, label: labels[view] }))}
        onChange={value => { setNotice(""); setState(pending); setPage(1); setFilter(value); }} />
    </div>
    {notice && <p role="status" className="mb-4 rounded-md bg-muted/50 px-4 py-3 text-sm">{notice}</p>}
    <div className="overflow-hidden rounded-lg border border-border">
      <div className="flex flex-wrap items-center gap-2 p-3">
        <TableSearch label={text(locale, "Rechercher une proposition", "Search proposals")} value={query}
          onChange={value => { setQuery(value); setPage(1); setState(pending); }} />
        <Button className="ml-auto" variant="outline" onClick={event => { addButton.current = event.currentTarget; setPoi(false); setAdding(true); }}><Plus aria-hidden="true" />
          {text(locale, "Ajouter une localité", "Add a locality")}
        </Button>
        <Button onClick={event => { addButton.current = event.currentTarget; setPoi(true); setAdding(true); }}>
          <Plus aria-hidden="true" />{text(locale,"Ajouter un lieu","Add a point of interest")}
        </Button>
      </div>
      <Table aria-label={text(locale, "Contributions", "Contributions")}>
        <thead className="border-y border-border bg-muted/50">
          <tr>
            <TableHead>{text(locale, "Proposition", "Proposal")}</TableHead>
            <TableHead className="hidden md:table-cell">{text(locale, "Type", "Type")}</TableHead>
            <TableHead>{text(locale, "Statut", "Status")}</TableHead>
            <TableHead className="hidden lg:table-cell">{text(locale, "Reçue le", "Received")}</TableHead>
            <TableHead className="w-px"><span className="sr-only">{text(locale, "Action", "Action")}</span></TableHead>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {items.map(item => <tr key={item.id} className="hover:bg-muted/40">
            <TableCell className="wrap-anywhere font-medium">
              <div className="flex items-center gap-2">
                <ProposalPhotoStack id={item.id} slots={item.photoSlots} />
                <div className="min-w-0">{item.title}<span className="mt-1 block text-xs font-normal text-muted-foreground md:hidden">{proposalType(locale, item.type)}</span></div>
              </div>
            </TableCell>
            <TableCell className="hidden text-muted-foreground md:table-cell">{proposalType(locale, item.type)}</TableCell>
            <TableCell><span className={"inline-flex whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium " + statusTone[item.status]}>{titles[item.status]}</span></TableCell>
            <TableCell className="hidden whitespace-nowrap text-muted-foreground tabular-nums lg:table-cell">{date.format(new Date(item.createdAt))}</TableCell>
            <TableCell className="px-1 sm:px-4">
              <Button variant="ghost" className="min-h-10 min-w-10" aria-label={text(locale, "Ouvrir ", "Open ") + item.title}
                onClick={event => { opener.current = event.currentTarget; setSelected(item.id); }}>
                <span className="hidden sm:inline">{text(locale, "Ouvrir", "Open")}</span><ChevronRight aria-hidden="true" />
              </Button>
            </TableCell>
          </tr>)}
          {state.type !== "loaded" || !items.length ? <tr><td colSpan={5}>
            {state.type === "pending" ? <Loading locale={locale} /> : state.type === "failed" ? <LoadError locale={locale} retry={reload} />
              : <Empty className="p-7"><EmptyHeader>
                <EmptyTitle>{query.trim() ? text(locale, "Aucun résultat", "No results")
                  : filter === "resolved" ? text(locale, "Aucune proposition traitée", "No processed proposals")
                    : filter === "changes-requested" ? text(locale, "Aucune précision en attente", "No proposals awaiting details")
                      : text(locale, "Aucune proposition à examiner", "No proposals to review")}</EmptyTitle>
                {query.trim() && <EmptyDescription>{text(locale, "Essayez un autre mot ou effacez la recherche.", "Try another term or clear the search.")}</EmptyDescription>}
              </EmptyHeader>
              {query.trim() && <Button variant="outline" onClick={() => { setQuery(""); setPage(1); setState(pending); }}>
                {text(locale, "Effacer la recherche", "Clear search")}
              </Button>}</Empty>}
          </td></tr> : null}
        </tbody>
      </Table>
      {state.type === "loaded" && total > 0 && <TablePagination locale={locale} page={Math.min(page, lastPage)} pageSize={12}
        total={total} onPage={value => { setPage(value); setState(pending); }} />}
    </div>
    <StaffPanel open={adding} onOpenChange={open => { if (!savingDraft) setAdding(open); }} locale={locale}
      footer={<><Button variant="ghost" disabled={savingDraft} onClick={() => setAdding(false)}>{text(locale, "Annuler", "Cancel")}</Button>
        <Button type="submit" form="staff-new-place" disabled={savingDraft}>{savingDraft
          ? text(locale, "Enregistrement…", "Saving…") : text(locale, "Créer le brouillon", "Create draft")}</Button></>}
      title={poi ? text(locale,"Ajouter un lieu","Add a point of interest") : text(locale, "Ajouter une localité", "Add a locality")}
      description={poi ? text(locale,"Le brouillon sera soumis à la revue éditoriale.","The draft will be submitted for editorial review.") : text(locale, "La localité sera enregistrée comme brouillon.", "The locality will be saved as a draft.")}
      returnFocus={() => {
        if (draft.current) {
          const id = draft.current;
          draft.current = undefined;
          opener.current = addButton.current ?? undefined;
          setSelected(id);
          setFilter("pending"); setQuery(""); setPage(1);
          reload();
        } else addButton.current?.focus();
      }}>
      <StaffPlacePanel poi={poi} locale={locale} session={session} onExpired={onExpired} formId="staff-new-place" onBusy={setSavingDraft}
        onCreated={id => { draft.current = id; setAdding(false); }} />
    </StaffPanel>
    <Sheet open={Boolean(selected)} onOpenChange={open => { if (!open) setSelected(undefined); }}>
      <SheetContent side="right" closeLabel={text(locale, "Fermer", "Close")}
        onCloseAutoFocus={event => {
          event.preventDefault();
          (opener.current?.isConnected ? opener.current : heading.current)?.focus();
        }}
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:w-[min(38rem,100vw)] sm:max-w-none">
        <header className="shrink-0 px-5 py-4 pr-14">
          <SheetTitle className="text-base font-semibold">{text(locale, "Dossier de contribution", "Contribution details")}</SheetTitle>
          <SheetDescription className="sr-only">{text(locale, "Éléments de la proposition et décisions.", "Proposal evidence and decisions.")}</SheetDescription>
        </header>
        {selected && <Dossier key={selected} id={selected} locale={locale} session={session} onExpired={onExpired}
          onDecided={decision => {
            setFilter(decision === "request-changes" ? "changes-requested" : "resolved");
            setQuery("");
            setPage(1);
            setNotice(decision === "approve"
              ? text(locale, "Proposition approuvée. Elle est en attente de publication.", "Proposal approved. It is awaiting publication.")
              : decision === "reject" ? text(locale, "Proposition refusée.", "Proposal rejected.")
                : text(locale, "Demande de précisions enregistrée.", "Request for details saved."));
            setSelected(undefined);
            reload();
          }} />}
      </SheetContent>
    </Sheet>
  </>;
}

type SessionState = LoadState<Session> | { type: "anonymous" };
export function ModerationWorkspace({ locale, initialSession, cataloguePhotos }: { locale: Locale; initialSession?: Session; cataloguePhotos?: Record<string, PhotoThumbnail[]> }) {
  const [session, setSession] = useState<SessionState>(initialSession ? { type: "loaded", value: initialSession } : pending);
  const [section, setSection] = useState<Section>("queue");
  useEffect(() => {
    const current = new URLSearchParams(window.location.search).get("view");
    if (current === "pois" || current === "categories" || current === "catalog" || current === "access") setSection(current);
  }, []);
  const [version, setVersion] = useState(0);
  const [signOutError, setSignOutError] = useState(false);
  const expire = useCallback(() => {
    if (initialSession) window.location.assign(`/${locale}/admin/login`);
    else setSession({ type: "anonymous" });
  }, [initialSession, locale]);

  useEffect(() => {
    if (initialSession) return;
    const controller = new AbortController();
    getSession(controller.signal).then(
      value => { if (!controller.signal.aborted) setSession({ type: "loaded", value }); },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (isExpired(error)) expire();
        else setSession({ type: "failed" });
      },
    );
    return () => controller.abort();
  }, [version, expire, initialSession]);

  async function signOut() {
    if (session.type !== "loaded") return;
    setSignOutError(false);
    try { await endSession(session.value.csrfToken); expire(); }
    catch (error) { if (isExpired(error)) expire(); else setSignOutError(true); }
  }

  if (session.type === "anonymous") return <ModerationSignIn locale={locale} />;
  if (session.type === "pending") return <main className="mx-auto max-w-md px-5 py-12"><Loading locale={locale} /></main>;
  if (session.type === "failed") return <main className="mx-auto max-w-md px-5 py-12"><LoadError locale={locale} retry={() => {
    setSession(pending); setVersion(current => current + 1);
  }} /></main>;

  const roles = session.value.member.roles;
  const review = roles.some(role => role === "reviewer" || role === "publisher");
  const navigation: { key: Section; icon: typeof Inbox; label: string }[] = [];
  if (review) navigation.push(
    { key: "queue", icon: Inbox, label: text(locale, "Contributions", "Contributions") },
    { key:"pois",icon:MapPin,label:text(locale,"Lieux","Points of interest") },
    { key: "categories", icon: Tags, label: text(locale,"Catégories de lieux","Place categories") },
    { key: "catalog", icon: BookOpen, label: text(locale, "Catalogue", "Catalogue") },
  );
  if (roles.includes("access-admin")) navigation.push({ key: "access", icon: ShieldCheck, label: text(locale, "Accès", "Access") });
  const visible = navigation.find(item => item.key === section) ?? navigation[0];
  if (!visible) return <ModerationSignIn locale={locale} reason="denied" />;
  function select(key: Section) {
    const url = new URL(window.location.href);
    url.searchParams.set("view", key);
    window.history.replaceState(window.history.state, "", url);
    setSection(key);
  }

  function nav(mobile = false) {
    return <nav aria-label={text(locale, "Navigation du back-office", "Back office navigation")} className="grid gap-1">
      {navigation.map(({ key, icon: Icon, label }) => {
        const button = <Button variant="ghost" className="min-h-10 w-full justify-start gap-2.5 whitespace-normal text-left aria-[current=page]:bg-muted aria-[current=page]:font-semibold"
          aria-current={key === visible.key ? "page" : undefined} onClick={() => select(key)}>
          <Icon aria-hidden="true" />{label}
        </Button>;
        return mobile ? <SheetClose key={key} asChild>{button}</SheetClose> : <div key={key}>{button}</div>;
      })}
    </nav>;
  }
  let content: ReactNode;
  if (visible.key === "access") content = <StaffAccessPanel locale={locale} session={session.value} onExpired={expire} />;
  else if (visible.key === "pois") content = <StaffPois locale={locale} session={session.value} onExpired={expire} />;
  else if (visible.key === "categories") content = <Categories locale={locale} session={session.value} onExpired={expire} />;
  else if (visible.key === "catalog") content = <StaffCatalog locale={locale} session={session.value} onExpired={expire} photos={cataloguePhotos} />;
  else content = <Queue locale={locale} session={session.value} onExpired={expire} />;

  const other = locale === "fr" ? "en" : "fr";
  return (
    <div lang={locale} className="min-h-dvh md:grid md:grid-cols-[13rem_minmax(0,1fr)]">
      <a className="skip-link" href="#moderation-main">{text(locale, "Aller au contenu", "Skip to content")}</a>
      <aside className="sticky top-0 hidden h-dvh flex-col gap-5 border-r border-border bg-muted/25 px-3.5 py-4 md:flex">
        <a href={`/${locale}`} aria-label="242Places" className="mx-2 mt-1 inline-flex w-fit"><Brand /></a>
        {nav()}
      </aside>
      <div className="min-w-0">
        <header className="flex min-h-14 items-center justify-between gap-2 border-b border-border px-4 md:px-7">
          <div className="flex min-w-0 items-center gap-2">
            <Sheet>
              <SheetTrigger asChild><Button variant="ghost" size="icon" className="size-10 md:hidden"
                aria-label={text(locale, "Ouvrir le menu", "Open menu")}><PanelLeft aria-hidden="true" /></Button></SheetTrigger>
              <SheetContent side="left" className="max-w-64 p-4">
                <SheetTitle className="sr-only">242Places</SheetTitle>
                <SheetDescription className="sr-only">{text(locale, "Navigation du back-office", "Back office navigation")}</SheetDescription>
                <a href={`/${locale}`} aria-label="242Places" className="mb-6 inline-flex"><Brand /></a>
                {nav(true)}
              </SheetContent>
            </Sheet>
            <span className="truncate text-sm font-medium md:hidden">242Places</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <a href={`/${other}/admin`} hrefLang={other} className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-sm hover:bg-muted"
              aria-label={text(locale, "Passer en anglais", "Switch to French")}>
              <Globe2 aria-hidden="true" className="size-4" />{other.toUpperCase()}
            </a>
            <Button variant="ghost" size="icon" className="size-10" type="button" onClick={() => void signOut()}
              aria-label={text(locale, "Se déconnecter", "Sign out")}><LogOut aria-hidden="true" /></Button>
          </div>
        </header>
        <main id="moderation-main" className="mx-auto w-full max-w-6xl px-4 py-6 md:px-7 md:py-8">
          {signOutError && <p role="alert" className="mb-4 text-sm">
            {text(locale, "La déconnexion a échoué. Réessayez.", "Sign-out failed. Try again.")}
          </p>}
          {content}
        </main>
      </div>
    </div>
  );
}
