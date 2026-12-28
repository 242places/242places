"use client";

import { useRef, useState, type FormEvent } from "react";
import { RotateCcw, X } from "lucide-react";
import { useCategories } from "../poi-category";
import { ContributionPhotos } from "@/components/contribution-photos";
import { PlaceAutocomplete } from "@/components/place-autocomplete";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { localityKinds } from "./locality-kinds";
import { Input } from "@/components/ui/input";
import { contributionLimits, encodeContributionPhoto } from "@/lib/contribution-request";
import { text, type Locale } from "@/lib/i18n";
import type { PhotoThumbnail } from "@/lib/place-photo";
import type { Session } from "./api";

import { poiDetails, pointFields, type PoiDetails } from "@/lib/poi-details";
import { gpsError, PoiFields } from "../poi-details";
import { ContributionDate } from "../contribution-date";

export function resetReviewFilters() {
  // A newly submitted draft belongs to the pending queue, even after reviewing another record.
  const url = new URL(window.location.href);
  for (const key of ["review","rq","rp"]) url.searchParams.delete(key);
  window.history.replaceState(window.history.state,"",url);
}

export type PoiRecord = PoiDetails & {
  id:string; name:string; revision:number; parentId:string; parent:string;
  photos?: {id:string;slot:number}[];
  category:string; source:string; description:string; observationDate?:string;
};

export function StaffPlacePanel({ record, locale, session, onExpired, onCreated, formId, onBusy, existing, poi = false, parent }: {
  locale: Locale;
  session: Session;
  onExpired: () => void;
  onCreated: (id: string) => void;
  formId?: string;
  onBusy?: (busy: boolean) => void;
  poi?: boolean;
  record?: PoiRecord;
  parent?: { id: string; name: string };
  existing?: { id: string; name: string; source: string | null; photos?: PhotoThumbnail[] };
}) {
  const [photos, setPhotos] = useState<File[]>([]);
  const [markedPhotos, setMarkedPhotos] = useState<string[]>([]);
  const [photoPermission, setPhotoPermission] = useState(false);
  const [kind, setKind] = useState<string>("neighborhood");
  const categories = useCategories(locale,true,poi);
  const [filter,setFilter] = useState("");
  const [category, setCategory] = useState(record?.category ?? "");
  const [fields,setFields] = useState(()=>pointFields(record));
  const [observationDate,setObservationDate] = useState(record?.observationDate ?? "");
  const [parentName, setParentName] = useState(record?.parent ?? parent?.name ?? "");
  const [parentId, setParentId] = useState(record?.parentId ?? parent?.id ?? "");
  const [status, setStatus] = useState<"ready" | "saving">("ready");
  const [error, setError] = useState("");
  const attempt = useRef<{ payload: string; id: string } | undefined>(undefined);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "saving") return;
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const description = String(form.get("description") ?? "").trim();
    const source = String(form.get("source") ?? "").trim();
    const details = poiDetails(fields);
    if (poi && !details) { setError(gpsError(locale)); return; }
    if (poi && !category) {
      setError(text(locale,"Choisissez une catégorie pour ce lieu.","Choose a category for this place."));
      return;
    }
    if ((!existing && !parentId) || !title || !description || !source) {
      setError(text(locale, "Choisis un territoire dans les résultats et complète les autres champs.",
        "Choose a territory from the results and complete the other fields."));
      return;
    }
    if (photos.length && !photoPermission) {
      setError(text(locale, "Confirmez l’autorisation de publier les photos.", "Confirm permission to publish the photos."));
      return;
    }
    setError("");
    setStatus("saving");
    onBusy?.(true);
    try {
      const input = {
        ...(existing ? { placeId: existing.id } : poi ? { parentId, category, ...details, ...(observationDate ? {observationDate} : {}),
          ...(record ? {type:"edit-poi",poiId:record.id,baseRevision:record.revision} : {type:"new-poi"}) } : { parentId, placeKind: kind }),
        title, description, source,
        ...(markedPhotos.length ? { removedPhotoIds: [...markedPhotos].sort() } : {}),
        ...(photos.length ? { photos: await Promise.all(photos.map(encodeContributionPhoto)), photoPermission: true } : {}),
      };
      const payload = JSON.stringify(input);
      if (attempt.current?.payload !== payload) attempt.current = { payload, id: crypto.randomUUID() };
      const response = await fetch("/staff/places/drafts", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "x-242places-csrf": session.csrfToken },
        body: JSON.stringify({ ...input, requestId: attempt.current.id }),
      });
      if (response.status === 401) {
        onExpired();
        return;
      }
      if (response.status === 409) {
        attempt.current = undefined;
        setError(text(locale, "Cette tentative correspond déjà à un autre brouillon. Réessaie pour créer un nouveau dossier.",
          "This submission already belongs to another draft. Try again to create a new draft."));
        return;
      }
      if (!response.ok) throw new Error("Could not save the draft");
      const body = await response.json() as { id?: unknown };
      if (typeof body.id !== "string" || !body.id) throw new Error("Invalid draft response");
      resetReviewFilters();
      onCreated(body.id);
    } catch {
      setError(text(locale, "Le brouillon n’a pas pu être enregistré. Tes champs sont conservés.",
        "The draft could not be saved. Your fields are still here."));
    } finally {
      setStatus("ready");
      onBusy?.(false);
    }
  }

  return (
    <section className="min-w-0">
      <form id={formId} onSubmit={(event) => void submit(event)} className="space-y-4">
        <fieldset disabled={status === "saving"} className="min-w-0 space-y-5">
          <div className="grid gap-2">
            <label htmlFor="staff-place-title" className="text-sm font-medium">{poi ? text(locale,"Nom du lieu","Place name") : text(locale, "Nom de la localité", "Locality name")}</label>
            <Input id="staff-place-title" name="title" defaultValue={record?.name ?? existing?.name} required maxLength={contributionLimits.title} className="h-10" />
          </div>
          {!existing && <>
          {poi ? <div className="grid gap-2">
            <label htmlFor="staff-poi-category" className="text-sm font-medium">{text(locale,"Catégorie du lieu","Place category")}</label>
            {categories.length > 12 && <Input type="search" aria-label={text(locale,"Filtrer les catégories","Filter categories")}
              placeholder={text(locale,"Rechercher une catégorie","Search categories")} value={filter}
              onChange={event => setFilter(event.target.value)} />}
            <Select value={category} onValueChange={value=>{
              setCategory(value);
              setFields({...fields,secondaryCategories:fields.secondaryCategories.filter(code=>code!==value)});
            }}>
              <SelectTrigger id="staff-poi-category" className="min-h-10 w-full">
                <SelectValue placeholder={text(locale,"Choisir une catégorie","Choose a category")} />
              </SelectTrigger>
              <SelectContent>
                {categories.filter(row => row[0] === category || row.join(" ").toLowerCase().includes(filter.trim().toLowerCase())).map(([code,fr,en]) => <SelectItem key={code} value={code}>{text(locale,fr,en)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div> : <div className="grid gap-2">
            <label htmlFor="staff-place-kind" className="text-sm font-medium">{text(locale, "Type de localité", "Locality type")}</label>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger id="staff-place-kind" className="min-h-10 w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(localityKinds).filter(([key]) => key !== "country").map(([key, name]) => (
                  <SelectItem key={key} value={key}>{name[locale === "fr" ? 0 : 1]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>}
          <div className="contribution-field">
            <label htmlFor="staff-place-parent" className="text-sm font-medium">
              {text(locale, "Territoire de rattachement", "Parent territory")}
            </label>
            <PlaceAutocomplete locale={locale} resource="" inputId="staff-place-parent" selectionMode="choose"
              value={parentName} onChange={(value) => { setParentName(value); setParentId(""); }}
              onSelect={(id, place) => {
                if (poi && ["countries","departments"].includes(place.resource)) {
                  setParentId("");
                  setError(text(locale,"Choisissez une commune, un arrondissement ou une localité plus précise.",
                    "Choose a commune, arrondissement or more specific locality."));
                  return;
                }
                setError("");
                setParentId(id);
                setParentName(place.name);
              }} />
            {poi && <p className="text-xs text-muted-foreground">{text(locale,
              "Sélectionnez la localité la plus précise connue. Le quartier est facultatif.",
              "Select the most specific known locality. A neighborhood is optional.")}</p>}
          </div>
          </>}
          {poi && <PoiFields locale={locale} fields={fields} change={setFields} category={category} categories={categories} />}
          <div className="grid gap-2">
            <label htmlFor="staff-place-description" className="text-sm font-medium">Description</label>
            <textarea id="staff-place-description" name="description" defaultValue={record?.description} required rows={3}
              maxLength={contributionLimits.description}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" />
          </div>
          <div className="grid gap-2">
            <label htmlFor="staff-place-source" className="text-sm font-medium">Source</label>
            <Input id="staff-place-source" name="source" defaultValue={record?.source ?? existing?.source?.slice(0, contributionLimits.source) ?? ""} required maxLength={contributionLimits.source} className="h-10"
              placeholder={text(locale, "Lien ou référence", "Link or reference")} />
          </div>
          {poi && <div className="grid gap-2">
            <label htmlFor="staff-observed" className="text-sm font-medium">{text(locale,"Date d’observation","Observation date")}</label>
            <ContributionDate id="staff-observed" locale={locale} value={observationDate} onChange={setObservationDate}/>
          </div>}
          {existing && <section className="space-y-2">
            <h3 className="text-sm font-medium">{text(locale, "Photos déjà publiées", "Published photos")}</h3>
            {existing.photos?.length ? <>
              <p className="text-xs text-muted-foreground">{text(locale,
                "Les retraits sont enregistrés à l’envoi et appliqués après approbation et publication.",
                "Removals are recorded on submission and applied after approval and publication.")}</p>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {existing.photos.map(({ id, src }, index) => {
                  const marked = markedPhotos.includes(id);
                  return <li key={id} className="relative">
                    <a href={src} target="_blank" rel="noopener" className={"staff-current-photo rounded-md bg-muted" + (marked ? " opacity-45" : "")}
                      aria-label={text(locale, "Voir la photo publiée ", "View published photo ") + (index + 1)}>
                      <img src={src} alt="" />
                    </a>
                    <Button type="button" size="icon" variant="outline" className="absolute right-1 top-1 size-8"
                      aria-label={text(locale, marked ? "Conserver la photo " : "Marquer la photo ", marked ? "Keep photo " : "Mark photo ") +
                        (index + 1) + (marked ? "" : text(locale, " à retirer", " for removal"))}
                      onClick={() => setMarkedPhotos(current => marked ? current.filter(value => value !== id) : [...current, id])}>
                      {marked ? <RotateCcw aria-hidden="true" /> : <X aria-hidden="true" />}
                    </Button>
                    {marked && <span className="absolute bottom-1 left-1 rounded bg-background px-1.5 py-0.5 text-xs">
                      {text(locale, "À retirer", "Marked for removal")}
                    </span>}
                  </li>;
                })}
              </ul>
            </> : <p className="text-sm">{text(locale, "Aucune photo publiée pour cette fiche.", "No photos are published for this record.")}</p>}
          </section>}
          <ContributionPhotos locale={locale} files={photos} onChange={setPhotos} accepted={photoPermission}
            onAccept={setPhotoPermission} readOnly={false} />
        </fieldset>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!formId && <div className="flex justify-end">
          <Button type="submit" className="min-h-10" disabled={status === "saving"}>
            {status === "saving" ? text(locale, "Enregistrement…", "Saving…") : existing || record
              ? text(locale, "Soumettre la modification", "Submit changes") : text(locale, "Créer le brouillon", "Create draft")}
          </Button>
        </div>}
      </form>
    </section>
  );
}
