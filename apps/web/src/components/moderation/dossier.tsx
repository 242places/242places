"use client";

import { useRef, useState } from "react";
import { focusOverlayHeading } from "@/components/ui/overlay-focus";
import * as Dialog from "@radix-ui/react-dialog";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { ArrowUpRight, ChevronDown, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { text, type Locale } from "@/lib/i18n";
import { contributionPhotoUrl, ModerationError, recordDecision, safeSourceUrl, setContributionPhotoRemoved, type Decision, type DecisionAction, type Proposal } from "./api";
import { useCategories } from "../poi-category";
import { localityKinds } from "./locality-kinds";
import { actionLabels, comparisonLabel, statusLabels, statusTone } from "./copy";

const menuItem = "flex min-h-10 cursor-default items-center rounded-md px-3 text-sm outline-none data-[highlighted]:bg-muted";
const menuContent = "z-50 min-w-48 rounded-lg border border-border bg-background p-1 shadow-md";

function DecisionForm({ proposal, locale, csrfToken, onSaved, onConflict, onExpired }: {
  proposal: Proposal;
  locale: Locale;
  csrfToken: string;
  onSaved: (decision: DecisionAction) => void;
  onConflict: () => void;
  onExpired: () => void;
}) {
  const [action, setAction] = useState<DecisionAction>();
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<false | 'category' | 'failed'>(false);
  const previousAttempt = useRef<Decision | null>(null);
  const actions = actionLabels(locale);
  const canApprove = !proposal.photoStatus &&
    (proposal.type !== "photos" || proposal.photos?.some(photo => !photo.removed));

  async function submit() {
    if (saving || !action || (action!=="approve" && !reason.trim())) return;
    const previous = previousAttempt.current;
    const cleanReason = action==="approve"?"":reason.trim();
    const requestId = previous?.decision === action && previous.reason === cleanReason
      ? previous.requestId : crypto.randomUUID();
    const attempt = { decision: action, reason: cleanReason, revision: proposal.revision, requestId };
    previousAttempt.current = attempt;
    setSaving(true);
    setError(false);
    try {
      await recordDecision(proposal.id, attempt, csrfToken);
      onSaved(action);
    } catch (error) {
      if (error instanceof ModerationError && error.code === "POI_CATEGORY_MISSING") setError("category");
      else if (error instanceof ModerationError && error.status === 409) onConflict();
      else if (error instanceof ModerationError && error.status === 401) onExpired();
      else setError("failed");
    } finally {
      setSaving(false);
    }
  }

  return <div className="flex flex-wrap items-center justify-end gap-2">
    {proposal.ownSubmission?<p className="text-sm">{text(locale,"En attente d’un autre relecteur.","Awaiting another reviewer.")}</p>:
      <Button disabled={!canApprove} onClick={() => setAction("approve")}>{actions.approve}</Button>}
    <Menu.Root modal={false}>
      <Menu.Trigger asChild><Button variant="outline">
        {text(locale, "Autres décisions", "Other decisions")} <ChevronDown aria-hidden="true" />
      </Button></Menu.Trigger>
      <Menu.Content align="end" sideOffset={6} className={menuContent}>
        <Menu.Item className={menuItem} onSelect={() => setAction("request-changes")}>{actions["request-changes"]}</Menu.Item>
        <Menu.Item className={menuItem} onSelect={() => setAction("reject")}>{actions.reject}</Menu.Item>
      </Menu.Content>
    </Menu.Root>
    <Dialog.Root open={Boolean(action)} onOpenChange={open => {
      if (!open && !saving) { setAction(undefined); setReason(""); setError(false); }
    }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55" />
        <Dialog.Content onOpenAutoFocus={focusOverlayHeading} className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-background p-6 shadow-xl">
          <Dialog.Title data-overlay-heading="" className="pr-8 text-lg font-semibold">{action && actions[action]}</Dialog.Title>
          <Dialog.Description className="mb-4 mt-1 text-sm text-muted-foreground">
            {action === "approve" ? text(locale, "La publication se fait séparément.",
              "The proposal will be approved and remain unpublished.")
              : action === "reject" ? text(locale, "Le refus supprime les photos proposées de ce dossier.",
                "Declining removes the proposed photos from this submission.")
                : text(locale, "Le motif sera conservé dans la décision de ce dossier.", "The reason will be kept with this decision.")}
          </Dialog.Description>
          <Dialog.Close asChild><Button variant="outline" size="icon" className="absolute right-3 top-3"
            disabled={saving} aria-label={text(locale, "Fermer", "Close")}><X aria-hidden="true" /></Button></Dialog.Close>
          <form onSubmit={event => { event.preventDefault(); void submit(); }}>
            {action!=="approve" && <><label className="block text-sm font-medium" htmlFor="moderation-reason">
              {text(locale, "Motif de la décision", "Reason for the decision")}
            </label>
            <textarea id="moderation-reason" required maxLength={1000}
              className="mt-2 min-h-24 w-full rounded-md border border-input bg-background p-3 text-sm"
              value={reason} onChange={event => setReason(event.target.value)} /></>}
            {error && <p className="mt-2 text-sm" role="alert">
              {error === "category" ? text(locale, "Une catégorie proposée n’existe plus. Vérifiez les catégories du lieu.", "A proposed category no longer exists. Check the place categories.")
                : text(locale, "La décision n’a pas été confirmée. Réessayez.", "The decision was not confirmed. Try again.")}
            </p>}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Dialog.Close asChild><Button type="button" variant="outline" disabled={saving}>{text(locale, "Annuler", "Cancel")}</Button></Dialog.Close>
              <Button type="submit" variant={action === "reject" ? "destructive" : "default"} disabled={saving || (action!=="approve" && !reason.trim())}>
                {saving ? text(locale, "Enregistrement…", "Saving…") : text(locale, "Confirmer la décision", "Confirm decision")}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </div>;
}

function mapUrl(location: Proposal["location"]): string | undefined {
  if (!location) return;
  const { latitude, longitude } = location;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return;
  return "https://www.openstreetmap.org/?mlat=" + latitude + "&mlon=" + longitude +
    "#map=16/" + latitude + "/" + longitude;
}

export function ContributionDossier({ proposal, locale, csrfToken, onSaved, onPhotoSaved, onConflict, onExpired }: {
  proposal: Proposal;
  locale: Locale;
  csrfToken: string;
  onSaved: (decision: DecisionAction) => void;
  onPhotoSaved: () => void;
  onConflict: () => void;
  onExpired: () => void;
}) {
  const source = safeSourceUrl(proposal.source);
  const map = mapUrl(proposal.location);
  const license = proposal.sourceLicense || text(locale, "Licence à vérifier", "License to verify");
  const canReview = proposal.status === "pending" || proposal.status === "changes-requested";
  const actions = actionLabels(locale);
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "Africa/Brazzaville" });

  const categories = useCategories(locale,true,Boolean(proposal.category));
  const [changingPhoto, setChangingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState(false);

  async function changePhoto(slot: number, removed: boolean) {
    setChangingPhoto(true);
    setPhotoError(false);
    try {
      await setContributionPhotoRemoved(proposal.id, slot, removed, proposal.revision, csrfToken);
      onPhotoSaved();
    } catch (error) {
      if (error instanceof ModerationError && error.status === 409) onConflict();
      else if (error instanceof ModerationError && error.status === 401) onExpired();
      else setPhotoError(true);
    } finally {
      setChangingPhoto(false);
    }
  }

  return (
    <article className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="staff-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6">
      <div className="mx-auto max-w-lg space-y-5">
      <div>
        <span className={"inline-block rounded-full px-3 py-1 text-xs font-medium " + statusTone[proposal.status]}>
          {statusLabels(locale)[proposal.status]}
        </span>
        <h1 className="mt-3 text-balance text-lg font-semibold tracking-tight">{proposal.title}</h1>
        {proposal.category && <p className="mt-2 text-sm text-muted-foreground">
          {[proposal.category,...(proposal.secondaryCategories ?? [])].map(code=>categories.find(row=>row[0]===code)?.[locale==="fr"?1:2] ?? code).join(" · ")}
          {proposal.baseRevision && text(locale, " · Révision ", " · Revision ") + proposal.baseRevision}
        </p>}
        {proposal.placeKind && proposal.placeKind in localityKinds && <p className="mt-2 text-sm text-muted-foreground">
          {localityKinds[proposal.placeKind as keyof typeof localityKinds][locale === "fr" ? 0 : 1]}
        </p>}
        {proposal.parentLabel && <p className="mt-1 text-sm text-muted-foreground">{proposal.parentLabel}</p>}
      </div>
      {proposal.photoStatus === "processing" && <div className="space-y-2 text-sm" role="status">
        <p>{text(locale, "Les photos sont en cours de traitement.", "The photos are being processed.")}</p>
        <Button type="button" size="sm" variant="outline" onClick={onPhotoSaved}>{text(locale, "Actualiser", "Refresh")}</Button>
      </div>}
      {proposal.photoStatus === "failed" && <p className="text-sm" role="alert">
        {text(locale, "Le traitement des photos a échoué. Les fichiers d’origine ont été supprimés.",
          "Photo processing failed. The original files were removed.")}
      </p>}
      {canReview && proposal.type === "photos" && !proposal.photoStatus &&
        !proposal.photos?.some(photo => !photo.removed) && <p className="text-sm" role="status">
          {text(locale, "Réintégrez au moins une photo pour approuver cette proposition.",
            "Restore at least one photo before approving this submission.")}
        </p>}
      {!!proposal.removedPhotoIds?.length && <section className="space-y-2">
        <h2 className="text-sm font-semibold">
          {text(locale, "Photos publiées à retirer", "Published photos to remove")} · {proposal.removedPhotoIds.length}
        </h2>
        {!!proposal.removedPhotos?.length && <ul className="grid grid-cols-3 gap-2">
          {proposal.removedPhotos.map(({ id, src }, index) => <li key={id}>
            <a href={src} target="_blank" rel="noopener" className="staff-current-photo rounded-md bg-muted"
              aria-label={text(locale, "Afficher la photo ", "View photo ") + (index + 1)}>
              <img src={src} alt="" />
            </a>
          </li>)}
        </ul>}
      </section>}
      {!!proposal.photos?.length && (
        <section className="space-y-3">
          <h3 className="text-lg font-semibold">{text(locale, "Photos proposées", "Proposed photos")}</h3>
          <ul className={proposal.photos.length === 1 ? "grid max-w-sm gap-3" : "grid grid-cols-2 gap-3 sm:grid-cols-3"}>
            {proposal.photos.map(({ slot, removed }) => (
              <li key={slot} className="relative min-w-0 space-y-1">
                <a href={contributionPhotoUrl(proposal.id, slot)} target="_blank" rel="noopener">
                  <img className={`aspect-[4/3] w-full rounded-md object-cover ${removed ? "opacity-50" : ""}`}
                    src={contributionPhotoUrl(proposal.id, slot)}
                    alt={text(locale, "Photo proposée", "Proposed photo") + " " + slot} />
                </a>
                {removed && <p className="text-sm">{text(locale, "Retirée", "Removed")}</p>}
                {canReview && <Button type="button" variant="outline" size="icon" className="absolute right-2 top-2 z-10 size-10 rounded-full"
                  disabled={changingPhoto} onClick={() => void changePhoto(slot, !removed)}
                  title={removed ? text(locale, "Réintégrer la photo", "Include photo again")
                    : text(locale, "Retirer cette photo de la proposition", "Remove this photo from the proposal")}
                  aria-label={text(locale, removed ? "Réintégrer la photo " : "Retirer la photo ",
                    removed ? "Restore photo " : "Remove photo ") + slot}>
                  {removed ? <RotateCcw aria-hidden="true" /> : <X aria-hidden="true" />}
                </Button>}
              </li>
            ))}
          </ul>
          {photoError && <p role="alert">{text(locale, "La modification de la photo a échoué.", "The photo could not be updated.")}</p>}
        </section>
      )}
      {proposal.comparison.length > 0 && <dl className="space-y-4 text-sm" aria-label={text(locale, "Modifications proposées", "Proposed changes")}>
        {proposal.comparison.map(({ label, current, proposed }) => (
          <div key={label} className="space-y-1">
            <dt className="font-semibold">{comparisonLabel(locale, label)}</dt>
            {current && current !== proposed && <dd className="text-muted-foreground">{text(locale, "Actuellement", "Current")}: {current}</dd>}
            <dd className="wrap-anywhere">{proposed ?? "—"}</dd>
          </div>
        ))}
      </dl>}
      <div className="space-y-4 text-sm">
        {proposal.type !== "photos" && <section className="space-y-1">
          <h3 className="font-semibold">Source</h3>
          {source ? (
            <a className="flex w-fit items-center gap-1 underline wrap-anywhere" href={source} rel="noreferrer" target="_blank">
              {proposal.source} <ArrowUpRight aria-hidden="true" size={14} className="shrink-0" />
            </a>
          ) : <p className="wrap-anywhere">{proposal.source==="staff-entry:no-external-source"?text(locale,"Saisie interne sans source externe","Staff entry without external source"):proposal.source}</p>}
          <p className="text-muted-foreground">{license}</p>
        </section>}
        {proposal.observationDate && <p>{text(locale,"Date d’observation","Observation date")} · {proposal.observationDate}</p>}
        {proposal.address && <p className="wrap-anywhere">{text(locale,"Adresse","Address")} · {proposal.address}</p>}
        {map && proposal.location && (
          <section className="space-y-1">
            <h3 className="font-semibold">{text(locale, "Localisation", "Location")}</h3>
            <p>{proposal.location.latitude}, {proposal.location.longitude}
              {proposal.location.role && " · "+(proposal.location.role==="entrance"?text(locale,"Entrée","Entrance"):"Centre")}</p>
            <a className="underline" href={map} rel="noreferrer" target="_blank">
              {text(locale, "Voir sur OpenStreetMap", "View on OpenStreetMap")}
            </a>
          </section>
        )}
        {proposal.description && (
          <section className="space-y-1 sm:col-span-2">
            <h3 className="font-semibold">{text(locale, "Explication", "Explanation")}</h3>
            <p className="whitespace-pre-wrap wrap-anywhere">{proposal.description}</p>
          </section>
        )}
        {Boolean(proposal.duplicates?.length) && (
          <section className="space-y-1 sm:col-span-2">
            <h3 className="font-semibold">{text(locale, "Doublons possibles", "Possible duplicates")}</h3>
            <ul className="list-disc pl-5">
              {proposal.duplicates?.map(({ id, label }) => <li key={id}>{label}</li>)}
            </ul>
          </section>
        )}
      </div>
      {proposal.history.length > 0 && <details className="pb-4 text-sm">
        <summary className="cursor-pointer font-medium">
          {text(locale, "Décisions précédentes", "Previous decisions")}
        </summary>
        {proposal.history.length ? (
          <ol className="mt-3 space-y-3">
            {proposal.history.map(({ decision, reason, createdAt }, index) => (
              <li key={createdAt + "-" + index}>
                <span className="font-medium">{actions[decision]}</span>{" · "}
                <time dateTime={createdAt}>{dateFormat.format(new Date(createdAt))}</time>
                <p className="mt-1 text-muted-foreground wrap-anywhere">{reason}</p>
              </li>
            ))}
          </ol>
        ) : <p className="mt-3 text-muted-foreground">{text(locale, "Aucune décision.", "No decisions yet.")}</p>}
      </details>}
      </div>
      </div>
      {canReview && (
        <footer className="shrink-0 bg-muted/40 px-5 py-3">
        <DecisionForm
          key={proposal.id + "-" + proposal.revision}
          proposal={proposal}
          locale={locale}
          csrfToken={csrfToken}
          onSaved={onSaved}
          onConflict={onConflict}
          onExpired={onExpired}
        />
        </footer>
      )}
    </article>
  );
}
