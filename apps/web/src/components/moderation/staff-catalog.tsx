"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import { Ellipsis, Archive, ArchiveRestore, ExternalLink, Pencil, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Empty, EmptyTitle, EmptyHeader } from "@/components/ui/empty";
import { Table, TableHead, TableCell } from "@/components/ui/table";
import { text, type Locale } from "@/lib/i18n";
import type { PhotoThumbnail } from "@/lib/place-photo";
import { ModerationError, request, type Session } from "./api";
import { StaffPanel, TablePagination, TableSearch, TableViews } from "./table-tools";

import { localityKinds } from "./locality-kinds";
import { StaffPlacePanel } from "./place-draft";
import { PhotoStack } from "./photo-stack";

type Row = { pending?: string; revision: number; description?: string; id: string; name: string; kind: keyof typeof localityKinds; parent: string | null; archived: boolean };
function CatalogActions({row,locale,publisher,onAction}:{
  row:Row; locale:Locale; publisher:boolean;
  onAction:(key:"edit"|"add"|"archive",button:HTMLButtonElement)=>void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const actions: {key:"view"|"edit"|"add"|"archive"; label:string; icon:typeof ExternalLink; danger?:boolean}[] =
    [{key:"view",label:text(locale,"Voir la fiche publique","View public record"),icon:ExternalLink}];
  if (!row.archived) {
    actions.push({key:"edit",label:text(locale,"Modifier","Edit"),icon:Pencil});
    if (!["country","department"].includes(row.kind))
      actions.push({key:"add",label:text(locale,"Ajouter un lieu","Add a point of interest"),icon:Plus});
  }
  if (publisher && row.kind!=="country")
    actions.push({key:"archive",label:row.archived?text(locale,"Rétablir","Restore"):text(locale,"Archiver","Archive"),
      icon:row.archived?ArchiveRestore:Archive,danger:!row.archived});
  const href = `/${locale}/places/${row.id}`;
  if (actions.length<=2) return <>{actions.map(({key,label,icon:Icon})=>key==="view"
    ? <Button key={key} asChild variant="ghost" size="icon" className="size-10"><a href={href} target="_blank" rel="noopener"
        title={label} aria-label={text(locale,"Fiche publique de ","Public record for ")+row.name}><Icon aria-hidden="true"/></a></Button>
    : <Button key={key} type="button" variant="ghost" size="icon" className="size-10" aria-label={label+" "+row.name}
        title={label} onClick={event=>onAction(key,event.currentTarget)}><Icon aria-hidden="true"/></Button>)}</>;
  return <Menu.Root modal={false}>
    <Menu.Trigger asChild><Button ref={trigger} type="button" size="icon" variant="ghost" className="size-10"
      aria-label={text(locale,"Actions pour ","Actions for ")+row.name}><Ellipsis aria-hidden="true"/></Button></Menu.Trigger>
    <Menu.Portal><Menu.Content align="end" sideOffset={4} collisionPadding={10}
      className="z-50 min-w-48 rounded-lg border border-border bg-background p-1 shadow-md">
      {actions.map(({key,label,icon:Icon,danger})=>{
        const style="flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-3 text-sm outline-none data-[highlighted]:bg-muted [&_svg]:size-4";
        const content=<><Icon aria-hidden="true"/>{label}</>;
        if(key==="view") return <Menu.Item key={key} asChild className={style}>
          <a href={href} target="_blank" rel="noopener">{content}</a>
        </Menu.Item>;
        return <div key={key} role="none">
          {danger && <Menu.Separator className="my-1 h-px bg-border"/>}
          <Menu.Item className={style+(danger?" text-destructive":"")} onSelect={()=>{
            const button=trigger.current;
            if(button) requestAnimationFrame(()=>onAction(key,button));
          }}>{content}</Menu.Item>
        </div>;
      })}
    </Menu.Content></Menu.Portal>
  </Menu.Root>;
}

export function StaffCatalog({ locale, session, onExpired, photos }: { locale: Locale; session: Session; onExpired: () => void; photos?: Record<string, PhotoThumbnail[]> }) {
  const [poiParent, setPoiParent] = useState<Row>();
  const [replace, setReplace] = useState(false);
  const [editing, setEditing] = useState<Row>();
  const [source, setSource] = useState<{ id: string; value: string | null; failed?: boolean }>();
  const [savingEdit, setSavingEdit] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [target, setTarget] = useState<Row>();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const publisher = session.member.roles.includes("publisher");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("commune");
  const [archiveFilter, setArchiveFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<"loading" | "error" | { items: Row[]; total: number }>("loading");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const type = params.get("type");
    if (type === "all" || (type && type !== "country" && Object.hasOwn(localityKinds, type))) setKind(type);
    const archive = params.get("archive");
    if (archive === "active" || archive === "archived") setArchiveFilter(archive);
    setQuery((params.get("q") ?? "").slice(0, 100));
    const number = params.get("page");
    if (number && /^[1-9]\d{0,5}$/.test(number)) setPage(Number(number));
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    const url = new URL(window.location.href);
    url.searchParams.set("type", kind);
    if (archiveFilter === "all") url.searchParams.delete("archive");
    else url.searchParams.set("archive", archiveFilter);
    if (query.trim()) url.searchParams.set("q", query.trim());
    else url.searchParams.delete("q");
    if (page > 1) url.searchParams.set("page", String(page));
    else url.searchParams.delete("page");
    window.history.replaceState(window.history.state, "", url);
    const abort = new AbortController();
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q: query.trim(), kind: kind === "all" ? "" : kind, page: String(page), status: archiveFilter });
      request("/staff/catalog?" + params, { signal: abort.signal }).then(response => response.json()).then(result => {
        if (!abort.signal.aborted) setState(result);
      }).catch(error => {
        if (abort.signal.aborted) return;
        if (error instanceof ModerationError && error.status === 401) onExpired();
        else setState("error");
      });
    }, query ? 200 : 0);
    return () => { abort.abort(); clearTimeout(timer); };
  }, [query, kind, page, version, onExpired, ready, archiveFilter]);

  useEffect(() => {
    if (!editing) return;
    const id = editing.id;
    const controller = new AbortController();
    request("/staff/catalog/" + encodeURIComponent(id), { signal: controller.signal })
      .then(response => response.json() as Promise<{ source: string | null }>)
      .then(({ source }) => { if (!controller.signal.aborted) setSource({ id, value: source }); })
      .catch(error => {
        if (controller.signal.aborted) return;
        if (error instanceof ModerationError && error.status === 401) onExpired();
        else setSource({ id, value: null, failed: true });
      });
    return () => controller.abort();
  }, [editing, onExpired]);
  const editReady = editing && source?.id === editing.id;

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
        setFailure(code === "has-places"
          ? text(locale, "Des lieux actifs sont rattachés à cette localité. Déplacez-les ou retirez-les avant l’archivage.", "Move or withdraw active places before archiving this locality.")
          : code === "duplicate"
          ? text(locale, "Une localité active porte déjà ce nom sous le même parent.", "An active locality with this name already exists under the same parent.")
          : code === "has-children"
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
    <div className="mb-4">
      <TableViews label={text(locale, "Filtrer par archivage", "Filter by archive status")} value={archiveFilter}
        options={[
          { value: "all", label: text(locale, "Tous les états", "All statuses") },
          { value: "active", label: text(locale, "Actives", "Active") },
          { value: "archived", label: text(locale, "Archivées", "Archived") },
        ]} onChange={value => { setArchiveFilter(value); setPage(1); setState("loading"); }} />
    </div>
    <div className="overflow-hidden rounded-lg border border-border">
      <div className="flex flex-wrap items-center gap-2 p-3">
        <TableSearch label={text(locale, "Rechercher une fiche", "Search records")} value={query}
          onChange={value => { setQuery(value); setPage(1); setState("loading"); }} />
        <Select value={kind} onValueChange={value => { setKind(value); setPage(1); setState("loading"); }}>
          <SelectTrigger className="min-h-10 w-auto max-w-[47%] shrink-0 sm:max-w-56" aria-label={text(locale, "Filtrer par type", "Filter by type")}><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">{text(locale, "Tous les types", "All types")}</SelectItem>
            {Object.entries(localityKinds).filter(([key]) => key !== "country").map(([key, name]) => <SelectItem key={key} value={key}>{key === "commune" ? text(locale, "Villes (communes)", "Cities (communes)") : name[locale === "fr" ? 0 : 1]}</SelectItem>)}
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
            <TableCell className="font-medium"><div className="flex items-center gap-2"><PhotoStack locale={locale} name={row.name} photos={photos?.[row.id]} />{row.name}{row.pending && <span className="rounded-full bg-muted px-2 py-1 text-xs">{text(locale,"En attente","Pending")}</span>}{row.archived && <span className="ml-2 inline-flex rounded-full bg-amber-100 px-2 py-1 text-xs font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-100">{text(locale, "Archivée", "Archived")}</span>}</div></TableCell>
            <TableCell>{localityKinds[row.kind] ? localityKinds[row.kind][locale === "fr" ? 0 : 1] : row.kind}</TableCell>
            <TableCell className="hidden sm:table-cell">{row.parent ?? "—"}</TableCell>
            <TableCell className="text-right">
              <CatalogActions row={row} locale={locale} publisher={publisher} onAction={(action,button)=>{
                trigger.current=button;
                if(action==="add"){ setNotice(""); setPoiParent(row); }
                if(action==="edit"){ setReplace(false); setSource(undefined); setEditing(row); }
                if(action==="archive"){ setFailure(""); setTarget(row); }
              }}/>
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
              <Button variant="outline" onClick={() => { setQuery(""); setKind("commune"); setArchiveFilter("all"); setPage(1); setVersion(value => value + 1); }}>
                {text(locale, "Réinitialiser les filtres", "Clear filters")}
              </Button>
            </Empty>
          </td></tr>}
        </tbody>
      </Table>
      {typeof state === "object" && state.total > 0 && <TablePagination locale={locale} page={page} pageSize={12} total={state.total}
        onPage={value => { setPage(value); setState("loading"); }} />}
    </div>
    <StaffPanel open={Boolean(poiParent)} onOpenChange={open => { if (!open && !savingEdit) setPoiParent(undefined); }}
      locale={locale} title={text(locale,"Ajouter un lieu","Add a point of interest")}
      description=""
      returnFocus={() => trigger.current?.focus()}
      footer={<><Button variant="ghost" disabled={savingEdit} onClick={() => setPoiParent(undefined)}>{text(locale,"Annuler","Cancel")}</Button>
        <Button type="submit" form="staff-catalog-poi" disabled={savingEdit}>{publisher?text(locale,"Ajouter","Add"):text(locale,"Créer le brouillon","Create draft")}</Button></>}>
      {poiParent && <StaffPlacePanel poi parent={poiParent} locale={locale} session={session} formId="staff-catalog-poi"
        onExpired={onExpired} onBusy={setSavingEdit} onCreated={(_,applied) => {
          setPoiParent(undefined);
          setNotice(applied?text(locale,"Lieu ajouté.","Place added."):text(locale,"Lieu envoyé dans Contributions.","Sent for review."));
        }} />}
    </StaffPanel>
    <StaffPanel open={Boolean(editing)}  onOpenChange={open => { if (!open && !savingEdit) setEditing(undefined); }} locale={locale}
      title={text(locale, "Modifier la fiche", "Edit record")}
      description={publisher ? "" : text(locale, "Les modifications sont soumises à la revue éditoriale.", "Changes are submitted for editorial review.")}
      returnFocus={() => trigger.current?.focus()}
      footer={<><Button variant="ghost" disabled={savingEdit} onClick={() => setEditing(undefined)}>{text(locale, "Annuler", "Cancel")}</Button>
        <Button type="submit" form="staff-edit-place" disabled={savingEdit || !editReady || Boolean(editing?.pending && !replace)}>{publisher ? text(locale,"Enregistrer","Save") : text(locale, "Soumettre la modification", "Submit changes")}</Button></>}>
      {editing && !editReady && <div role="status" className="space-y-3">
        <span className="sr-only">{text(locale, "Chargement de la fiche…", "Loading record…")}</span>
        <Skeleton className="h-10" /><Skeleton className="h-10" />
      </div>}
      {editReady && source.failed && <p role="alert" className="mb-4 text-sm text-muted-foreground">
        {text(locale, "Impossible de charger la source de cette fiche. Vous pouvez saisir une référence.", "Could not load this record’s source. You can enter a reference.")}
      </p>}
      {editing?.pending && <div className="mb-4 rounded-md bg-muted p-3 text-sm">
        <p>{text(locale,"Une demande est en attente dans Contributions.","A request is pending in Contributions.")}</p>
        {publisher && <label className="mt-2 flex items-center gap-2 font-medium">
          <input type="checkbox" className="size-4" checked={replace} onChange={e=>setReplace(e.target.checked)}/>
          {text(locale,"Remplacer la demande en attente","Replace pending request")}
        </label>}
      </div>}
      {editReady && <StaffPlacePanel key={editing.id} locale={locale} replacePending={replace} onConflict={()=>setVersion(v=>v+1)}
        existing={{...editing, source: source.value, photos: photos?.[editing.id] }} session={session}
        onExpired={onExpired} formId="staff-edit-place" onBusy={setSavingEdit}
        onCreated={(_,applied) => {
          setEditing(undefined);
          setVersion(v=>v+1);
          setNotice(applied ? text(locale,"Localité modifiée.","Locality updated.") : text(locale, "Modification envoyée dans Contributions, sous « À examiner ».",
            "Changes submitted to Contributions, under Needs review."));
        }} />}
    </StaffPanel>
    <StaffPanel returnFocus={()=>trigger.current?.focus()} open={Boolean(target)} onOpenChange={open => { if (!open && !saving) setTarget(undefined); }} locale={locale}
      title={target?.archived ? text(locale, "Rétablir la fiche", "Restore record") : text(locale, "Archiver la fiche", "Archive record")}
      description={target?.name ?? ""}>
      <p className="mb-4 text-sm text-muted-foreground">{text(locale,
        "La fiche et son UUID sont conservés, sans suppression automatique. Retrouvez-la dans le filtre « Archivées » pour la rétablir. L’édition publiée change uniquement à la prochaine publication.",
        "The record and its UUID are retained with no automatic deletion. Use the Archived filter to restore it. The public edition changes at the next publication.")}</p>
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
