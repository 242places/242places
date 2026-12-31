"use client";
import { Search, ArrowRight, MapPin, Map, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "./ui/button";
import { PlaceAutocomplete } from "./place-autocomplete";
import { FloatingSearch } from "./floating-search";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { resources, type Locality } from "@/lib/search-state";
import { label, text, type Locale } from "@/lib/i18n";

export function SearchForm({
  locale,
  scope,
  initialQuery = "",
  initialResource = "",
  initialPois = false,
  locality,
  category,
  onSwitch,
  localParent,
  onAreaChange,
}: {
  locale: Locale;
  scope?: "departments";
  initialQuery?: string;
  initialResource?: string;
  initialPois?: boolean;
  locality?: Locality;
  category?: string;
  localParent?: string;
  onAreaChange?: (parent: string, query: string) => void;
  onSwitch?: (pois: boolean, query: string) => void;
}) {
  const router = useRouter();
  const id = useId();
  const [query, setQuery] = useState(initialQuery);
  const [resource, setResource] = useState<string>(scope ?? initialResource);
  const [selectedTab, setSelectedTab] = useState(initialPois);
  const pois = onSwitch ? initialPois : selectedTab;
  const [area, setArea] = useState(locality);
  const [location, setLocation] = useState(locality?.name ?? "");
  const [invalid, setInvalid] = useState(false);
  function switchMode(next: boolean) {
    if (next === pois) return;
    setInvalid(false);
    if (onSwitch) onSwitch(next, query.trim());
    else setSelectedTab(next);
  }
  function changeLocation(value: string, selected?: Locality) {
    setLocation(value);
    setArea(selected);
    if (selected || !value) onAreaChange?.(selected?.id ?? "", query.trim());
    setInvalid(false);
  }
  return (
    <FloatingSearch>
      <div
        className="search-modes"
        role="tablist"
        aria-label={text(locale, "Rechercher parmi", "Search in")}
      >
        {[false, true].map((point) => {
          const Icon = point ? MapPin : Map;
          return (
            <button
              key={String(point)}
              type="button"
              role="tab"
              id={id + String(point)}
              aria-controls={id}
              aria-selected={pois === point}
              tabIndex={pois === point ? 0 : -1}
              onClick={() => switchMode(point)}
              onKeyDown={(event) => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const next = event.key === "Home" ? false : event.key === "End" ? true : !point;
                document.getElementById(id + String(next))?.focus();
                switchMode(next);
              }}
            >
              <Icon size={16} aria-hidden="true" />
              {point ? text(locale, "Lieux", "Places") : text(locale, "Localités", "Localities")}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" aria-labelledby={id + String(pois)} id={id}>
        <form
          action={"/" + locale + "/explore"}
          className="search-capsule"
          role="search"
          data-pois={pois}
          onSubmit={(event) => {
            event.preventDefault();
            const params = new URLSearchParams();
            if (query.trim()) params.set("q", query.trim());
            if (pois) {
              if (location.trim() && !area) {
                setInvalid(true);
                event.currentTarget.querySelector<HTMLInputElement>(".search-area input")?.focus();
                return;
              }
              params.set("mode", "pois");
              if (area) params.set("parent", area.id);
              if (category) params.set("category", category);
            } else {
              if (resource) params.set("resource", resource);
              if (localParent) params.set("parent", localParent);
            }
            router.push("/" + locale + "/explore" + (params.size ? "?" + params : ""));
          }}
        >
          <Search size={20} aria-hidden="true" />
          <PlaceAutocomplete
            key={String(pois)}
            locale={locale}
            value={query}
            onChange={setQuery}
            resource={resource}
            disabledSuggestions={pois && !!location.trim() && !area}
            pois={pois ? { category } : undefined}
            parent={pois ? area?.id : localParent}
            onSelect={(key) => router.push("/" + locale + (pois ? "/pois/" : "/places/") + key)}
          />
          {pois ? (
            <div className="search-area">
              <MapPin size={16} aria-hidden="true" />
              <PlaceAutocomplete
                locale={locale}
                location
                selectionMode="choose"
                resource=""
                value={location}
                invalid={invalid}
                onChange={(value) => changeLocation(value)}
                onSelect={(key, selected) =>
                  changeLocation(selected.name, { id: key, name: selected.name })
                }
              />
              {location && (
                <button
                  type="button"
                  aria-label={text(locale, "Effacer la localité", "Clear locality")}
                  onClick={() => changeLocation("")}
                >
                  <X size={16} />
                </button>
              )}
            </div>
          ) : (
            !scope && (
              <Select
                value={resource || "all"}
                onValueChange={(value) => setResource(value === "all" ? "" : value)}
              >
                <SelectTrigger
                  className="home-category"
                  aria-label={text(locale, "Type de localité", "Locality type")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {text(locale, "Toutes les localités", "All localities")}
                  </SelectItem>
                  {resources.map((key) => (
                    <SelectItem key={key} value={key}>
                      {label(key, locale)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )
          )}
          <Button
            type="submit"
            size="icon"
            className="round-button"
            aria-label={text(locale, "Rechercher", "Search")}
          >
            <ArrowRight />
          </Button>
        </form>
        {invalid && (
          <p className="search-validation" role="alert">
            {text(
              locale,
              "Choisissez une localité dans la liste ou effacez le champ.",
              "Select a locality from the list or clear the field.",
            )}
          </p>
        )}
      </div>
    </FloatingSearch>
  );
}
