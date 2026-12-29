import { contributionLimits, type ContributionDraft, type ContributionPlace, type ContributionType } from "@/lib/contribution-request";
import { contributionTypeLabel, contributionTypes } from "@/lib/contribution-copy";
import { text, type Locale } from "@/lib/i18n";
import Link from "next/link";
import { pointFields } from "@/lib/poi-details";
import { PoiFields } from "./poi-details";
import { PoiCategory, type useCategories } from "./poi-category";
import { Checkbox } from "./ui/checkbox";
import { ContributionDate } from "./contribution-date";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { PlaceAutocomplete } from "./place-autocomplete";
import { Input } from "./ui/input";

export type EditableContribution = Omit<ContributionDraft, "place">;

const proposalId = "contribution";

export function ContributionFields({
  locale, categories, draft, update, query, placeLabel, titleLabel, onPlaceQuery, onPlaceSelect,
}: {
  locale: Locale;
  categories: ReturnType<typeof useCategories>;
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
        <label htmlFor={`${proposalId}-type`}>{text(locale, "Type de proposition", "Proposal type")}</label>
        <Select value={draft.type} onValueChange={(type) => update("type", type as ContributionType)}>
          <SelectTrigger id={`${proposalId}-type`} className="w-full min-h-11"><SelectValue /></SelectTrigger>
          <SelectContent>
            {contributionTypes.map((type) => (
              <SelectItem key={type} value={type}>{contributionTypeLabel(locale, type)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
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
      {draft.type !== "photos" && <>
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
      {draft.type === "new-poi" && <>
        <PoiCategory locale={locale} categories={categories} value={draft.category ?? ""} change={value=>{
          update("category", value);
          if (draft.details) update("details",{...draft.details,secondaryCategories:draft.details.secondaryCategories.filter(code=>code!==value)});
        }}/>
        <PoiFields locale={locale} fields={draft.details ?? pointFields()} change={value=>update("details",value)}
          category={draft.category} categories={categories}/>
      </>}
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
        {draft.type === "correction" && (
          <p className="text-sm text-muted-foreground">
            {text(locale, "Pour un doublon, indiquez le lien de l’autre fiche.", "For a duplicate, include a link to the other record.")}
          </p>
        )}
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
        <ContributionDate locale={locale} id={`${proposalId}-date`} value={draft.observationDate}
          onChange={(value) => update("observationDate", value)} />
        <p className="text-sm text-muted-foreground">
          {text(locale, "Indiquez la date à laquelle vous avez constaté le changement, si vous la connaissez.",
            "If you know it, enter the date you noticed the change.")}
        </p>
      </div>
      </>}
      <div className="contribution-permission">
        <Checkbox id="contribution-terms" checked={draft.permission} required
          onCheckedChange={(checked) => update("permission", checked === true)} />
        <label htmlFor="contribution-terms">
          {text(locale, "J’accepte les ", "I accept the ")}
          <Link className="contribution-link" href={`/${locale}/contribute/terms`} target="_blank" rel="noopener">
            {text(locale, "conditions de contribution", "contribution terms")}
          </Link>.
        </label>
      </div>
    </>
  );
}
