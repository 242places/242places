"use client";

import { useRef, useState, type FormEvent } from "react";
import { ContributionPhotos } from "@/components/contribution-photos";
import { PlaceAutocomplete } from "@/components/place-autocomplete";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { localityKinds } from "./locality-kinds";
import { Input } from "@/components/ui/input";
import { contributionLimits, encodeContributionPhoto } from "@/lib/contribution-request";
import { text, type Locale } from "@/lib/i18n";
import type { Session } from "./api";

export function StaffPlacePanel({ locale, session, onExpired, onCreated, formId, onBusy, existing }: {
  locale: Locale;
  session: Session;
  onExpired: () => void;
  onCreated: (id: string) => void;
  formId?: string;
  onBusy?: (busy: boolean) => void;
  existing?: { id: string; name: string };
}) {
  const [photos, setPhotos] = useState<File[]>([]);
  const [photoPermission, setPhotoPermission] = useState(false);
  const [kind, setKind] = useState<string>("neighborhood");
  const [parentName, setParentName] = useState("");
  const [parentId, setParentId] = useState("");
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
        ...(existing ? { placeId: existing.id } : { parentId, placeKind: kind }),
        title, description, source,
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
            <label htmlFor="staff-place-title" className="text-sm font-medium">{text(locale, "Nom de la localité", "Locality name")}</label>
            <Input id="staff-place-title" name="title" defaultValue={existing?.name} required maxLength={contributionLimits.title} className="h-10" />
          </div>
          {!existing && <>
          <div className="grid gap-2">
            <label htmlFor="staff-place-kind" className="text-sm font-medium">{text(locale, "Type de localité", "Locality type")}</label>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger id="staff-place-kind" className="min-h-10 w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(localityKinds).filter(([key]) => key !== "country").map(([key, name]) => (
                  <SelectItem key={key} value={key}>{name[locale === "fr" ? 0 : 1]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="contribution-field">
            <label htmlFor="staff-place-parent" className="text-sm font-medium">
              {text(locale, "Territoire de rattachement", "Parent territory")}
            </label>
            <PlaceAutocomplete locale={locale} resource="" inputId="staff-place-parent" selectionMode="choose"
              value={parentName} onChange={(value) => { setParentName(value); setParentId(""); }}
              onSelect={(id, place) => { setParentId(id); setParentName(place.name); }} />
          </div>
          </>}
          <div className="grid gap-2">
            <label htmlFor="staff-place-description" className="text-sm font-medium">Description</label>
            <textarea id="staff-place-description" name="description" required rows={3}
              maxLength={contributionLimits.description}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" />
          </div>
          <div className="grid gap-2">
            <label htmlFor="staff-place-source" className="text-sm font-medium">Source</label>
            <Input id="staff-place-source" name="source" required maxLength={contributionLimits.source} className="h-10"
              placeholder={text(locale, "Lien ou référence", "Link or reference")} />
          </div>
          <ContributionPhotos locale={locale} files={photos} onChange={setPhotos} accepted={photoPermission}
            onAccept={setPhotoPermission} readOnly={false} />
        </fieldset>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!formId && <div className="flex justify-end">
          <Button type="submit" className="min-h-10" disabled={status === "saving"}>
            {status === "saving" ? text(locale, "Enregistrement…", "Saving…") : text(locale, "Créer le brouillon", "Create draft")}
          </Button>
        </div>}
      </form>
    </section>
  );
}
