"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPin, ArrowUpRight } from "lucide-react";
import type { PoiResult } from "@/lib/search-state";
import { Input } from "./ui/input";
import { Skeleton } from "./ui/skeleton";
import { label, text, type Locale } from "@/lib/i18n";

type Suggestion = {
  id: string;
  name: string;
  resource: string;
  ancestors: { name: string; resource: string }[];
};
export function PlaceAutocomplete({
  locale,
  value,
  resource,
  parent,
  inputId,
  pois,
  location = false,
  invalid,
  disabledSuggestions,
  staff = false,
  selectionMode = "open",
  onChange,
  onSelect,
}: {
  locale: Locale;
  value: string;
  resource: string;
  parent?: string;
  inputId?: string;
  pois?: { category?: string };
  location?: boolean;
  invalid?: boolean;
  disabledSuggestions?: boolean;
  staff?: boolean;
  selectionMode?: "open" | "choose";
  onChange: (value: string) => void;
  onSelect: (id: string, place: Suggestion) => void;
}) {
  const id = useId(),
    [open, setOpen] = useState(false),
    [query, setQuery] = useState("");
  const [active, setActive] = useState<string>();
  const container = useRef<HTMLDivElement>(null);
  const [above, setAbove] = useState(false);
  useEffect(() => {
    if (!open) return;
    const position = () => {
      const origin = inputId ? container.current : container.current?.closest("form");
      const bounds = origin?.getBoundingClientRect();
      if (bounds) {
        const below = window.innerHeight - bounds.bottom;
        setAbove(below < Math.min(380, window.innerHeight * 0.5) + 18 && bounds.top > below);
      }
    };
    position();
    window.addEventListener("scroll", position, { passive: true });
    window.addEventListener("resize", position);
    return () => {
      window.removeEventListener("scroll", position);
      window.removeEventListener("resize", position);
    };
  }, [inputId, open]);
  useEffect(() => {
    if (open && active) document.getElementById(id + active)?.scrollIntoView({ block: "nearest" });
  }, [active, id, open]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(value.trim()), 250);
    return () => clearTimeout(timer);
  }, [value]);
  const ready = !disabledSuggestions && value.trim().length >= 2;
  const current = query === value.trim();
  const params = new URLSearchParams({ q: query, limit: "6" });
  if (pois?.category) params.set("category", pois.category);
  if (!pois && resource) params.set("resource", resource);
  if (parent) params.set(pois ? "administrativeId" : "parent", parent);
  if (staff) params.set("status","active");
  const endpoint = staff ? "/staff/catalog" : pois ? "/v1/pois" : "/v1/search";
  const prompt = location
    ? text(locale, "Dans quelle localité ?", "Which locality?")
    : pois
      ? text(locale, "Rechercher un lieu", "Search for a place")
      : text(locale, "Rechercher une localité", "Search for a locality");
  const { data, isPending, error } = useQuery<{ data: Suggestion[] }>({
    queryKey: ["place-suggestions", endpoint, params.toString(), locale],
    enabled: open && ready && current,
    queryFn: async ({ signal }) => {
      const response = await fetch(endpoint + "?" + params, { signal });
      if (!response.ok) throw new Error("Suggestions unavailable");
      if (staff) {
        const { items }: {items:{id:string;name:string;kind:string;parent:string|null}[]} = await response.json();
        const resources: Record<string,string> = {
          country:"countries", district:"districts", "urban-community":"urbanCommunities", "rural-community":"ruralCommunities"
        };
        return {data:items.map(({id,name,kind,parent})=>({
          id,name,resource:resources[kind] ?? kind+"s",
          ancestors:parent ? [{name:parent,resource:""}] : []
        }))};
      }
      if (!pois) return response.json();
      const { data }: { data: PoiResult[] } = await response.json();
      return {
        data: data.map(({ id, name, categoryLabel, locality }) => ({
          id,
          name,
          resource: categoryLabel[locale],
          ancestors: [locality],
        })),
      };
    },
    retry: false,
  });
  const suggestions = current ? (data?.data ?? []) : [];
  const expanded = open && ready;
  const selected = suggestions.find((place) => place.id === active);
  function choose(place: Suggestion) {
    setOpen(false);
    setActive(undefined);
    onSelect(place.id, place);
  }
  return (
    <div className="place-autocomplete" ref={container}>
      <Input
        id={inputId}
        name={location ? undefined : "q"}
        aria-invalid={invalid || undefined}
        value={value}
        maxLength={100}
        autoComplete="off"
        role="combobox"
        aria-label={inputId ? undefined : prompt}
        placeholder={
          location
            ? text(locale, "Toutes les localités", "All localities")
            : pois
              ? text(locale, "Nom ou catégorie…", "Name or category…")
              : prompt + "…"
        }
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-expanded={expanded}
        aria-controls={expanded ? id : undefined}
        aria-activedescendant={expanded && selected ? id + selected.id : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          onChange(e.target.value);
          setActive(undefined);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            setOpen(false);
            setActive(undefined);
          }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
            const index = suggestions.findIndex((place) => place.id === active);
            const next =
              e.key === "ArrowDown"
                ? Math.min(index + 1, suggestions.length - 1)
                : index < 0
                  ? suggestions.length - 1
                  : Math.max(index - 1, 0);
            setActive(suggestions[next]?.id);
          }
          if (e.key === "Enter" && expanded && selected) {
            e.preventDefault();
            choose(selected);
          }
        }}
      />
      {expanded && (
        <div className="suggestion-panel" data-side={above ? "above" : "below"}>
          <ul
            id={id}
            role="listbox"
            aria-label={
              pois
                ? text(locale, "Lieux correspondants", "Matching places")
                : text(locale, "Localités correspondantes", "Matching localities")
            }
          >
            {suggestions.map((place) => (
              <li
                key={place.id}
                id={id + place.id}
                role="option"
                aria-selected={place.id === active}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => choose(place)}
              >
                <MapPin size={17} aria-hidden="true" />
                <div>
                  <strong>{place.name}</strong>
                  <span>
                    {label(place.resource, locale)}
                    {place.ancestors
                      .filter((a) => a.resource !== "countries")
                      .map((a) => " · " + a.name + (a.resource ? " (" + label(a.resource, locale) + ")" : ""))
                      .join("")}
                  </span>
                </div>
                {selectionMode === "open" && <ArrowUpRight size={15} aria-hidden="true" />}
              </li>
            ))}
          </ul>
          <div role="status" aria-live="polite">
            {!current || isPending ? (
              <>
                <span className="sr-only">{text(locale, "Recherche en cours", "Searching")}</span>
                <Skeleton className="h-10 m-3" />
              </>
            ) : error ? (
              <p>
                {selectionMode === "choose"
                  ? text(
                      locale,
                      "Suggestions indisponibles. Réessayez.",
                      "Suggestions unavailable. Try again.",
                    )
                  : text(
                      locale,
                      "Suggestions indisponibles. Appuyez sur Entrée pour rechercher.",
                      "Suggestions unavailable. Press Enter to search.",
                    )}
              </p>
            ) : suggestions.length === 0 ? (
              <p>
                {text(
                  locale,
                  pois ? "Aucun lieu trouvé." : "Aucune localité trouvée.",
                  pois ? "No matching places." : "No matching localities.",
                )}
              </p>
            ) : (
              <span className="sr-only">
                {suggestions.length} {suggestions.length === 1 ? "suggestion" : "suggestions"}
              </span>
            )}
          </div>
          <p className="suggestion-hint">
            {selectionMode === "choose"
              ? text(
                  locale,
                  "Haut/Bas pour parcourir · Entrée pour sélectionner",
                  "Up/Down to browse · Enter to select",
                )
              : text(
                  locale,
                  "Touches Haut/Bas pour choisir · Entrée pour ouvrir · Échap pour fermer",
                  "Up/Down keys to choose · Enter to open · Escape to close",
                )}
          </p>
        </div>
      )}
    </div>
  );
}
