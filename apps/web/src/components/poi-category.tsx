import { text, type Locale } from "@/lib/i18n";

export const categories = [
  ["market", "Marché", "Market"], ["hospital", "Hôpital", "Hospital"], ["clinic", "Clinique", "Clinic"],
  ["post-office", "Bureau de poste", "Post office"], ["restaurant", "Restaurant", "Restaurant"],
] as const;

export function PoiCategory({ locale, value, change }: { locale: Locale; value?: string; change?: (value: string) => void }) {
  return <label className="grid gap-2">{text(locale,"Catégorie du lieu","Place category")}
    <select name="category" required className="min-h-11 rounded-md border bg-background px-3"
      value={value} onChange={change && (event => change(event.target.value))}>
      <option value="">{text(locale,"Choisir une catégorie","Choose a category")}</option>
      {categories.map(([code,fr,en]) => <option key={code} value={code}>{text(locale,fr,en)}</option>)}
    </select>
  </label>;
}
