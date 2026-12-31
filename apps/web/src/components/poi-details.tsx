import { useState } from "react";
import { MapPin, X } from "lucide-react";
import { text, type Locale } from "@/lib/i18n";
import { poiDetails, type PointFields } from "@/lib/poi-details";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { PoiCategory } from "./poi-category";
import { PoiMap } from "./poi-map";

export function gpsError(locale:Locale) {
  return text(locale,"Renseignez la latitude (−90 à 90) et la longitude (−180 à 180), ou laissez les deux champs vides.",
    "Enter latitude (−90 to 90) and longitude (−180 to 180), or leave both fields blank.");
}

export function PoiFields({locale,fields,change,category,categories}:{
  locale:Locale; fields:PointFields; change:(value:PointFields)=>void; category?:string;
  categories:readonly (readonly [string,string,string])[];
}) {
  const [open,setOpen] = useState(false);
  const extra = fields.secondaryCategories;
  const label = (code:string) => categories.find(row=>row[0]===code)?.[locale==="fr"?1:2] ?? code;
  const [mounted,setMounted]=useState(false);
  return <div className="grid min-w-0 gap-4 text-sm">
    <div className="grid min-w-0 gap-2">
      <PoiCategory secondary locale={locale} disabled={!category||extra.length>=10}
        categories={categories.filter(([code])=>code!==category&&!extra.includes(code))}
        change={code=>change({...fields,secondaryCategories:[...extra,code]})}/>
      <div className="flex flex-wrap gap-1">{extra.map(code=><Button type="button" key={code} variant="secondary" size="sm"
        aria-label={text(locale,"Retirer ","Remove ")+label(code)}
        onClick={()=>change({...fields,secondaryCategories:extra.filter(item=>item!==code)})}>{label(code)}<X aria-hidden="true"/></Button>)}</div>
    </div>
    <label className="grid gap-2 font-medium">{text(locale,"Adresse","Address")}
      <Input maxLength={300} value={fields.address} onChange={e=>change({...fields,address:e.target.value})}
        placeholder={text(locale,"Rue, numéro ou repère (facultatif)","Street, number or landmark (optional)")}/>
    </label>
    <fieldset className="grid min-w-0 gap-3 rounded-lg border border-border p-3">
      <legend className="px-1 font-medium">{text(locale,"Localisation GPS (facultative)","GPS location (optional)")}</legend>
      <div className="grid min-w-0 grid-cols-2 gap-3">
        {(["latitude","longitude"] as const).map(key=><label key={key} className="grid min-w-0 gap-1">
          {key==="latitude"?"Latitude":"Longitude"}
          <Input inputMode="text" autoComplete="off" className="min-w-0" value={fields[key]}
            onChange={e=>change({...fields,[key]:e.target.value})}/>
        </label>)}
      </div>
      <fieldset>
        <legend className="mb-2 font-medium">{text(locale,"Type de position","Position type")}</legend>
        <div className="grid grid-cols-2 rounded-lg bg-muted p-1">
          {(["centre","entrance"] as const).map(role=><label key={role}
            className={"relative cursor-pointer rounded-md py-2 text-center transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring "+
              (fields.role===role?"bg-background font-medium shadow-sm":"text-muted-foreground hover:text-foreground")}>
            <input type="radio" name="position-role" className="absolute inset-0 size-full cursor-pointer opacity-0" checked={fields.role===role} onChange={()=>change({...fields,role})}/>
            {role==="centre"?text(locale,"Centre","Centre"):text(locale,"Entrée","Entrance")}
          </label>)}
        </div>
      </fieldset>
      <p className="text-xs text-muted-foreground">{fields.role==="centre"
        ?text(locale,"Le repère indique le centre du lieu.","The pin marks the center of the place.")
        :text(locale,"Le repère indique où entrer.","The pin marks the entrance.")}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" aria-expanded={open} onClick={()=>{setMounted(true);setOpen(!open);}}>
          <MapPin aria-hidden="true"/>{open?text(locale,"Fermer la carte","Close map"):text(locale,"Ouvrir la carte","Open map")}
        </Button>
        {(fields.latitude || fields.longitude) && <Button type="button" variant="ghost"
          onClick={()=>change({...fields,latitude:"",longitude:""})}>{text(locale,"Effacer","Clear")}</Button>}
      </div>
      <div inert={!open} className={"grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none "+
        (open?"grid-rows-[1fr] opacity-100":"grid-rows-[0fr] opacity-0")}>
        <div className="overflow-hidden"><div className="grid gap-2">
      {mounted && <PoiMap locale={locale} point={poiDetails(fields)?.location}
        onPick={(lat,lng)=>change({...fields,latitude:lat.toFixed(6),longitude:lng.toFixed(6)})}/>}
        </div></div>
      </div>
    </fieldset>
  </div>;
}
