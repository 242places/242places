import { useEffect, useRef, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { RequiredMark } from "@/components/ui/required-mark";
import { text, type Locale } from "@/lib/i18n";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { TableHead, TableCell } from "../ui/table";
import type { Category } from "../poi-category";
import { request, ModerationError, type Session } from "./api";
import { StaffPanel, TableSearch, StaffTable } from "./table-tools";

type Action = {kind:"create"} | {kind:"edit"|"delete"; row:Category};

export function Categories({ locale, session, onExpired }: { locale: Locale; session: Session; onExpired: () => void }) {
  const [rows,setRows] = useState<Category[]>();
  const [page,setPage] = useState(1);
  const [query,setQuery] = useState("");
  const [action,setAction] = useState<Action>();
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const [failed,setFailed] = useState(false);
  const [version,reload] = useState(0);
  const [notice,setNotice] = useState("");
  const [name,setName] = useState("");
  const trigger=useRef<HTMLButtonElement>(null);
  const publisher=session.member.roles.includes("publisher");
  const [custom,setCustom]=useState<string>();
  const code = action && action.kind!=="create" ? action.row.code :
    custom ?? name.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").slice(0,64).replace(/^-|-$/g,"");
  const valid=/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(code);
  const title=text(locale,"Catégories de lieux","Place categories");
  const add=text(locale,"Ajouter une catégorie","Add a category");
  const deleting=action?.kind==="delete";
  const edit=action?.kind==="edit";
  const endpoint="/staff/poi-categories";
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    request(endpoint,{signal:controller.signal}).then(response => response.json())
      .then(result => {if(!controller.signal.aborted)setRows(result.items);}).catch(reason => {
        if (!controller.signal.aborted) {
          if (reason instanceof ModerationError && reason.status === 401) onExpired();
          else setFailed(true);
        }
      });
    return () => controller.abort();
  },[version,onExpired]);
  function start(button:HTMLButtonElement,next:Action) {
    trigger.current=button;
    setNotice(""); setError(""); setAction(next);
    setCustom(undefined);
    setName(next.kind==="create"?"":next.row[locale]);
  }
  function search(value:string) {setQuery(value);setPage(1);}
  const filtered = (rows ?? []).filter(row => [row.code,row.fr,row.en].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const current=Math.min(page,Math.max(1,Math.ceil(filtered.length/12)));
  async function save() {
    setSaving(true);setError("");
    const headers={"x-242places-csrf":session.csrfToken};
    try {
      if(deleting) {
        await request(endpoint+"/"+code,{method:"DELETE",headers});
        setRows(rows?.filter(row=>row.code!==code));
        setPage(Math.max(1,Math.min(current,Math.ceil((filtered.length-1)/12))));
        setNotice(text(locale,"Catégorie supprimée.","Category deleted."));
      } else {
        const response=await request(edit?endpoint+"/"+code:endpoint,{
          method:edit?"PATCH":"POST",headers:{...headers,"Content-Type":"application/json"},
          body:JSON.stringify(edit?{locale,name:name.trim()}:{code,name:name.trim()}),
        });
        if(edit) {
          setRows(rows?.map(row=>row.code===code?{...row,[locale]:name.trim()}:row));
          setNotice(text(locale,"Catégorie modifiée.","Category updated."));
        } else {
          const created=await response.json();
          setRows([created,...(rows??[])]); search("");
          setNotice(text(locale,"Catégorie créée.","Category created."));
        }
      }
      setAction(undefined);
    } catch(reason) {
      const status=reason instanceof ModerationError?reason.status:0;
      if(status===401)onExpired();
      else if(status===409)setError(deleting
        ?text(locale,"Cette catégorie est utilisée par un lieu ou une proposition en attente. Retirez ses liens avant de la supprimer.",
          "This category is used by a place or pending proposal. Remove its links first.")
        :text(locale,"Ce code existe déjà. Choisissez un autre code.","This code already exists. Choose a different code."));
      else setError(status===404?text(locale,"Cette catégorie n’existe plus.","This category no longer exists.")
        :text(locale,"Opération impossible. Réessayez.","Unable to complete this action. Try again."));
    } finally {setSaving(false);}
  }
  return <>
    <h1 id="category-heading" tabIndex={-1} className="mb-5 text-2xl font-semibold tracking-tight">{title}</h1>
    {notice && <p role="status" className="mb-4 rounded-md bg-muted/50 px-4 py-3 text-sm">{notice}</p>}
    <StaffTable locale={locale} title={title} columns={publisher?3:2} query={query} clear={()=>search("")}
      failed={failed} retry={()=>reload(v=>v+1)} empty={text(locale,"Aucune catégorie","No categories")}
      total={rows && filtered.length} page={current} onPage={setPage}
      toolbar={<>
        <TableSearch label={text(locale,"Rechercher une catégorie","Search categories")} value={query} onChange={search}/>
        {publisher && <Button className="ml-auto" disabled={!rows} onClick={e=>start(e.currentTarget,{kind:"create"})}>
          <Plus aria-hidden="true"/>{add}</Button>}
      </>}
      headings={<><TableHead>{text(locale,"Nom","Name")}</TableHead><TableHead>Code</TableHead>
        {publisher&&<TableHead className="w-px"><span className="sr-only">Actions</span></TableHead>}</>}>
      {filtered.slice((current-1)*12,current*12).map(row=><tr key={row.code} className="hover:bg-muted/40">
        <TableCell className="wrap-anywhere font-medium">{row[locale]}</TableCell>
        <TableCell className="wrap-anywhere text-muted-foreground">{row.code}</TableCell>
        {publisher&&<TableCell className="whitespace-nowrap px-1 text-right sm:px-4">
          <Button variant="ghost" size="icon" className="size-10" title={text(locale,"Modifier","Edit")}
            aria-label={text(locale,"Modifier ","Edit ")+row[locale]} onClick={e=>start(e.currentTarget,{kind:"edit",row})}>
            <Pencil aria-hidden="true"/></Button>
          <Button variant="ghost" size="icon" className="size-10" title={text(locale,"Supprimer","Delete")}
            aria-label={text(locale,"Supprimer ","Delete ")+row[locale]} onClick={e=>start(e.currentTarget,{kind:"delete",row})}>
            <Trash2 aria-hidden="true"/></Button>
        </TableCell>}
      </tr>)}
    </StaffTable>
    <StaffPanel open={!!action} onOpenChange={value=>{if(!saving&&!value)setAction(undefined);}} locale={locale}
      returnFocus={()=>{if(trigger.current?.isConnected)trigger.current.focus();else document.getElementById("category-heading")?.focus();}}
      title={deleting?text(locale,"Supprimer ","Delete ")+name:edit?text(locale,"Modifier la catégorie","Edit category"):add}
      description={deleting?text(locale,"Cette action est définitive. Seules les catégories inutilisées peuvent être supprimées.","Only unused categories can be permanently deleted.")
        :edit?text(locale,"Seul le nom français sera modifié. Le code reste identique.","Only the English name will change. The code stays the same.")
        :text(locale,"Le nom sera utilisé dans les deux langues jusqu’à sa traduction. Le code est permanent.","Both languages will use this name until translated. The code is permanent.")}
      footer={<><Button variant="ghost" disabled={saving} onClick={()=>setAction(undefined)}>{text(locale,"Annuler","Cancel")}</Button>
        <Button form="category-form" type="submit" disabled={saving||!valid||!name.trim()} variant={deleting?"destructive":"default"}>
          {deleting?text(locale,"Confirmer la suppression","Confirm deletion"):edit?text(locale,"Enregistrer","Save"):text(locale,"Créer la catégorie","Create category")}
        </Button></>}>
      <form id="category-form" className="grid gap-3" onSubmit={event=>{event.preventDefault();void save();}}>
        {!deleting&&<label className="grid gap-2 text-sm font-medium"><span >{text(locale,"Nom de la catégorie","Category name")}<RequiredMark /></span>
          <Input value={name} required maxLength={100} onChange={event=>setName(event.target.value)}/></label>}
        {action?.kind==="create"?<div className="grid gap-2">
          <label htmlFor="category-code" className="text-sm font-medium">Code<RequiredMark /></label>
          <Input id="category-code" value={code} required maxLength={64} onChange={e=>setCustom(e.target.value)}/>
          <p className="text-xs text-muted-foreground">{text(locale,"Modifiable avant la création uniquement.","Editable only before creation.")}</p>
          {custom!==undefined&&<Button type="button" variant="outline" onClick={()=>setCustom(undefined)}>{text(locale,"Régénérer le code","Regenerate code")}</Button>}
        </div>:code&&<p className="break-all text-sm text-muted-foreground">Code · {code}</p>}
        {!valid&&name.trim()&&<p role="alert">{text(locale,"Utilisez des minuscules sans accents, des chiffres et des tirets. Commencez par une lettre.","Use lowercase letters, digits and hyphens. Start with a letter.")}</p>}
        {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      </form>
    </StaffPanel>
  </>;
}
