import { text, type Locale } from "@/lib/i18n";

import { useEffect, useState } from "react";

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

export function PoiCategory({ locale, value, change, categories }: { categories:ReturnType<typeof useCategories>; locale: Locale; value?: string; change?: (value: string) => void }) {
  return <label className="grid gap-2">{text(locale,"Catégorie du lieu","Place category")}
    <select name="category" required className="min-h-11 rounded-md border bg-background px-3"
      value={value} onChange={change && (event => change(event.target.value))}>
      <option value="">{text(locale,"Choisir une catégorie","Choose a category")}</option>
      {categories.map(([code,fr,en]) => <option key={code} value={code}>{text(locale,fr,en)}</option>)}
    </select>
  </label>;
}
