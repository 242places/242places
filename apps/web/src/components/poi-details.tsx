import { useState } from "react";
import { MapPin, X } from "lucide-react";
import { text, type Locale } from "@/lib/i18n";
import { poiDetails, type PointFields } from "@/lib/poi-details";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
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
  const selectClass = "min-h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm";
  return <div className="grid min-w-0 gap-4 text-sm">
    <div className="grid min-w-0 gap-2">
      <label className="grid min-w-0 gap-2 font-medium">{text(locale,"Catégories secondaires","Additional categories")}
        <select className={selectClass} disabled={!category || extra.length>=10} value=""
          onChange={e=>change({...fields,secondaryCategories:[...extra,e.target.value]})}>
          <option value="" disabled>{text(locale,"Ajouter une catégorie","Add a category")}</option>
          {categories.filter(([code])=>code!==category && !extra.includes(code)).map(([code,fr,en])=>
            <option key={code} value={code}>{text(locale,fr,en)}</option>)}
        </select>
      </label>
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
      <label className="grid gap-1">{text(locale,"Type de position","Position type")}
        <select className={selectClass} value={fields.role}
          onChange={e=>change({...fields,role:e.target.value==="entrance"?"entrance":"centre"})}>
          <option value="centre">{text(locale,"Centre","Centre")}</option>
          <option value="entrance">{text(locale,"Entrée","Entrance")}</option>
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" aria-expanded={open} onClick={()=>setOpen(!open)}>
          <MapPin aria-hidden="true"/>{open?text(locale,"Fermer la carte","Close map"):text(locale,"Ouvrir la carte","Open map")}
        </Button>
        {(fields.latitude || fields.longitude) && <Button type="button" variant="ghost"
          onClick={()=>change({...fields,latitude:"",longitude:""})}>{text(locale,"Effacer","Clear")}</Button>}
      </div>
      {open && <PoiMap locale={locale} point={poiDetails(fields)?.location}
        onPick={(lat,lng)=>change({...fields,latitude:lat.toFixed(6),longitude:lng.toFixed(6)})}/>}
    </fieldset>
  </div>;
}
