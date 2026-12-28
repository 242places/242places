import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { text, type Locale } from "@/lib/i18n";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Table, TableHead, TableCell } from "../ui/table";
import type { Category } from "../poi-category";
import { request, ModerationError, type Session } from "./api";
import { StaffPanel, TableSearch, TablePagination } from "./table-tools";

export function Categories({ locale, session, onExpired }: { locale: Locale; session: Session; onExpired: () => void }) {
  const [rows,setRows] = useState<Category[]>();
  const [page,setPage] = useState(1);
  const [query,setQuery] = useState("");
  const [open,setOpen] = useState(false);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const [en,setEn] = useState("");
  const code = en.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
  const add = text(locale,"Ajouter une catégorie","Add a category");
  const failure = text(locale,"Opération impossible. Réessayez.","Unable to complete this action. Try again.");
  useEffect(() => {
    const controller = new AbortController();
    request("/staff/poi-categories",{signal:controller.signal}).then(response => response.json())
      .then(result => setRows(result.items)).catch(reason => {
        if (!controller.signal.aborted) {
          if (reason instanceof ModerationError && reason.status === 401) onExpired();
          else setError(failure);
        }
      });
    return () => controller.abort();
  },[failure,onExpired]);
  const filtered = (rows ?? []).filter(row => [row.code,row.fr,row.en].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="grid gap-4">
    <h1 className="text-2xl font-semibold tracking-tight">{text(locale,"Catégories de lieux","Place categories")}</h1>
    <div className="overflow-hidden rounded-lg border border-border">
      <div className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
        <TableSearch label={text(locale,"Rechercher une catégorie","Search categories")} value={query}
          onChange={value => { setQuery(value); setPage(1); }} />
        {session.member.roles.includes("publisher") && rows && <Button onClick={() => { setEn(""); setError(""); setOpen(true); }}>
          <Plus aria-hidden="true" />{add}</Button>}
      </div>
      {!open && error && <p role="alert" className="p-4 text-destructive">{error}</p>}
      <div className="overflow-x-auto"><Table>
        <thead className="border-y bg-muted/40"><tr><TableHead>Français</TableHead><TableHead>English</TableHead><TableHead>Code</TableHead></tr></thead>
        <tbody className="divide-y">{filtered.slice((page-1)*12,page*12).map(row => <tr key={row.code}>
          <TableCell>{row.fr}</TableCell><TableCell>{row.en}</TableCell><TableCell><code>{row.code}</code></TableCell>
        </tr>)}</tbody>
      </Table></div>
      {rows && !filtered.length && <p className="p-4">{text(locale,"Aucune catégorie","No categories")}</p>}
      {filtered.length > 0 && <TablePagination locale={locale} page={page} total={filtered.length} pageSize={12} onPage={setPage} />}
    </div>
    <StaffPanel open={open} onOpenChange={value => { if (!saving) { setOpen(value); setError(""); } }} locale={locale}
      title={add} description={text(locale,"Le code permanent est généré à partir du nom anglais.","The English name determines the permanent code.")}>
      <form className="grid gap-5 p-5" onSubmit={async event => {
        event.preventDefault();
        const fr = String(new FormData(event.currentTarget).get("fr")).trim();
        setSaving(true);
        try {
          const response = await request("/staff/poi-categories",{method:"POST",
            headers:{"Content-Type":"application/json","x-242places-csrf":session.csrfToken},
            body:JSON.stringify({code,fr,en:en.trim()})});
          const created = await response.json();
          setRows(previous => [created,...(previous ?? [])]);
          setPage(1); setQuery(""); setError(""); setOpen(false);
        } catch (reason) {
          if (reason instanceof ModerationError && reason.status === 401) onExpired();
          else setError(reason instanceof ModerationError && reason.status === 409
            ? text(locale,"Ce code existe déjà.","This code already exists.") : failure);
        } finally { setSaving(false); }
      }}>
        <label>{text(locale,"Nom en français","French name")}<Input name="fr" required maxLength={100} /></label>
        <label>{text(locale,"Nom en anglais","English name")}<Input value={en} required maxLength={100} onChange={event => setEn(event.target.value)} /></label>
        <code className="break-all">{code}</code>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <Button type="submit" disabled={saving || !/^[a-z][a-z0-9-]{0,63}$/.test(code)}>{text(locale,"Créer la catégorie","Create category")}</Button>
      </form>
    </StaffPanel>
  </section>;
}
