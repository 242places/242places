"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Plus } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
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
      text(locale, "Accès enregistré.", "Access saved."))) setEmail("");
  }

  async function changeStatus() {
    if (!target) return;
    const revoked = !target.revokedAt;
    const confirmation = revoked ? text(locale, "Accès révoqué.", "Access revoked.")
      : text(locale, "Accès rétabli.", "Access restored.");
    if (await change("/staff/access/" + encodeURIComponent(target.id), "PATCH", { revoked }, confirmation)) setTarget(undefined);
  }

  return (
    <section className="min-w-0 space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{text(locale, "Accès", "Access")}</h1>
        <p className="text-sm text-muted-foreground">
          {text(locale, "Comptes Google autorisés à accéder au back-office.", "Google accounts allowed to use the back office.")}
        </p>
      </div>
      <form className="grid items-end gap-3 sm:grid-cols-[minmax(12rem,24rem)_10rem_auto] sm:justify-start" onSubmit={(event) => void authorize(event)}>
        <div className="space-y-1.5">
          <label className="text-sm font-medium" htmlFor="staff-access-email">{text(locale, "Adresse Google", "Google email address")}</label>
          <Input id="staff-access-email" type="email" value={email} required maxLength={254}
            className="min-h-10" onChange={(event) => setEmail(event.target.value)} />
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
        <Button type="submit" disabled={pending || !email.trim()} className="min-h-10">
          <Plus aria-hidden="true" /> {text(locale, "Autoriser", "Grant access")}
        </Button>
      </form>
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {error && !target && <p role="alert" className="text-sm text-destructive">{error}</p>}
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
      {list.type === "ready" && (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table className="min-w-[32rem]">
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
              {list.members.map((member) => (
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
            </tbody>
          </Table>
        </div>
      )}
      <Dialog.Root open={Boolean(target)} onOpenChange={(open) => { if (!open && !pending) setTarget(undefined); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
          <Dialog.Content onCloseAutoFocus={(event) => {
            event.preventDefault();
            action.current?.focus();
          }} className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-xl border border-border bg-background p-5">
            <Dialog.Title className="text-lg font-semibold">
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
