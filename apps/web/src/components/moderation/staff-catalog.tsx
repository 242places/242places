"use client";

import { ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, EmptyTitle, EmptyHeader } from "@/components/ui/empty";
import { Table, TableHead, TableCell } from "@/components/ui/table";
import { text, type Locale } from "@/lib/i18n";
import { ModerationError, request } from "./api";
import { TablePagination, TableSearch } from "./table-tools";

export const localityKinds = {
  country: ["Pays", "Country"],
  department: ["Département", "Department"],
  commune: ["Commune", "Commune"],
  district: ["District", "District"],
  arrondissement: ["Arrondissement", "Borough"],
  "urban-community": ["Communauté urbaine", "Urban community"],
  "rural-community": ["Communauté rurale", "Rural community"],
  neighborhood: ["Quartier", "Neighborhood"],
  village: ["Village", "Village"],
} as const;

type Row = { id: string; name: string; kind: keyof typeof localityKinds; parent: string | null };
export function StaffCatalog({ locale, onExpired }: { locale: Locale; onExpired: () => void }) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<"loading" | "error" | { items: Row[]; total: number }>("loading");
  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q: query.trim(), kind: kind === "all" ? "" : kind, page: String(page) });
      request("/staff/catalog?" + params, { signal: abort.signal }).then(response => response.json()).then(result => {
        if (!abort.signal.aborted) setState(result);
      }).catch(error => {
        if (abort.signal.aborted) return;
        if (error instanceof ModerationError && error.status === 401) onExpired();
        else setState("error");
      });
    }, query ? 200 : 0);
    return () => { abort.abort(); clearTimeout(timer); };
  }, [query, kind, page, version, onExpired]);

  return <>
    <h1 className="mb-5 text-2xl font-semibold tracking-tight">{text(locale, "Catalogue éditorial", "Editorial catalogue")}</h1>
    <div className="overflow-hidden rounded-lg border border-border">
      <div className="flex flex-wrap gap-2 p-3">
        <TableSearch label={text(locale, "Rechercher une fiche", "Search records")} value={query}
          onChange={value => { setQuery(value); setPage(1); setState("loading"); }} />
        <Select value={kind} onValueChange={value => { setKind(value); setPage(1); setState("loading"); }}>
          <SelectTrigger className="min-h-10" aria-label={text(locale, "Filtrer par type", "Filter by type")}><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">{text(locale, "Tous les types", "All types")}</SelectItem>
            {Object.entries(localityKinds).map(([key, name]) => <SelectItem key={key} value={key}>{name[locale === "fr" ? 0 : 1]}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <Table aria-label={text(locale, "Catalogue éditorial", "Editorial catalogue")}>
        <thead className="border-y border-border bg-muted/50"><tr>
          <TableHead>{text(locale, "Nom", "Name")}</TableHead>
          <TableHead>{text(locale, "Type", "Type")}</TableHead>
          <TableHead className="hidden sm:table-cell">{text(locale, "Rattachement", "Parent")}</TableHead>
          <TableHead><span className="sr-only">{text(locale, "Action", "Action")}</span></TableHead>
        </tr></thead>
        <tbody className="divide-y divide-border">
          {typeof state === "object" && state.items.map(row => <tr key={row.id}>
            <TableCell className="font-medium">{row.name}</TableCell>
            <TableCell>{localityKinds[row.kind] ? localityKinds[row.kind][locale === "fr" ? 0 : 1] : row.kind}</TableCell>
            <TableCell className="hidden sm:table-cell">{row.parent ?? "—"}</TableCell>
            <TableCell className="text-right">
              <Button asChild variant="ghost" size="icon" className="size-10">
                <a href={`/${locale}/places/${row.id}`} target="_blank" rel="noopener" title={text(locale, "Voir la fiche publique si publiée", "View the public record if published")}
                  aria-label={text(locale, "Fiche publique de ", "Public record for ") + row.name}><ExternalLink aria-hidden="true" /></a>
              </Button>
            </TableCell>
          </tr>)}
          {state === "loading" && <tr><td colSpan={4} className="p-4" role="status">
            <span className="sr-only">{text(locale, "Chargement du catalogue", "Loading catalogue")}</span>
            <Skeleton className="mb-3 h-7 w-full" /><Skeleton className="h-7 w-3/4" />
          </td></tr>}
          {state === "error" && <tr><td colSpan={4} className="p-6 text-center">
            <p role="alert" className="mb-3">{text(locale, "Impossible de charger le catalogue.", "Could not load the catalogue.")}</p>
            <Button variant="outline" onClick={() => { setState("loading"); setVersion(value => value + 1); }}>
              {text(locale, "Réessayer", "Try again")}
            </Button>
          </td></tr>}
          {typeof state === "object" && !state.items.length && <tr><td colSpan={4}>
            <Empty className="p-7"><EmptyHeader><EmptyTitle>{text(locale, "Aucune fiche trouvée", "No records found")}</EmptyTitle></EmptyHeader>
              <Button variant="outline" onClick={() => { setQuery(""); setKind("all"); setPage(1); setVersion(value => value + 1); }}>
                {text(locale, "Réinitialiser les filtres", "Clear filters")}
              </Button>
            </Empty>
          </td></tr>}
        </tbody>
      </Table>
      {typeof state === "object" && state.total > 0 && <TablePagination locale={locale} page={page} pageSize={12} total={state.total}
        onPage={value => { setPage(value); setState("loading"); }} />}
    </div>
  </>;
}
