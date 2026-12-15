"use client";

import { useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { text, type Locale } from "@/lib/i18n";
import { contributionPhotoUrl, ModerationError, recordDecision, safeSourceUrl, setContributionPhotoRemoved, type Decision, type DecisionAction, type Proposal } from "./api";
import { actionLabels, comparisonLabel, statusLabels } from "./copy";

const decisionActions = ["request-changes", "reject", "approve"] as const;

function DecisionForm({ proposal, locale, csrfToken, onSaved, onConflict, onExpired }: {
  proposal: Proposal;
  locale: Locale;
  csrfToken: string;
  onSaved: () => void;
  onConflict: () => void;
  onExpired: () => void;
}) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const previousAttempt = useRef<Decision | null>(null);
  const actions = actionLabels(locale);

  async function submit(decision: DecisionAction) {
    if (saving || !reason.trim()) return;
    const previous = previousAttempt.current;
    const cleanReason = reason.trim();
    const requestId = previous?.decision === decision && previous.reason === cleanReason
      ? previous.requestId
      : crypto.randomUUID();
    const attempt = { decision, reason: cleanReason, revision: proposal.revision, requestId };
    previousAttempt.current = attempt;
    setSaving(true);
    setError(false);
    try {
      await recordDecision(proposal.id, attempt, csrfToken);
      onSaved();
    } catch (error) {
      if (error instanceof ModerationError && error.status === 409) onConflict();
      else if (error instanceof ModerationError && error.status === 401) onExpired();
      else setError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-lg border border-border p-4">
      <label className="block text-sm font-medium" htmlFor="moderation-reason">
        {text(locale, "Motif de la décision", "Reason for the decision")}
      </label>
      <textarea
        id="moderation-reason"
        className="mt-2 min-h-24 w-full rounded-md border border-input bg-background p-3 text-sm"
        maxLength={2000}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      {error && (
        <p className="mt-2 text-sm" role="alert">
          {text(locale, "La décision n’a pas été confirmée. Réessayez.", "The decision was not confirmed. Try again.")}
        </p>
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2" aria-busy={saving}>
        {decisionActions.map((action) => (
          <Button
            key={action}
            type="button"
            className="rounded-full"
            variant={action === "approve" ? "default" : "outline"}
            disabled={saving || !reason.trim()}
            onClick={() => void submit(action)}
          >
            {actions[action]}
          </Button>
        ))}
      </div>
    </div>
  );
}

function mapUrl(location: Proposal["location"]): string | undefined {
  if (!location) return;
  const { latitude, longitude } = location;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return;
  return "https://www.openstreetmap.org/?mlat=" + latitude + "&mlon=" + longitude +
    "#map=16/" + latitude + "/" + longitude;
}

export function ContributionDossier({ proposal, locale, csrfToken, onSaved, onConflict, onExpired }: {
  proposal: Proposal;
  locale: Locale;
  csrfToken: string;
  onSaved: () => void;
  onConflict: () => void;
  onExpired: () => void;
}) {
  const source = safeSourceUrl(proposal.source);
  const map = mapUrl(proposal.location);
  const license = proposal.sourceLicense || text(locale, "Licence à vérifier", "License to verify");
  const canReview = proposal.status === "pending" || proposal.status === "changes-requested";
  const actions = actionLabels(locale);
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "Africa/Brazzaville" });

  const [changingPhoto, setChangingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState(false);

  async function changePhoto(slot: number, removed: boolean) {
    setChangingPhoto(true);
    setPhotoError(false);
    try {
      await setContributionPhotoRemoved(proposal.id, slot, removed, proposal.revision, csrfToken);
      onSaved();
    } catch (error) {
      if (error instanceof ModerationError && error.status === 409) onConflict();
      else if (error instanceof ModerationError && error.status === 401) onExpired();
      else setPhotoError(true);
    } finally {
      setChangingPhoto(false);
    }
  }

  return (
    <article className="min-w-0 space-y-6">
      <div>
        <span className="inline-block rounded-full bg-muted px-3 py-1 text-xs font-medium">
          {statusLabels(locale)[proposal.status]}
        </span>
        <h2 className="mt-3 text-2xl font-semibold tracking-tight">{proposal.title}</h2>
        {proposal.parentLabel && <p className="mt-1 text-sm text-muted-foreground">{proposal.parentLabel}</p>}
      </div>
      {!!proposal.photos?.length && (
        <section className="space-y-3">
          <h3 className="text-lg font-semibold">{text(locale, "Photos proposées", "Proposed photos")}</h3>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {proposal.photos.map(({ slot, removed }) => (
              <li key={slot} className="space-y-2 rounded-md border border-border p-2">
                <a href={contributionPhotoUrl(proposal.id, slot)} target="_blank" rel="noopener">
                  <img className={`aspect-[4/3] w-full rounded-sm object-cover ${removed ? "opacity-50" : ""}`}
                    src={contributionPhotoUrl(proposal.id, slot)}
                    alt={text(locale, "Photo proposée", "Proposed photo") + " " + slot} />
                </a>
                {removed && <p className="text-sm">{text(locale, "Retirée", "Removed")}</p>}
                {canReview && <Button type="button" size="sm" variant="outline" disabled={changingPhoto}
                  onClick={() => void changePhoto(slot, !removed)}>
                  {removed ? text(locale, "Restaurer", "Restore") : text(locale, "Retirer", "Remove")}
                </Button>}
              </li>
            ))}
          </ul>
          {photoError && <p role="alert">{text(locale, "La modification de la photo a échoué.", "The photo could not be updated.")}</p>}
        </section>
      )}
      <div className="overflow-hidden rounded-lg border border-border">
        <table className="w-full table-fixed border-collapse text-left text-sm">
          <caption className="sr-only">{text(locale, "Comparaison des données", "Data comparison")}</caption>
          <thead className="bg-muted">
            <tr>
              <th className="w-1/4 p-3" scope="col">{text(locale, "Champ", "Field")}</th>
              <th className="p-3" scope="col">{text(locale, "Fiche actuelle", "Current record")}</th>
              <th className="p-3" scope="col">{text(locale, "Proposition", "Proposal")}</th>
            </tr>
          </thead>
          <tbody>
            {proposal.comparison.map(({ label, current, proposed }) => (
              <tr key={label} className="border-t border-border align-top">
                <th className="p-3 font-medium wrap-break-word" scope="row">{comparisonLabel(locale, label)}</th>
                <td className="p-3 wrap-break-word">{current ?? "—"}</td>
                <td className={current === proposed ? "p-3 wrap-break-word" : "bg-muted p-3 font-semibold wrap-break-word"}>
                  {proposed ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-4 border-y border-border py-4 text-sm sm:grid-cols-2">
        <section className="space-y-1">
          <h3 className="font-semibold">Source</h3>
          {source ? (
            <a className="flex w-fit items-center gap-1 underline wrap-anywhere" href={source} rel="noreferrer" target="_blank">
              {proposal.source} <ArrowUpRight aria-hidden="true" size={14} className="shrink-0" />
            </a>
          ) : <p className="wrap-anywhere">{proposal.source}</p>}
          <p className="text-muted-foreground">{license}</p>
        </section>
        {map && (
          <section className="space-y-1">
            <h3 className="font-semibold">{text(locale, "Localisation", "Location")}</h3>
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
      <details className="border-b border-border pb-4 text-sm">
        <summary className="cursor-pointer font-medium">
          {text(locale, "Historique de la proposition", "Proposal history")}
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
      </details>
      {canReview && (
        <DecisionForm
          key={proposal.id + "-" + proposal.revision}
          proposal={proposal}
          locale={locale}
          csrfToken={csrfToken}
          onSaved={onSaved}
          onConflict={onConflict}
          onExpired={onExpired}
        />
      )}
    </article>
  );
}
