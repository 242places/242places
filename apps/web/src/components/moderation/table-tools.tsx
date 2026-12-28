"use client";

import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { text, type Locale } from "@/lib/i18n";

import { Skeleton } from "@/components/ui/skeleton";
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from "@/components/ui/empty";
import { Table } from "@/components/ui/table";

export function Loading({ locale }: { locale: Locale }) {
  return <div className="space-y-3 p-4" role="status">
    <span className="sr-only">{text(locale, "Chargement…", "Loading…")}</span>
    <Skeleton className="h-7 w-full" /><Skeleton className="h-7 w-3/4" /><Skeleton className="h-7 w-full" />
  </div>;
}

export function LoadError({ locale, retry }: { locale: Locale; retry: () => void }) {
  return <div className="space-y-3 p-5">
    <p role="alert" className="text-sm">{text(locale, "Impossible de charger les données.", "Could not load the data.")}</p>
    <Button variant="outline" onClick={retry}>{text(locale, "Réessayer", "Try again")}</Button>
  </div>;
}

export function StaffTable({ locale, title, toolbar, headings, columns, children, total, page,
  onPage, empty, query, clear, failed, retry }: {
  locale: Locale; title: string; toolbar: ReactNode; headings: ReactNode; columns: number;
  children: ReactNode; total?: number; page: number; onPage: (page: number) => void;
  empty: string; query: string; clear: () => void; failed: boolean; retry: () => void;
}) {
  return <div className="overflow-hidden rounded-lg border border-border">
    <div className="flex flex-wrap items-center gap-2 p-3 max-sm:[&>label]:basis-full">{toolbar}</div>
    <Table aria-label={title}>
      <thead className="border-y border-border bg-muted/50"><tr>{headings}</tr></thead>
      <tbody className="divide-y divide-border">
        {total ? children : <tr><td colSpan={columns}>
          {failed ? <LoadError locale={locale} retry={retry} /> : total === undefined ? <Loading locale={locale} /> :
            <Empty className="p-7"><EmptyHeader>
              <EmptyTitle>{query.trim() ? text(locale,"Aucun résultat","No results") : empty}</EmptyTitle>
              {query.trim() && <EmptyDescription>{text(locale,"Essayez un autre mot ou effacez la recherche.","Try another term or clear the search.")}</EmptyDescription>}
            </EmptyHeader>
            {query.trim() && <Button variant="outline" onClick={clear}>{text(locale,"Effacer la recherche","Clear search")}</Button>}
            </Empty>}
        </td></tr>}
      </tbody>
    </Table>
    {!!total && <TablePagination locale={locale} page={page} pageSize={12} total={total} onPage={onPage} />}
  </div>;
}

export function TableViews<Value extends string>({ label, options, value, onChange }: {
  label: string; options: readonly { value: Value; label: string }[]; value: Value; onChange: (next: Value) => void;
}) {
  return <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
    {options.map(option => <Button key={option.value} type="button" variant={value === option.value ? "secondary" : "ghost"}
      aria-pressed={value === option.value} className="min-h-10 px-3 shadow-none"
      onClick={() => { if (value !== option.value) onChange(option.value); }}>
      {option.label}
    </Button>)}
  </div>;
}

export function TableSearch({ label, value, onChange }: {
  label: string; value: string; onChange: (value: string) => void;
}) {
  return <label className="relative block min-w-0 flex-1 sm:max-w-72">
    <span className="sr-only">{label}</span>
    <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    <Input type="search" value={value} onChange={event => onChange(event.target.value)} maxLength={100}
      placeholder={label} className="min-h-10 pl-9" />
  </label>;
}

export function TablePagination({ locale, page, pageSize, total, onPage }: {
  locale: Locale; page: number; pageSize: number; total: number; onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = total ? (page - 1) * pageSize + 1 : 0;
  return <nav aria-label={text(locale, "Pagination", "Pagination")}
    className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2 text-sm">
    <span className="text-muted-foreground tabular-nums">{first}–{Math.min(page * pageSize, total)} {text(locale, "sur", "of")} {total}</span>
    <div className="flex items-center gap-1">
      <Button variant="outline" size="icon" className="size-10" disabled={page <= 1}
        aria-label={text(locale, "Page précédente", "Previous page")} onClick={() => onPage(page - 1)}><ChevronLeft aria-hidden="true" /></Button>
      <span className="px-2 tabular-nums">{page} / {pages}</span>
      <Button variant="outline" size="icon" className="size-10" disabled={page >= pages}
        aria-label={text(locale, "Page suivante", "Next page")} onClick={() => onPage(page + 1)}><ChevronRight aria-hidden="true" /></Button>
    </div>
  </nav>;
}

export function StaffPanel({ open, onOpenChange, title, description, alert, locale, children, returnFocus, footer }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description: string; alert?: boolean;
  locale: Locale; children: ReactNode; returnFocus?: () => void; footer?: ReactNode;
}) {
  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent side="bottom" closeLabel={text(locale, "Fermer", "Close")}
      onCloseAutoFocus={returnFocus ? event => { event.preventDefault(); returnFocus(); } : undefined}
      className="flex max-h-[90dvh] flex-col gap-0 overflow-clip rounded-t-xl p-0 sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[min(35rem,calc(100%-2rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl">
      <header className="shrink-0 px-5 py-4 pr-14">
        <SheetTitle className="text-lg font-semibold">{title}</SheetTitle>
        <SheetDescription role={alert?"alert":undefined} className={alert?"mt-1 text-destructive":description?"mt-1":"sr-only"}>{description||title}</SheetDescription>
      </header>
      <div className="staff-scroll min-h-0 overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>
      {footer && <footer className="flex shrink-0 flex-wrap justify-end gap-2 bg-muted/40 px-5 py-3">{footer}</footer>}
    </SheetContent>
  </Sheet>;
}
