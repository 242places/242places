"use client";

import { focusOverlayHeading } from "@/components/ui/overlay-focus";
import * as Dialog from "@radix-ui/react-dialog";
import { Plus } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { StaffPanel, TablePagination, TableSearch, TableViews } from "./table-tools";
import { Table, TableCell, TableHead } from "@/components/ui/table";
import { text, type Locale } from "@/lib/i18n";
import { ModerationError, request, type Session } from "./api";

type ManagedRole = "reviewer" | "publisher";
type Member = {
  id: string;
  email: string;
  roles: Array<ManagedRole | "access-admin">;
  revokedAt: string | null;
};
type ListState = { type: "loading" | "error" } | { type: "ready"; members: Member[] };

export function StaffAccessPanel({ locale, session, onExpired }: {
  locale: Locale;
  session: Session;
  onExpired: () => void;
}) {
  const [list, setList] = useState<ListState>({ type: "loading" });
  const [version, setVersion] = useState(0);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [page, setPage] = useState(1);
  const addTrigger = useRef<HTMLButtonElement>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ManagedRole>("reviewer");
  const [pending, setPending] = useState(false);
  const [target, setTarget] = useState<Member>();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const action = useRef<HTMLButtonElement>(null);
  const roles = {
    reviewer: text(locale, "Relecture", "Review"),
    publisher: text(locale, "Publication", "Publishing"),
    "access-admin": text(locale, "Gestion des accès", "Access management"),
  };

  const [filtersReady, setFiltersReady] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setQuery((params.get("aq") ?? "").slice(0, 100));
    const role = params.get("ar");
    if (role && ["reviewer", "publisher", "access-admin"].includes(role)) setRoleFilter(role);
    const rawPage = params.get("ap");
    if (rawPage && /^[1-9]\d{0,5}$/.test(rawPage)) setPage(Number(rawPage));
    setFiltersReady(true);
  }, []);
  useEffect(() => {
    if (!filtersReady) return;
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries({
      aq: query.trim(), ar: roleFilter === "all" ? "" : roleFilter, ap: page > 1 ? String(page) : "",
    })) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(window.history.state, "", url);
  }, [filtersReady, query, roleFilter, page]);
  useEffect(() => {
    const controller = new AbortController();
    request("/staff/access", { signal: controller.signal })
      .then((response) => response.json() as Promise<{ members: Member[] }>)
      .then(
        ({ members }) => { if (!controller.signal.aborted) setList({ type: "ready", members }); },
        (failure: unknown) => {
          if (controller.signal.aborted) return;
          if (failure instanceof ModerationError && failure.status === 401) onExpired();
          else setList({ type: "error" });
        },
      );
    return () => controller.abort();
  }, [onExpired, version]);

  async function change(path: string, method: "POST" | "PATCH", payload: object, confirmation: string) {
    if (pending) return false;
    setPending(true);
    setError("");
    setNotice("");
    try {
      await request(path, {
        method,
        headers: { "Content-Type": "application/json", "x-242places-csrf": session.csrfToken },
        body: JSON.stringify(payload),
      });
      setNotice(confirmation);
      setVersion((value) => value + 1);
      return true;
    } catch (failure) {
      if (failure instanceof ModerationError && failure.status === 401) onExpired();
      else setError(failure instanceof ModerationError && failure.status === 403
        ? text(locale, "Ce compte ne peut pas être modifié depuis cet espace.", "This account cannot be changed here.")
        : text(locale, "La modification a échoué. Réessayez.", "The change could not be saved. Try again."));
      return false;
    } finally {
      setPending(false);
    }
  }

  async function authorize(event: FormEvent) {
    event.preventDefault();
    const normalized = email.trim();
    if (!normalized) return;
    if (await change("/staff/access", "POST", { email: normalized, roles: [role] },
      text(locale, "Accès enregistré.", "Access saved."))) { setEmail(""); setAdding(false); }
  }

  async function changeStatus() {
    if (!target) return;
    const revoked = !target.revokedAt;
    const confirmation = revoked ? text(locale, "Accès révoqué.", "Access revoked.")
      : text(locale, "Accès rétabli.", "Access restored.");
    if (await change("/staff/access/" + encodeURIComponent(target.id), "PATCH", { revoked }, confirmation)) setTarget(undefined);
  }

  const filtered = list.type === "ready" ? list.members.filter(member =>
    member.email.toLowerCase().includes(query.trim().toLowerCase())
      && (roleFilter === "all" || member.roles.some(role => role === roleFilter))) : [];
  const currentPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / 12)));
  const emailParts = /^([^@\s]+)@([^@\s]*)$/.exec(email);
  const gmailDomain = "gmail.com";
  const gmailSuggestion = emailParts && emailParts[2].length < gmailDomain.length
    && gmailDomain.startsWith(emailParts[2].toLowerCase()) ? emailParts[1] + "@" + gmailDomain : "";
  return (
    <section className="min-w-0 space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{text(locale, "Accès", "Access")}</h1>
        <p className="text-sm text-muted-foreground">
          {text(locale, "Comptes Google autorisés à accéder au back-office.", "Google accounts allowed to use the back office.")}
        </p>
      </div>
      <StaffPanel open={adding} onOpenChange={open => {
        if (!pending) { setAdding(open); setError(""); if (!open) { setEmail(""); setRole("reviewer"); } }
      }} locale={locale} returnFocus={() => addTrigger.current?.focus()}
        title={text(locale, "Ajouter un compte", "Add account")}
        description={text(locale, "Utilisez l’adresse Google de la personne.", "Use the person’s Google email address.")}
        footer={<>
          <Button type="button" variant="ghost" disabled={pending} onClick={() => { setAdding(false); setEmail(""); setRole("reviewer"); setError(""); }}>
            {text(locale, "Annuler", "Cancel")}
          </Button>
          <Button type="submit" form="staff-add-account" disabled={pending || !email.trim()} className="min-h-10">
            {text(locale, "Ajouter le compte", "Add account")}
          </Button>
        </>}>
      <form id="staff-add-account" className="space-y-4" onSubmit={(event) => void authorize(event)}>
        <div className="space-y-1.5">
          <label className="text-sm font-medium" htmlFor="staff-access-email">{text(locale, "Adresse Google", "Google email address")}</label>
          <Input id="staff-access-email" type="email" value={email} required maxLength={254}
            autoCapitalize="none" spellCheck={false} aria-describedby={gmailSuggestion ? "staff-gmail-suggestion" : undefined}
            className="min-h-10" onChange={(event) => setEmail(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Tab" && !event.shiftKey && gmailSuggestion) setEmail(gmailSuggestion);
            }} />
          {gmailSuggestion && <div id="staff-gmail-suggestion" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Button type="button" variant="ghost" size="sm" tabIndex={-1} className="h-8 max-w-full justify-start truncate px-2"
              onClick={event => { setEmail(gmailSuggestion); event.currentTarget.closest("form")?.querySelector<HTMLElement>("#staff-access-role")?.focus(); }}>
              {gmailSuggestion}
            </Button>
            <span>{text(locale, "Tab pour compléter", "Tab to complete")}</span>
          </div>}
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium" htmlFor="staff-access-role">{text(locale, "Rôle", "Role")}</label>
          <Select value={role} onValueChange={(value) => setRole(value as ManagedRole)}>
            <SelectTrigger id="staff-access-role" className="h-10 w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="reviewer">{roles.reviewer}</SelectItem>
              <SelectItem value="publisher">{roles.publisher}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </form>
        {error && !target && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
      </StaffPanel>
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {error && !target && !adding && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {list.type === "loading" && <Skeleton className="h-36 rounded-lg" aria-label={text(locale, "Chargement des accès", "Loading access")} />}
      {list.type === "error" && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm">{text(locale, "Impossible de charger les accès.", "Access could not be loaded.")}</p>
          <Button type="button" variant="outline" className="min-h-10" onClick={() => {
            setList({ type: "loading" });
            setVersion((value) => value + 1);
          }}>{text(locale, "Réessayer", "Try again")}</Button>
        </div>
      )}
      {list.type === "ready" && <>
        <TableViews label={text(locale, "Filtrer par rôle", "Filter by role")} value={roleFilter} options={[
          { value: "all", label: text(locale, "Tous les rôles", "All roles") },
          ...Object.entries(roles).map(([value, label]) => ({ value, label })),
        ]} onChange={value => { setRoleFilter(value); setPage(1); }} />
        <div className="overflow-hidden rounded-lg border border-border">
          <div className="flex flex-wrap items-center gap-2 p-3">
            <TableSearch label={text(locale, "Rechercher un compte", "Search accounts")} value={query}
              onChange={value => { setQuery(value); setPage(1); }} />
            <Button ref={addTrigger} onClick={() => { setAdding(true); setError(""); }} className="ml-auto min-h-10">
              <Plus aria-hidden="true" /> {text(locale, "Ajouter", "Add")}
            </Button>
          </div>
          <div className="overflow-x-auto"><Table className="min-w-[29rem]">
            <caption className="sr-only">{text(locale, "Comptes autorisés", "Authorized accounts")}</caption>
            <thead className="bg-muted/50">
              <tr>
                <TableHead>{text(locale, "Compte", "Account")}</TableHead>
                <TableHead>{text(locale, "Rôles", "Roles")}</TableHead>
                <TableHead>{text(locale, "État", "Status")}</TableHead>
                <TableHead><span className="sr-only">{text(locale, "Actions", "Actions")}</span></TableHead>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.slice((currentPage - 1) * 12, currentPage * 12).map((member) => (
                <tr key={member.id}>
                  <TableCell className="font-medium break-all">{member.email}</TableCell>
                  <TableCell>{member.roles.map((key) => roles[key]).join(", ")}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {member.revokedAt ? text(locale, "Révoqué", "Revoked") : text(locale, "Autorisé", "Authorized")}
                  </TableCell>
                  <TableCell className="text-right">
                    {member.roles.includes("access-admin") ? (
                      <span className="text-xs text-muted-foreground">{text(locale, "Compte protégé", "Protected account")}</span>
                    ) : (
                      <Button type="button" variant="ghost" className="min-h-10" disabled={pending} onClick={(event) => {
                        action.current = event.currentTarget;
                        setError("");
                        setTarget(member);
                      }}>
                        {member.revokedAt ? text(locale, "Rétablir", "Restore") : text(locale, "Révoquer", "Revoke")}
                      </Button>
                    )}
                  </TableCell>
                </tr>
              ))}
              {!filtered.length && <tr><td colSpan={4} className="px-4 py-10 text-center text-sm text-muted-foreground">
                {text(locale, "Aucun compte ne correspond aux filtres.", "No accounts match the filters.")}
              </td></tr>}
            </tbody>
          </Table></div>
          {filtered.length > 0 && <TablePagination locale={locale} page={currentPage} pageSize={12}
            total={filtered.length} onPage={setPage} />}
        </div>
      </>}
      <Dialog.Root open={Boolean(target)} onOpenChange={(open) => { if (!open && !pending) setTarget(undefined); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
          <Dialog.Content onOpenAutoFocus={focusOverlayHeading} onCloseAutoFocus={(event) => {
            event.preventDefault();
            action.current?.focus();
          }} className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-xl border border-border bg-background p-5">
            <Dialog.Title data-overlay-heading="" className="text-lg font-semibold">
              {target?.revokedAt ? text(locale, "Rétablir l’accès", "Restore access") : text(locale, "Révoquer l’accès", "Revoke access")}
            </Dialog.Title>
            <Dialog.Description className="text-sm text-muted-foreground break-all">{target?.email}</Dialog.Description>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <Button variant="outline" className="min-h-10" disabled={pending}>{text(locale, "Annuler", "Cancel")}</Button>
              </Dialog.Close>
              <Button type="button" className="min-h-10" disabled={pending} onClick={() => void changeStatus()}>
                {text(locale, "Confirmer", "Confirm")}
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
