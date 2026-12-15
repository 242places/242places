"use client";

import { Archive, ArchiveRestore, ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, EmptyTitle, EmptyHeader } from "@/components/ui/empty";
import { Table, TableHead, TableCell } from "@/components/ui/table";
import { text, type Locale } from "@/lib/i18n";
import { ModerationError, request, type Session } from "./api";
import { StaffPanel, TablePagination, TableSearch } from "./table-tools";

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

type Row = { id: string; name: string; kind: keyof typeof localityKinds; parent: string | null; archived: boolean };
export function StaffCatalog({ locale, session, onExpired }: { locale: Locale; session: Session; onExpired: () => void }) {
  const [target, setTarget] = useState<Row>();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const publisher = session.member.roles.includes("publisher");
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

  async function saveArchive(row: Row) {
    if (saving) return;
    setSaving(true);
    setFailure("");
    try {
      const response = await fetch("/staff/catalog/" + encodeURIComponent(row.id), {
        method: "PATCH", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json", "x-242places-csrf": session.csrfToken },
        body: JSON.stringify({ archived: !row.archived }),
      });
      if (response.status === 401) { onExpired(); return; }
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        const code = result?.error?.code;
        setFailure(code === "has-children"
          ? text(locale, "Cette fiche a des localités actives rattachées. Archivez-les d’abord.", "This record has active child localities. Archive them first.")
          : code === "parent-archived"
            ? text(locale, "Rétablissez d’abord la fiche de rattachement.", "Restore the parent record first.")
            : text(locale, "La modification a échoué. Réessayez.", "The change could not be saved. Try again."));
        return;
      }
      setNotice(row.archived ? text(locale, "Fiche rétablie dans le catalogue éditorial.", "Restored in the editorial catalogue.")
        : text(locale, "Fiche archivée. Le retrait public s’appliquera à la prochaine publication.", "Archived. The public change will take effect at the next publication."));
      setTarget(undefined);
      setVersion(value => value + 1);
    } catch {
      setFailure(text(locale, "La modification a échoué. Réessayez.", "The change could not be saved. Try again."));
    } finally { setSaving(false); }
  }

  return <>
    <h1 className="mb-5 text-2xl font-semibold tracking-tight">{text(locale, "Catalogue éditorial", "Editorial catalogue")}</h1>
    {notice && <p role="status" className="mb-4 rounded-md bg-muted/50 p-3 text-sm">{notice}</p>}
    <div className="overflow-hidden rounded-lg border border-border">
      <div className="flex items-center justify-between gap-2 p-3">
        <TableSearch label={text(locale, "Rechercher une fiche", "Search records")} value={query}
          onChange={value => { setQuery(value); setPage(1); setState("loading"); }} />
        <Select value={kind} onValueChange={value => { setKind(value); setPage(1); setState("loading"); }}>
          <SelectTrigger className="min-h-10 w-auto max-w-[47%] shrink-0 sm:max-w-56" aria-label={text(locale, "Filtrer par type", "Filter by type")}><SelectValue /></SelectTrigger>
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
            <TableCell className="font-medium">{row.name}{row.archived && <span className="ml-2 inline-flex rounded-full bg-amber-100 px-2 py-1 text-xs font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-100">{text(locale, "Archivée", "Archived")}</span>}</TableCell>
            <TableCell>{localityKinds[row.kind] ? localityKinds[row.kind][locale === "fr" ? 0 : 1] : row.kind}</TableCell>
            <TableCell className="hidden sm:table-cell">{row.parent ?? "—"}</TableCell>
            <TableCell className="text-right">
              {publisher && row.kind !== "country" && <Button type="button" variant="ghost" size="icon" className="size-10"
                onClick={() => { setFailure(""); setTarget(row); }}
                aria-label={text(locale, row.archived ? "Rétablir " : "Archiver ", row.archived ? "Restore " : "Archive ") + row.name}
                title={text(locale, row.archived ? "Rétablir" : "Archiver", row.archived ? "Restore" : "Archive")}>
                {row.archived ? <ArchiveRestore aria-hidden="true" /> : <Archive aria-hidden="true" />}
              </Button>}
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
    <StaffPanel open={Boolean(target)} onOpenChange={open => { if (!open && !saving) setTarget(undefined); }} locale={locale}
      title={target?.archived ? text(locale, "Rétablir la fiche", "Restore record") : text(locale, "Archiver la fiche", "Archive record")}
      description={target?.name ?? ""}>
      <p className="mb-4 text-sm text-muted-foreground">{text(locale,
        "La modification prendra effet sur le site public à la prochaine publication.",
        "The change will take effect on the public site at the next publication.")}</p>
      {failure && <p role="alert" className="mb-4 text-sm text-destructive">{failure}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={saving} onClick={() => setTarget(undefined)}>{text(locale, "Annuler", "Cancel")}</Button>
        <Button type="button" disabled={saving || !target} onClick={() => { if (target) void saveArchive(target); }}>
          {saving ? text(locale, "Enregistrement…", "Saving…") : target?.archived
            ? text(locale, "Rétablir", "Restore") : text(locale, "Confirmer l’archivage", "Confirm archive")}
        </Button>
      </div>
    </StaffPanel>
  </>;
}
