import { contributionLimits, type ContributionDraft, type ContributionPlace, type ContributionType } from "@/lib/contribution-request";
import { contributionTypeLabel, contributionTypes } from "@/lib/contribution-copy";
import { text, type Locale } from "@/lib/i18n";
import { PlaceAutocomplete } from "./place-autocomplete";
import { Input } from "./ui/input";

export type EditableContribution = Omit<ContributionDraft, "place">;

const proposalId = "contribution";

export function ContributionFields({
  locale, draft, update, query, placeLabel, titleLabel, onPlaceQuery, onPlaceSelect,
}: {
  locale: Locale;
  draft: EditableContribution;
  update: <Field extends keyof EditableContribution>(field: Field, value: EditableContribution[Field]) => void;
  query: string;
  placeLabel: string;
  titleLabel: string;
  onPlaceQuery: (query: string) => void;
  onPlaceSelect: (place: ContributionPlace) => void;
}) {
  return (
    <>
      <div className="contribution-field">
        <label htmlFor={`${proposalId}-place`}>{placeLabel}</label>
        <PlaceAutocomplete
          locale={locale}
          inputId={`${proposalId}-place`}
          selectionMode="choose"
          resource=""
          value={query}
          onChange={onPlaceQuery}
          onSelect={(_id, selected) => onPlaceSelect(selected)}
        />
      </div>
      <div className="contribution-field">
        <label htmlFor={`${proposalId}-type`}>{text(locale, "Type de proposition", "Proposal type")}</label>
        <select
          id={`${proposalId}-type`}
          value={draft.type}
          onChange={(event) => update("type", event.target.value as ContributionType)}
        >
          {contributionTypes.map((type) => (
            <option key={type} value={type}>{contributionTypeLabel(locale, type)}</option>
          ))}
        </select>
      </div>
      <div className="contribution-field">
        <label htmlFor={`${proposalId}-title`}>{titleLabel}</label>
        <Input
          id={`${proposalId}-title`}
          required
          maxLength={contributionLimits.title}
          value={draft.title}
          onChange={(event) => update("title", event.target.value)}
        />
      </div>
      <div className="contribution-field">
        <label htmlFor={`${proposalId}-source`}>Source</label>
        <Input
          id={`${proposalId}-source`}
          required
          placeholder={text(locale, "Lien ou référence", "Link or reference")}
          maxLength={contributionLimits.source}
          value={draft.source}
          onChange={(event) => update("source", event.target.value)}
        />
      </div>
      <div className="contribution-field">
        <label htmlFor={`${proposalId}-details`}>{text(locale, "Précisions", "Details")}</label>
        <textarea
          id={`${proposalId}-details`}
          required
          rows={4}
          maxLength={contributionLimits.description}
          value={draft.description}
          onChange={(event) => update("description", event.target.value)}
        />
      </div>
      <div className="contribution-field">
        <label htmlFor={`${proposalId}-date`}>
          {text(locale, "Date d’observation (facultatif)", "Observation date (optional)")}
        </label>
        <Input
          id={`${proposalId}-date`}
          type="date"
          value={draft.observationDate}
          onChange={(event) => update("observationDate", event.target.value)}
        />
      </div>
      <label className="contribution-permission">
        <input
          type="checkbox"
          aria-describedby="contribution-permission-note"
          required
          checked={draft.permission}
          onChange={(event) => update("permission", event.target.checked)}
        />
        {text(locale, "J’ai le droit de partager ces faits et j’accepte que mes apports originaux retenus soient publiés sous CC0 1.0.", "I have the right to share these facts and agree that my accepted original contributions are published under CC0 1.0.")}
      </label>
      <p id="contribution-permission-note" className="contribution-note">
        {text(locale, "Les documents de tiers conservent leurs conditions de réutilisation.", "Third-party documents retain their original reuse terms.")}
      </p>
    </>
  );
}
