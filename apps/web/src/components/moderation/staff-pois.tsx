import { useEffect, useRef, useState } from "react";
import { Pencil, MapPin } from "lucide-react";
import { text, type Locale } from "@/lib/i18n";
import { Button } from "../ui/button";
import { Table, TableHead, TableCell } from "../ui/table";
import { useCategories } from "../poi-category";
import { request, ModerationError, type Session } from "./api";
import { StaffPanel, TablePagination, TableSearch } from "./table-tools";
import { StaffPlacePanel, type PoiRecord } from "./place-draft";

export function StaffPois({locale,session,onExpired}:{locale:Locale;session:Session;onExpired:()=>void}) {
  const [page,setPage] = useState(1);
  const [query,setQuery] = useState("");
  const [result,setResult] = useState<{items:PoiRecord[];total:number}>();
  const [failed,setFailed] = useState(false);
  const [editing,setEditing] = useState<PoiRecord>();
  const [busy,setBusy] = useState(false);
  const [sent,setSent] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const categories = useCategories(locale,true);
  useEffect(()=>{
    const controller=new AbortController();
    setResult(undefined); setFailed(false);
    const timer=setTimeout(()=>{
      const params=new URLSearchParams({q:query.trim(),page:String(page)});
      request("/staff/pois?"+params,{signal:controller.signal}).then(r=>r.json()).then(data=>{
        if (!controller.signal.aborted) setResult(data);
      }).catch(error=>{
        if (controller.signal.aborted) return;
        if (error instanceof ModerationError && error.status===401) onExpired();
        else setFailed(true);
      });
    },200);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[page,query,onExpired]);
  return <>
    <h1 className="mb-5 text-2xl font-semibold tracking-tight">{text(locale,"Lieux approuvés","Approved points of interest")}</h1>
    {sent && <p role="status" className="mb-4 rounded-md bg-muted p-3 text-sm">{text(locale,
      "Modification envoyée dans Contributions pour vérification.","Change submitted to Contributions for review.")}</p>}
    <div className="overflow-hidden rounded-lg border">
      <div className="p-3"><TableSearch label={text(locale,"Rechercher un lieu ou sa localité","Search places or localities")}
        value={query} onChange={value=>{setQuery(value);setPage(1);}}/></div>
      <Table>
        <thead className="border-y bg-muted/50"><tr>
          <TableHead>{text(locale,"Lieu","Place")}</TableHead><TableHead className="hidden sm:table-cell">{text(locale,"Catégorie","Category")}</TableHead>
          <TableHead>GPS</TableHead><TableHead><span className="sr-only">Actions</span></TableHead>
        </tr></thead>
        <tbody className="divide-y">{result?.items.map(item=><tr key={item.id}>
          <TableCell className="wrap-anywhere font-medium">{item.name}<p className="text-xs font-normal text-muted-foreground">{item.parent}</p></TableCell>
          <TableCell className="hidden sm:table-cell">{categories.find(row=>row[0]===item.category)?.[locale==="fr"?1:2] ?? item.category}</TableCell>
          <TableCell>{item.location?<span title={item.location.latitude+", "+item.location.longitude}>
            <MapPin className="size-4" aria-hidden="true"/><span className="sr-only">{text(locale,"Renseigné","Recorded")}</span></span>:"—"}</TableCell>
          <TableCell className="text-right"><Button type="button" variant="ghost" size="icon" className="size-10"
            aria-label={text(locale,"Modifier ","Edit ")+item.name} onClick={e=>{trigger.current=e.currentTarget;setSent(false);setEditing(item);}}>
            <Pencil aria-hidden="true"/></Button></TableCell>
        </tr>)}</tbody>
      </Table>
      {failed ? <p className="p-4" role="alert">{text(locale,"Chargement impossible.","Could not load places.")}</p>
        : !result?.items.length && <p role="status" className="p-4 text-sm">{result?text(locale,"Aucun lieu approuvé","No approved places"):text(locale,"Chargement…","Loading…")}</p>}
      {result && result.total>0 && <TablePagination locale={locale} total={result.total} page={page} pageSize={12} onPage={setPage}/>}
    </div>
    <StaffPanel locale={locale} title={text(locale,"Modifier le lieu","Edit place")} open={!!editing}
      onOpenChange={open=>{if(!open&&!busy)setEditing(undefined);}} returnFocus={()=>trigger.current?.focus()}
      description={text(locale,"La modification sera soumise à la revue éditoriale.","The change requires editorial review.")}
      footer={<><Button variant="ghost" disabled={busy} onClick={()=>setEditing(undefined)}>{text(locale,"Annuler","Cancel")}</Button>
        <Button form="edit-poi" type="submit" disabled={busy}>{text(locale,"Soumettre la modification","Submit changes")}</Button></>}>
      {editing && <StaffPlacePanel poi record={editing} locale={locale} session={session} formId="edit-poi"
        onBusy={setBusy} onExpired={onExpired} onCreated={()=>{setEditing(undefined);setSent(true);}}/>}
    </StaffPanel>
  </>;
}
