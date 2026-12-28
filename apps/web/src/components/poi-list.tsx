"use client";

import { useState } from "react";
import type { PublishedEdition } from "242places";
import { text, type Locale } from "@/lib/i18n";
import { Input } from "./ui/input";
import type { PlacePhoto } from "@/lib/place-photo";
import { PlaceGallery } from "./place-gallery";
import { Button } from "./ui/button";

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const pageSize = 10;

export function PoiList({ locale, items, parent, photos = {}, categories = [], canAdd = true }: {
  locale: Locale;
  items: NonNullable<PublishedEdition["pois"]>;
  categories?: PublishedEdition["poiCategories"];
  photos?: Record<string,PlacePhoto[]>;
  parent: string;
  canAdd?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [count, setCount] = useState(pageSize);
  const needle = fold(query.trim());
  const results = items.filter(row => (!category || row.category === category || row.secondaryCategories?.includes(category)) && fold(row.name).includes(needle));
  return <section className="mt-10 space-y-4 border-t pt-6" aria-labelledby="poi-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="poi-title">{text(locale, "Lieux et établissements", "Points of interest")}</h2>
      {canAdd && <a className="contribution-link" href={`/${locale}/contribute?type=new-poi&place=${parent}`}>
        {text(locale, "Ajouter un lieu", "Add a point of interest")}
      </a>}
    </div>
    {items.length > 0 && <div className="flex flex-wrap gap-3">
      <Input type="search" maxLength={100} value={query} className="min-h-11 min-w-0 flex-1 basis-48"
        aria-label={text(locale,"Rechercher un établissement","Search points of interest")}
        placeholder={text(locale,"Nom du lieu","Place name")}
        onChange={event => { setQuery(event.target.value); setCount(pageSize); }} />
      <select aria-label={text(locale,"Catégorie","Category")} value={category}
        className="min-h-11 max-w-full rounded-md border bg-background px-3"
        onChange={event => { setCategory(event.target.value); setCount(pageSize); }}>
        <option value="">{text(locale,"Toutes les catégories","All categories")}</option>
        {categories.map(item => <option key={item.code} value={item.code}>{item[locale]}</option>)}
      </select>
    </div>}
    <p role="status" className="text-sm text-muted-foreground">{results.length
      ? text(locale, `${results.length} résultat(s) · Couverture partielle`, `${results.length} result(s) · Partial coverage`)
      : text(locale,"Aucun lieu publié pour cette sélection.","No points of interest published for this selection.")}</p>
    {results.slice(0,count).map(item => <details key={item.id} className="border-b pb-3">
      <summary className="cursor-pointer py-2 font-medium" tabIndex={0}
        onKeyDown={event => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (!event.repeat) event.currentTarget.click();
          }
        }}>{item.name}
        <small className="ml-3 text-muted-foreground">{[item.category,...(item.secondaryCategories ?? [])].map(code=>categories.find(c=>c.code===code)?.[locale] ?? code).join(" · ")}</small>
      </summary>
      {photos[item.id]?.length ? <PlaceGallery photos={photos[item.id]!} locale={locale} placeName={item.name} /> : null}
      {item.address && <p className="break-words text-sm">{item.address}</p>}
      {item.position && <p className="text-sm">
        {item.position.role === "entrance" ? text(locale,"Entrée","Entrance") : text(locale,"Centre","Centre")}
        {" · "}{item.position.latitude}, {item.position.longitude} · {item.position.credit}
      </p>}
      <p className="break-words text-sm">{item.credits.join(" · ")}</p>
      <a className="underline" href={`/${locale}/places/${item.administrativeId}`}>
        {text(locale,"Voir la localité de rattachement","View parent locality")}
      </a>
    </details>)}
    {results.length > count && <Button variant="outline" onClick={() => setCount(count + pageSize)}>
      {text(locale,"Voir plus","Show more")}
    </Button>}
  </section>;
}
