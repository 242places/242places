import { RequiredMark } from "@/components/ui/required-mark";
import { text, type Locale } from "@/lib/i18n";

import { useEffect, useId, useState } from "react";

import { Input } from "./ui/input";
import { ChevronDown } from "lucide-react";

export type Category = {code:string; fr:string; en:string};
const fallback = [
  ["market", "Marché", "Market"], ["hospital", "Hôpital", "Hospital"], ["clinic", "Clinique", "Clinic"],
  ["post-office", "Bureau de poste", "Post office"], ["restaurant", "Restaurant", "Restaurant"],
  ["hotel", "Hôtel", "Hotel"],
] as const;

export function useCategories(locale: Locale, staff: boolean, enabled = true) {
  const [items,setItems] = useState<readonly (readonly [string,string,string])[]>(fallback);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetch(staff ? "/staff/poi-categories" : "/v1/poi-categories", {signal:controller.signal})
      .then(response => response.json()).then(result => {
        const rows: Category[] = staff ? result.items : result.data;
        if (rows?.length) setItems(rows.sort((a,b) => a[locale].localeCompare(b[locale],locale))
          .map(({code,fr,en}) => [code,fr,en] as const));
      }).catch(() => { /* Keep the bundled categories available offline. */ });
    return () => controller.abort();
  },[enabled,locale,staff]);
  return items;
}

const fold = (value:string) => value.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();

export function PoiCategory({ locale, value="", change, categories, secondary=false, filter=false, disabled=false }: {
  categories:ReturnType<typeof useCategories>; locale:Locale; value?:string; change:(code:string)=>void;
  secondary?:boolean; filter?:boolean; disabled?:boolean;
}) {
  const id=useId();
  const [query,setQuery]=useState<string>();
  const [active,setActive]=useState(-1);
  const open=query!==undefined;
  const column=locale==="fr"?1:2;
  const selected=categories.find(row=>row[0]===value);
  const label=secondary?text(locale,"Catégories secondaires","Additional categories"):
    filter?text(locale,"Catégorie","Category"):text(locale,"Catégorie du lieu","Place category");
  const all=text(locale,"Toutes les catégories","All categories");
  const needle=fold(query??"");
  const options=categories.filter(row=>fold(row.join(" ")).includes(needle));
  if(filter&&!needle) options.unshift(["",all,all]);
  function close(){setQuery(undefined);setActive(-1);}
  function choose(code:string){change(code);close();}
  return <div className="grid min-w-0 gap-2 text-sm">
    {!filter&&<label htmlFor={id} className="font-medium">{label}{!secondary&&<RequiredMark />}</label>}
    <div className="relative">
      <Input id={id} role="combobox" aria-label={label} autoComplete="off" aria-autocomplete="list"
        aria-required={!secondary&&!filter} disabled={disabled} aria-expanded={open} aria-controls={open?id+"-options":undefined}
        aria-activedescendant={open&&options[active]?id+"-"+active:undefined}
        className="h-10 pr-9" value={query??selected?.[column]??value}
        placeholder={filter?all:text(locale,"Rechercher une catégorie","Search categories")}
        onFocus={()=>setQuery("")} onClick={()=>{if(!open)setQuery("");}}
        onBlur={close} onChange={event=>{setQuery(event.target.value);setActive(-1);}}
        onKeyDown={event=>{
          if(event.key==="Escape"&&open){event.stopPropagation();event.preventDefault();close();}
          if(event.key==="Enter"&&open){
            event.preventDefault();
            if(active<0 && !needle){close();return;}
            const row=options[Math.max(0,active)];
            if(row)choose(row[0]);
          }
          if(event.key==="ArrowDown"||event.key==="ArrowUp"){
            event.preventDefault();
            if(!open)setQuery("");
            const next=event.key==="ArrowDown"?Math.min(active+1,options.length-1):Math.max(active-1,0);
            setActive(next);
            document.getElementById(id+"-"+next)?.scrollIntoView?.({block:"nearest"});
          }
        }}/>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-3 top-3 size-4 text-muted-foreground transition-transform motion-reduce:transition-none" style={{transform:open?"rotate(180deg)":undefined}}/>
    </div>
    {open&&<ul id={id+"-options"} role="listbox" aria-label={label}
      className="m-0 max-h-52 list-none overflow-y-auto overscroll-contain rounded-md border border-border bg-background p-1 shadow-sm motion-safe:animate-in motion-safe:fade-in">
      {options.map(([code,fr,en],index)=><li role="option" aria-selected={code===value} key={code} id={id+"-"+index}
        className={"cursor-pointer rounded px-3 py-2 hover:bg-muted "+(index===active?"bg-muted ":"")+(value===code?"font-semibold":"")}
        onMouseDown={event=>event.preventDefault()} onClick={()=>choose(code)}>{text(locale,fr,en)}</li>)}
      {!options.length&&<li role="presentation" className="px-3 py-2 text-muted-foreground">{text(locale,"Aucune catégorie trouvée","No matching categories")}</li>}
    </ul>}
  </div>;
}
