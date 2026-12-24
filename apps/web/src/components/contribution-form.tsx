"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { label, text, type Locale } from "@/lib/i18n";
import {
  contributionPayload,
  nextSubmission,
  submitContribution,
  type ContributionPlace,
  type ContributionReceipt,
} from "@/lib/contribution-request";
import {
  contributionError,
  contributionTypeLabel,
} from "@/lib/contribution-copy";
import { encodeContributionPhoto } from "@/lib/contribution-request";
import { ContributionPhotos } from "./contribution-photos";
import { ContributionFields, type EditableContribution as Draft } from "./contribution-fields";
import { Button } from "./ui/button";

const initialDraft: Draft = {
  type: "correction",
  title: "",
  description: "",
  source: "",
  observationDate: "",
  permission: false,
};

function focusHeading(node: HTMLHeadingElement | null) {
  node?.focus();
}

function PlaceContext({ locale, place, isParent }: {
  locale: Locale;
  place?: ContributionPlace;
  isParent: boolean;
}) {
  const ancestors = place?.ancestors.filter((ancestor) => ancestor.resource !== "countries") ?? [];
  const ancestry = ancestors.map((ancestor, index) => {
    const sameName = ancestors.some((candidate, other) => other !== index && candidate.name === ancestor.name);
    return sameName
      ? `${ancestor.name} (${label(ancestor.resource, locale)})`
      : ancestor.name;
  });
  return (
    <aside className="contribution-context">
      <h2>{isParent ? text(locale, "Territoire de rattachement", "Parent territory") : text(locale, "Fiche actuelle", "Current place record")}</h2>
      {place ? (
        <>
          <div className="contribution-place-name">
            <h3>{place.name}</h3>
            <span className="kind-label" data-resource={place.resource}>
              {label(place.resource, locale)}
            </span>
          </div>
          {!!ancestry.length && <p>{ancestry.join(" › ")}</p>}
          <Link className="contribution-link" href={`/${locale}/places/${place.id}`}>
            {text(locale, "Voir la fiche", "View place")} <ArrowUpRight size={16} />
          </Link>
        </>
      ) : (
        <p>{text(locale, "Sélectionnez un lieu pour voir son rattachement.", "Select a place to see where it belongs.")}</p>
      )}
    </aside>
  );
}

function ProposalReceipt({ locale, receipt, hasPhotos }: {
  locale: Locale;
  receipt: ContributionReceipt;
  hasPhotos: boolean;
}) {
  return (
    <section className="contribution-context contribution-receipt" aria-labelledby="receipt-heading">
      <h2 id="receipt-heading" tabIndex={-1} ref={focusHeading}>
        {text(locale, "Proposition envoyée", "Proposal submitted")}
      </h2>
      <p>{text(locale, "Conservez ces deux valeurs pour suivre votre proposition. Gardez le code privé.", "Save these two values to track your proposal. Keep the code private.")}</p>
      {hasPhotos && <p>{text(locale, "Les photos seront traitées avant la revue. Vous pouvez vérifier le résultat dans le suivi.",
        "Your photos will be processed before review. You can check the result in proposal tracking.")}</p>}
      <dl>
        <dt>{text(locale, "Référence de la proposition", "Proposal reference")}</dt>
        <dd><code>{receipt.id}</code></dd>
        <dt>{text(locale, "Code privé", "Private code")}</dt>
        <dd><code>{receipt.trackingToken}</code></dd>
      </dl>
      <Button asChild className="rounded-full">
        <Link href={`/${locale}/contribute/status`}>{text(locale, "Suivre ma proposition", "Track my proposal")}</Link>
      </Button>
    </section>
  );
}

export function ContributionForm({ locale, initialPlace, initialType = "correction" }: {
  locale: Locale;
  initialPlace?: ContributionPlace;
  initialType?: "correction" | "new-place" | "photos";
}) {
  const [draft, setDraft] = useState(() => ({ ...initialDraft, type: initialType } as Draft));
  const [place, setPlace] = useState(initialPlace);
  const [query, setQuery] = useState(initialPlace?.name ?? "");
  const [photos, setPhotos] = useState<File[]>([]);
  const [photoPermission, setPhotoPermission] = useState(false);
  const [review, setReview] = useState(false);
  const [receipt, setReceipt] = useState<ContributionReceipt>();
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const attempt = useRef<ReturnType<typeof nextSubmission>>(undefined);
  const isParent = draft.type === "new-place";
  const photosOnly = draft.type === "photos";
  useEffect(() => {
    if (initialType === "correction" && initialPlace && window.location.hash === "#contribution-photos") {
      setDraft(current => ({ ...current, type: "photos" }));
    }
  }, [initialPlace, initialType]);
  const placeLabel = isParent
    ? text(locale, "Territoire de rattachement", "Parent territory")
    : text(locale, "Lieu concerné", "Place concerned");
  const titleLabel = draft.type === "correction"
    ? text(locale, "Correction proposée", "Proposed correction")
    : text(locale, "Intitulé de la proposition", "Proposal title");

  function update<Field extends keyof Draft>(field: Field, value: Draft[Field]) {
    setDraft((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitted) return;
    if (photosOnly && !photos.length) {
      setError(text(locale, "Ajoutez au moins une photo.", "Add at least one photo."));
      return;
    }
    const payload = contributionPayload({ ...draft, place });
    if (!payload) {
      setError(text(locale, "Sélectionnez un lieu dans les résultats et complétez les champs requis.", "Select a place from the results and complete the required fields."));
      return;
    }
    if (photos.length && !photoPermission) {
      setError(text(locale, "Confirmez que vous autorisez la publication de ces photos.", "Confirm that you allow publication of these photos."));
      return;
    }
    setError("");
    if (!review) {
      setReview(true);
      return;
    }
    setSubmitted(true);
    try {
      const request = nextSubmission(photos.length ? {
        ...payload, photoPermission: true, photos: await Promise.all(photos.map(encodeContributionPhoto)),
      } : payload, attempt.current);
      attempt.current = request;
      setReceipt(await submitContribution(request));
    } catch (problem) {
      setError(contributionError(locale, problem));
    } finally {
      setSubmitted(false);
    }
  }

  if (receipt) return <ProposalReceipt locale={locale} receipt={receipt} hasPhotos={photos.length > 0} />;

  return (
    <div className="contribution-grid">
      <form className="contribution-form" onSubmit={handleSubmit} noValidate={review}>
        {review ? (
          <>
            <h2 tabIndex={-1} ref={focusHeading}>{text(locale, "Vérifier la proposition", "Review the proposal")}</h2>
            <dl className="contribution-summary">
              <dt>{text(locale, "Type de proposition", "Proposal type")}</dt>
              <dd>{contributionTypeLabel(locale, draft.type)}</dd>
              <dt>{placeLabel}</dt>
              <dd>{place?.name}</dd>
              {!photosOnly && <>
              <dt>{titleLabel}</dt>
              <dd>{draft.title.trim()}</dd>
              <dt>{text(locale, "Précisions", "Details")}</dt>
              <dd>{draft.description.trim()}</dd>
              <dt>Source</dt>
              <dd>{draft.source.trim()}</dd>
              {draft.observationDate && <>
                <dt>{text(locale, "Date d’observation", "Observation date")}</dt>
                <dd>{draft.observationDate}</dd>
              </>}
              </>}
            </dl>
          </>
        ) : (
          <ContributionFields
            locale={locale}
            draft={draft}
            update={update}
            query={query}
            placeLabel={placeLabel}
            titleLabel={titleLabel}
            onPlaceQuery={(value) => {
              setQuery(value);
              setPlace(undefined);
            }}
            onPlaceSelect={(selected) => {
              setPlace(selected);
              setQuery(selected.name);
              setError("");
            }}
          />
        )}
        <ContributionPhotos locale={locale} files={photos} onChange={setPhotos}
          accepted={photoPermission} onAccept={setPhotoPermission} readOnly={review} />
        {error && <p className="contribution-error" role="alert">{error}</p>}
        <div className="contribution-actions">
          {review && (
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              disabled={submitted}
              onClick={() => {
                setError("");
                setReview(false);
              }}
            >
              {text(locale, "Modifier", "Edit")}
            </Button>
          )}
          <Button type="submit" size="lg" disabled={submitted} className="rounded-full">
            {review
              ? submitted
                ? text(locale, "Envoi…", "Sending…")
                : text(locale, "Envoyer la proposition", "Submit proposal")
              : text(locale, "Continuer", "Continue")}
          </Button>
          {!review && <p>{text(locale, "Suivi privé après l’envoi.", "Private tracking after submission.")}</p>}
        </div>
      </form>
      <PlaceContext locale={locale} place={place} isParent={isParent} />
    </div>
  );
}
