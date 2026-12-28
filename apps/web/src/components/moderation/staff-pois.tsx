import { useEffect, useRef, useState } from "react";
import { Pencil, MapPin, Plus, Archive } from "lucide-react";
import { text, type Locale } from "@/lib/i18n";
import { Button } from "../ui/button";
import { TableHead, TableCell } from "../ui/table";
import { useCategories } from "../poi-category";
import { PhotoStack } from "./photo-stack";
import type { PhotoThumbnail } from "@/lib/place-photo";
import { Input } from "../ui/input";
import { contributionPhotoUrl, request, ModerationError, type Session } from "./api";
import { StaffPanel, StaffTable, TableSearch } from "./table-tools";
import { resetReviewFilters, StaffPlacePanel, type PoiRecord } from "./place-draft";

export function StaffPois({locale,session,onExpired,photos}:{photos?:Record<string,PhotoThumbnail[]>;locale:Locale;session:Session;onExpired:()=>void}) {
  const [page,setPage] = useState(1);
  const [query,setQuery] = useState("");
  const [result,setResult] = useState<{items:PoiRecord[];total:number}>();
  const [failed,setFailed] = useState(false);
  const [editing,setEditing] = useState<PoiRecord>();
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const [adding,setAdding] = useState(false);
  const [withdraw,setWithdraw] = useState<PoiRecord>();
  const [error,setError] = useState("");
  const [version,reload] = useState(0);
  const attempt = useRef<{reason:string;id:string} | undefined>(undefined);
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
  },[page,query,onExpired,version]);
  const title = text(locale,"Lieux approuvés","Approved points of interest");
  const add = text(locale,"Ajouter un lieu","Add a point of interest");
  const cancel = text(locale,"Annuler","Cancel");
  function search(value:string) { setQuery(value); setPage(1); }
  function close() { setEditing(undefined); setAdding(false); setWithdraw(undefined); }
  function start(button:HTMLButtonElement) {
    trigger.current=button;
    setNotice(""); setError(""); attempt.current=undefined;
  }
  async function submitWithdrawal(item:PoiRecord,reason:string) {
    if (!reason) return;
    if (attempt.current?.reason!==reason) attempt.current={reason,id:crypto.randomUUID()};
    setBusy(true); setError("");
    try {
      await request("/staff/places/drafts",{
        method:"POST", headers:{"Content-Type":"application/json","x-242places-csrf":session.csrfToken},
        body:JSON.stringify({requestId:attempt.current.id,type:"withdraw-poi",poiId:item.id,baseRevision:item.revision,
          title:item.name,parentId:item.parentId,category:item.category,source:item.source,description:reason}),
      });
      resetReviewFilters();
      close();
      setNotice(text(locale,"Retrait envoyé dans Contributions pour vérification.","Withdrawal submitted to Contributions for review."));
    } catch(reason) {
      if(reason instanceof ModerationError && reason.status===401) onExpired();
      else setError(text(locale,"Impossible de demander le retrait. Réessayez.","Could not request withdrawal. Try again."));
    } finally { setBusy(false); }
  }
  return <>
    <h1 className="mb-5 text-2xl font-semibold tracking-tight">{title}</h1>
    {notice && <p role="status" className="mb-4 rounded-md bg-muted/50 px-4 py-3 text-sm">{notice}</p>}
    <StaffTable locale={locale} title={title} columns={4} query={query} clear={()=>search("")}
      failed={failed} retry={()=>reload(v=>v+1)} empty={text(locale,"Aucun lieu approuvé","No approved places")}
      page={page} total={result?.total} onPage={setPage}
      toolbar={<>
        <TableSearch label={text(locale,"Lieu ou localité","Place or locality")} value={query} onChange={search}/>
        <Button className="ml-auto" onClick={e=>{start(e.currentTarget);setAdding(true);}}><Plus aria-hidden="true"/>{add}</Button>
      </>}
      headings={<>
        <TableHead>{text(locale,"Lieu","Place")}</TableHead>
        <TableHead className="hidden sm:table-cell">{text(locale,"Catégorie","Category")}</TableHead>
        <TableHead>GPS</TableHead><TableHead className="w-px"><span className="sr-only">Actions</span></TableHead>
      </>}>
      {result?.items.map(item=>{
        const category=categories.find(row=>row[0]===item.category)?.[locale==="fr"?1:2] ?? item.category;
        const gallery=[...(photos?.[item.id] ?? []),...(item.photos ?? []).map(({id,slot})=>({
          id:id+"-"+slot, src:contributionPhotoUrl(id,slot),
        }))];
        return <tr className="hover:bg-muted/40" key={item.id}>
          <TableCell className="wrap-anywhere font-medium"><div className="flex items-center gap-2">
            <PhotoStack locale={locale} name={item.name} photos={gallery}/>
            <div>{item.name}<p className="text-xs font-normal text-muted-foreground">{item.parent}<span className="sm:hidden"> · {category}</span></p></div>
          </div></TableCell>
          <TableCell className="hidden sm:table-cell">{category}</TableCell>
          <TableCell>{item.location?<span title={item.location.latitude+", "+item.location.longitude}>
            <MapPin className="size-4" aria-hidden="true"/><span className="sr-only">{text(locale,"Renseigné","Recorded")}</span></span>:"—"}</TableCell>
          <TableCell className="whitespace-nowrap px-1 text-right sm:px-4">
            <Button variant="ghost" size="icon" className="size-10" title={text(locale,"Modifier","Edit")}
              aria-label={text(locale,"Modifier ","Edit ")+item.name} onClick={e=>{start(e.currentTarget);setEditing(item);}}>
              <Pencil aria-hidden="true"/></Button>
            <Button variant="ghost" size="icon" className="size-10" title={text(locale,"Retirer","Withdraw")}
              aria-label={text(locale,"Retirer ","Withdraw ")+item.name} onClick={e=>{start(e.currentTarget);setWithdraw(item);}}>
              <Archive aria-hidden="true"/></Button>
          </TableCell>
        </tr>;
      })}
    </StaffTable>
    <StaffPanel locale={locale} title={adding?add:text(locale,"Modifier le lieu","Edit place")} open={adding||!!editing}
      onOpenChange={open=>{if(!open&&!busy)close();}} returnFocus={()=>trigger.current?.focus()}
      description={text(locale,"Le brouillon sera soumis à la revue éditoriale.","The draft will be submitted for editorial review.")}
      footer={<><Button variant="ghost" disabled={busy} onClick={close}>{cancel}</Button>
        <Button form="edit-poi" type="submit" disabled={busy}>{adding?text(locale,"Créer le brouillon","Create draft"):text(locale,"Soumettre la modification","Submit changes")}</Button></>}>
      {(adding||editing) && <StaffPlacePanel poi record={editing} locale={locale} session={session} formId="edit-poi"
        onBusy={setBusy} onExpired={onExpired} onCreated={()=>{close();setNotice(adding
          ?text(locale,"Lieu envoyé dans Contributions pour vérification.","Place submitted to Contributions for review.")
          :text(locale,"Modification envoyée dans Contributions pour vérification.","Change submitted to Contributions for review."));}}/>}
    </StaffPanel>
    <StaffPanel locale={locale} open={!!withdraw} onOpenChange={open=>{if(!open&&!busy)close();}}
      returnFocus={()=>trigger.current?.focus()} title={text(locale,"Retirer ","Withdraw ")+withdraw?.name}
      description={text(locale,"Le lieu sera retiré après approbation dans Contributions. Son historique sera conservé.",
        "The place will be withdrawn after approval in Contributions. Its history will be preserved.")}
      footer={<><Button variant="ghost" disabled={busy} onClick={close}>{cancel}</Button>
        <Button form="withdraw-poi" type="submit" disabled={busy}>{text(locale,"Demander le retrait","Request withdrawal")}</Button></>}>
      <form id="withdraw-poi" onSubmit={event=>{
        event.preventDefault();
        if(withdraw) void submitWithdrawal(withdraw,String(new window.FormData(event.currentTarget).get("reason")).trim());
      }}>
        <label className="grid gap-2 text-sm font-medium">{text(locale,"Motif du retrait","Reason for withdrawal")}
          <Input name="reason" required pattern={".*\\S.*"} maxLength={500}/></label>
        {error&&<p role="alert">{error}</p>}
      </form>
    </StaffPanel>
  </>;
}
