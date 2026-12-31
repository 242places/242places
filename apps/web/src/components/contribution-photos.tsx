"use client";

import { useEffect, useRef, useState } from "react";
import { ImageIcon, UploadIcon, XIcon } from "lucide-react";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { RequiredMark } from "@/components/ui/required-mark";
import { text, type Locale } from "@/lib/i18n";
import { contributionPhotoLimits } from "@/lib/contribution-request";

const formats = new Set(["image/jpeg", "image/png", "image/webp"]);

function PhotoPreview({ file }: { file: File }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const preview = URL.createObjectURL(file);
    setUrl(preview);
    return () => URL.revokeObjectURL(preview);
  }, [file]);
  return url && <img src={url} alt="" className="aspect-square w-full rounded-md object-cover" />;
}

export function ContributionPhotos({ locale, locality = false, files, onChange, accepted, onAccept, readOnly }: {
  locale: Locale;
  locality?: boolean;
  files: File[];
  onChange: (files: File[]) => void;
  accepted: boolean;
  onAccept: (accepted: boolean) => void;
  readOnly: boolean;
}) {
  const [error, setError] = useState<"count" | "format" | "size">();
  const heading = locality ? text(locale, "Photos de la localité", "Locality photos") : text(locale, "Photos du lieu", "Place photos");
  const { count, perFile, total } = contributionPhotoLimits;
  const mib = 1024 * 1024;
  const messages = {
    count: text(locale, `Choisissez au maximum ${count} photos.`, `Choose up to ${count} photos.`),
    format: text(locale, "Choisissez des photos JPEG, PNG ou WebP.", "Choose JPEG, PNG or WebP photos."),
    size: text(locale, `Choisissez des photos de ${perFile} Mio maximum, sans dépasser ${total} Mio au total.`,
      `Choose photos up to ${perFile} MiB each and ${total} MiB in total.`),
  };

  const fileInput = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);

  function addFiles(selected: File[]) {
    if (!selected.length) return;
    const next = [...files, ...selected];
    if (next.length > count) return setError("count");
    if (selected.some(file => !file.size || (file.type && !formats.has(file.type)))) return setError("format");
    if (selected.some(file => file.size > perFile * mib) ||
      next.reduce((bytes, file) => bytes + file.size, 0) > total * mib) return setError("size");
    setError(undefined);
    onChange(next);
    onAccept(false);
  }

  const grid = !!files.length && (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {files.map((file, index) => (
        <li key={index} className="relative min-w-0">
          <PhotoPreview file={file} />
          <p className="mt-1 truncate text-xs text-muted-foreground" title={file.name}>{file.name}</p>
          {!readOnly && <Button type="button" size="icon" variant="outline"
            className="absolute -top-2 -right-2 size-8 rounded-full border-2 border-background"
            aria-label={text(locale, "Retirer ", "Remove ") + file.name}
            onClick={() => {
              onChange(files.filter((_, slot) => slot !== index));
              setError(undefined);
            }}><XIcon aria-hidden="true" /></Button>}
        </li>
      ))}
    </ul>
  );
  const browse = (label: string) => (
    <Button type="button" variant="outline" disabled={files.length >= count} onClick={() => fileInput.current?.click()}>
      <UploadIcon aria-hidden="true" />
      {label}
    </Button>
  );

  if (readOnly && files.length === 0) return null;
  return (
    <fieldset id="contribution-photos" className="min-w-0 scroll-mt-24 space-y-3">
      <legend className="font-semibold">{heading}</legend>
      {readOnly ? grid : <>
        {/* Drop zone and preview grid adapted from coss Origin comp-546. */}
        <div
          className="relative flex min-h-52 flex-col justify-center gap-4 rounded-xl border border-input border-dashed p-4 transition-colors has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring data-[dragging=true]:bg-accent/50"
          data-dragging={dragging || undefined}
          onDragEnter={(event) => {
            event.preventDefault();
            dragDepth.current++;
            setDragging(true);
          }}
          onDragLeave={() => {
            dragDepth.current = Math.max(0, dragDepth.current - 1);
            if (!dragDepth.current) setDragging(false);
          }}
          onDragOver={event => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            dragDepth.current = 0;
            setDragging(false);
            addFiles(Array.from(event.dataTransfer.files));
          }}
        >
          <input ref={fileInput} type="file" multiple accept="image/jpeg,image/png,image/webp" aria-label={heading}
            aria-describedby="contribution-photo-help" className="sr-only" onChange={(event) => {
              addFiles(Array.from(event.currentTarget.files ?? []));
              event.currentTarget.value = "";
            }} />
          {files.length ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">{text(locale, "Photos sélectionnées", "Selected photos")} ({files.length}/{count})</p>
                {browse(text(locale, "Ajouter des photos", "Add photos"))}
              </div>
              {grid}
            </>
          ) : (
            <div className="flex flex-col items-center gap-2 text-center">
              <span className="grid size-11 place-items-center rounded-full border border-input bg-background">
                <ImageIcon aria-hidden="true" size={18} />
              </span>
              <p className="text-sm font-medium">{text(locale, "Glissez vos photos ici", "Drop your photos here")}</p>
              {browse(text(locale, "Sélectionner des photos", "Select photos"))}
            </div>
          )}
          <p id="contribution-photo-help" className="text-center text-xs text-muted-foreground">
            {text(locale, `JPEG, PNG ou WebP · ${count} photos · ${perFile} Mio par fichier, ${total} Mio au total.`,
              `JPEG, PNG or WebP · ${count} photos · ${perFile} MiB per file, ${total} MiB in total.`)}
          </p>
        </div>
        {error && <p role="alert" className="contribution-error">
          {messages[error]}
        </p>}
      </>}
      {!readOnly && !!files.length && <div className="contribution-permission">
        <Checkbox id="own-contribution-photos" aria-required="true" checked={accepted}
          onCheckedChange={value => onAccept(value === true)} />
        <label htmlFor="own-contribution-photos"><RequiredMark />
          {text(locale, "J’ai pris ces photos et j’autorise leur publication selon les conditions de contribution.",
            "I took these photos and allow their publication under the contribution terms.")}
        </label>
      </div>}
    </fieldset>
  );
}
