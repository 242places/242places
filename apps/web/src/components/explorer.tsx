"use client";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronLeft, ChevronRight, X } from "lucide-react";
import type { PoiResult } from "@/lib/search-state";
import { PoiCategory, type Category } from "./poi-category";
import { SearchForm } from "./search-form";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from "./ui/empty";
import { MapPinOff } from "lucide-react";
import { Button } from "./ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Skeleton } from "./ui/skeleton";
import { parseSearch, updateSearch } from "@/lib/search-state";
import { label, text, type Locale } from "@/lib/i18n";
type Place = {
  id: string;
  name: string;
  resource: string;
  ancestors: { id: string; name: string; resource: string }[];
};
type Results = {
  data: (Place | PoiResult)[];
  meta: {
    total: number;
    limit: number;
    offset: number;
    datasetVersion: string;
  };
};
export function Explorer({
  locale,
  departments = [],
  parent,
  direct = false,
  categories = [],
  parentName,
}: {
  locale: Locale;
  departments?: { id: string; name: string }[];
  parent?: string;
  direct?: boolean;
  parentName?: string;
  categories?: Category[];
}) {
  const params = useSearchParams(),
    router = useRouter(),
    path = usePathname();
  const state = parseSearch(
    parent
      ? new URLSearchParams({ offset: params.get("offset") ?? "0" })
      : new URLSearchParams(params),
  );
  const pois = state.mode === "pois";
  const area = parent ?? state.parent;
  const update = (changes: Record<string, string | number>) =>
    router.push(path + "?" + updateSearch(new URLSearchParams(params), changes), { scroll: false });
  const api = new URLSearchParams({
    limit: "20",
    offset: String(state.offset),
  });
  if (state.q) api.set("q", state.q);
  if (state.resource) api.set("resource", state.resource);
  if (area) api.set(pois ? "administrativeId" : "parent", area);
  if (state.category) api.set("category", state.category);
  const endpoint = pois ? "/v1/pois" : "/v1/search";
  if (direct && !state.q && !state.resource) api.set("direct", "true");
  const { data, error, isPending, isFetching, refetch } = useQuery<Results>({
    queryKey: [endpoint, api.toString()],
    queryFn: async ({ signal }) => {
      const response = await fetch(endpoint + "?" + api, { signal });
      if (!response.ok) throw new Error(String(response.status));
      return response.json();
    },
  });
  return (
    <div className={"explorer " + (parent ? "embedded" : "")}>
      <SearchForm
        key={[path, state.q, state.resource, state.parent, state.category, parentName].join(":")}
        locale={locale}
        initialQuery={state.q}
        initialResource={state.resource}
        initialPois={pois}
        localParent={state.parent || undefined}
        locality={area && parentName ? { id: area, name: parentName } : undefined}
        category={state.category}
        onAreaChange={parent ? undefined : (id, q) => update({ parent: id, q })}
        onSwitch={
          parent
            ? undefined
            : (points, q) => update({ mode: points ? "pois" : "", q, category: "", resource: "" })
        }
      />
      <div className="explorer-body">
        {!parent && (
          <aside className="filters">
            <h2>{text(locale, "Affiner la recherche", "Refine your search")}</h2>
            {pois ? (
              <div className="category-filter">
                <PoiCategory
                  filter
                  locale={locale}
                  categories={categories.map(({ code, fr, en }) => [code, fr, en])}
                  value={state.category}
                  change={(category) => update({ category })}
                />
              </div>
            ) : state.parent && !departments.some((d) => d.id === state.parent) ? (
              <Button variant="outline" className="w-full" onClick={() => update({ parent: "" })}>
                {parentName ?? text(locale, "Localité sélectionnée", "Selected locality")}{" "}
                <X size={14} />
              </Button>
            ) : (
              <>
                <label htmlFor="territory-filter">
                  {text(locale, "Département", "Department")}
                </label>
                <Select
                  value={departments.some((d) => d.id === state.parent) ? state.parent : "all"}
                  onValueChange={(value) => update({ parent: value === "all" ? "" : value })}
                >
                  <SelectTrigger id="territory-filter">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">
                      {text(locale, "Tous les départements", "All departments")}
                    </SelectItem>
                    {departments.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </>
            )}
            <Button
              variant="ghost"
              onClick={() => update({ q: "", resource: "", parent: "", category: "", offset: 0 })}
            >
              <X size={14} />
              {text(locale, "Réinitialiser", "Reset")}
            </Button>
          </aside>
        )}
        <section
          className="results"
          data-reveal
          aria-busy={isFetching}
          aria-label={text(locale, "Résultats", "Results")}
        >
          <div className="results-title">
            <h2>
              {pois
                ? text(locale, "Lieux", "Places")
                : parent
                  ? text(locale, "Localités rattachées", "Child localities")
                  : text(locale, "Localités", "Localities")}
            </h2>
            <span role="status" aria-live="polite">
              {data
                ? data.meta.total +
                  " " +
                  text(
                    locale,
                    data.meta.total === 1 ? "résultat" : "résultats",
                    data.meta.total === 1 ? "result" : "results",
                  )
                : ""}
            </span>
          </div>
          {isPending && (
            <div className="skeleton-list">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-24 w-full" />
              ))}
            </div>
          )}
          {error && (
            <div role="alert">
              <p>
                {text(
                  locale,
                  "Impossible de charger les résultats.",
                  "Results could not be loaded.",
                )}
              </p>
              <Button onClick={() => refetch()} variant="outline">
                {text(locale, "Réessayer", "Try again")}
              </Button>
            </div>
          )}
          {data?.data.map((place) =>
            "locality" in place ? (
              <Link className="result-row" key={place.id} href={`/${locale}/pois/${place.id}`}>
                <div>
                  <h3>{place.name}</h3>
                  <span className="kind-label">{place.categoryLabel[locale]}</span>
                  <p>
                    {[
                      place.address,
                      place.locality.name + " (" + label(place.locality.resource, locale) + ")",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <ArrowRight size={19} />
              </Link>
            ) : (
              <Link
                className="result-row"
                href={"/" + locale + "/places/" + place.id}
                key={place.id}
              >
                <div>
                  <h3>{place.name}</h3>
                  <span className="kind-label" data-resource={place.resource}>
                    {label(place.resource, locale)}
                  </span>
                  {(!parent || state.q || state.resource) && (
                    <p>
                      {place.ancestors
                        .filter((a) => a.resource !== "countries")
                        .map((a) => a.name + " (" + label(a.resource, locale) + ")")
                        .join(" · ")}
                    </p>
                  )}
                </div>
                <ArrowRight size={19} />
              </Link>
            ),
          )}
          {data?.meta.total === 0 && (
            <Empty className="search-empty">
              <EmptyHeader>
                <EmptyMedia>
                  <MapPinOff size={24} aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle>
                  {parent && !state.q && !state.resource
                    ? text(locale, "Aucune localité rattachée", "No child localities")
                    : pois
                      ? text(locale, "Aucun lieu trouvé", "No places found")
                      : text(locale, "Aucune localité trouvée", "No localities found")}
                </EmptyTitle>
                <EmptyDescription>
                  {parent && !state.q && !state.resource
                    ? text(
                        locale,
                        "Aucune subdivision n’est répertoriée ici.",
                        "No subdivisions are listed here yet.",
                      )
                    : text(
                        locale,
                        "Essayez un autre nom ou retirez un filtre. Le référentiel reste partiel.",
                        "Try another name or remove a filter. Coverage remains partial.",
                      )}
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                {state.q || state.resource || state.parent || state.category ? (
                  <Button
                    variant="outline"
                    onClick={() =>
                      update({ q: "", resource: "", parent: "", category: "", offset: 0 })
                    }
                  >
                    {text(locale, "Effacer la recherche", "Clear search")}
                  </Button>
                ) : (
                  <Link href={"/" + locale + "/explore"}>
                    {text(
                      locale,
                      "Explorer les localités du Congo",
                      "Explore localities in the Congo",
                    )}
                  </Link>
                )}
              </EmptyContent>
            </Empty>
          )}
          {data && data.meta.total > 20 && (
            <nav className="pagination" aria-label="Pagination">
              <Button
                variant="outline"
                disabled={state.offset === 0}
                onClick={() => update({ offset: Math.max(0, state.offset - 20) })}
              >
                <ChevronLeft size={16} />
                {text(locale, "Précédent", "Previous")}
              </Button>
              <span>
                {Math.floor(state.offset / 20) + 1} / {Math.ceil(data.meta.total / 20)}
              </span>
              <Button
                variant="outline"
                disabled={state.offset + 20 >= data.meta.total}
                onClick={() => update({ offset: state.offset + 20 })}
              >
                {text(locale, "Suivant", "Next")}
                <ChevronRight size={16} />
              </Button>
            </nav>
          )}
          <p className="coverage-note">
            {text(locale, "La couverture du référentiel est partielle.", "Coverage is partial.")}{" "}
            <Link href={"/" + locale + "/project#sources"}>
              {text(locale, "Sources", "Sources")}
            </Link>
          </p>
        </section>
      </div>
    </div>
  );
}
