"use client";

import { useEffect, useState } from "react";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { text, type Locale } from "@/lib/i18n";

const formats = new Set(["image/jpeg", "image/png", "image/webp"]);

function PhotoPreview({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const preview = URL.createObjectURL(file);
    setUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [file]);
  return url && <img src={url} alt="" className="aspect-[4/3] w-full rounded-md object-cover" />;
}

export function ContributionPhotos({ locale, files, onChange, accepted, onAccept, readOnly }: {
  locale: Locale;
  files: File[];
  onChange: (files: File[]) => void;
  accepted: boolean;
  onAccept: (accepted: boolean) => void;
  readOnly: boolean;
}) {
  const [error, setError] = useState(false);
  const heading = text(locale, "Photos du lieu", "Place photos");

  if (readOnly && files.length === 0) return null;
  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="font-semibold">{heading}</legend>
      {!readOnly && <>
        <p id="contribution-photo-help" className="text-sm text-muted-foreground">
          {text(locale, "Facultatif · jusqu’à 3 photos JPEG, PNG ou WebP, 6 Mio au total. Elles seront envoyées avec la proposition.",
            "Optional · up to 3 JPEG, PNG or WebP photos, 6 MiB total. They will be sent with your proposal.")}
        </p>
        <Input type="file" multiple accept="image/jpeg,image/png,image/webp" aria-label={heading}
          aria-describedby="contribution-photo-help" className="h-auto min-h-11" onChange={(event) => {
            const selected = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            if (!selected.length) return;
            const next = [...files, ...selected];
            if (next.length > 3 || selected.some(file => !file.size || (file.type && !formats.has(file.type))) ||
              next.reduce((total, file) => total + file.size, 0) > 6 * 1024 * 1024) {
              setError(true);
              return;
            }
            setError(false);
            onChange(next);
            onAccept(false);
          }} />
        {error && <p role="alert" className="contribution-error">
          {text(locale, "Vérifiez le format, le nombre et le poids total de vos photos.", "Check the format, count and total size of your photos.")}
        </p>}
      </>}
      {!!files.length && <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {files.map((file, index) => (
          <li key={index} className="min-w-0 space-y-1 rounded-md border border-border p-2">
            <PhotoPreview file={file} />
            <p className="truncate text-sm" title={file.name}>{file.name}</p>
            {!readOnly && <Button type="button" size="sm" variant="outline"
              aria-label={text(locale, "Retirer ", "Remove ") + file.name}
              onClick={() => {
                onChange(files.filter((_, slot) => slot !== index));
                setError(false);
              }}>{text(locale, "Retirer", "Remove")}</Button>}
          </li>
        ))}
      </ul>}
      {!readOnly && !!files.length && <div className="contribution-permission">
        <Checkbox id="own-contribution-photos" required checked={accepted}
          onCheckedChange={value => onAccept(value === true)} />
        <label htmlFor="own-contribution-photos">
          {text(locale, "J’ai pris ces photos et j’autorise leur publication selon les conditions de contribution.",
            "I took these photos and allow their publication under the contribution terms.")}
        </label>
      </div>}
    </fieldset>
  );
}
