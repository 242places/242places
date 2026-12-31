import { text, type Locale } from "@/lib/i18n";
import type { DecisionAction, ProposalStatus, ProposalType } from "./api";

export function statusLabels(locale: Locale): Record<ProposalStatus, string> {
  return {
    pending: text(locale, "À examiner", "Needs review"),
    "changes-requested": text(locale, "À préciser", "Needs details"),
    superseded: text(locale,"Remplacée","Superseded"),
    rejected: text(locale, "Refusée", "Rejected"),
    approved: text(locale, "Approuvée", "Approved"),
    published: text(locale, "Publiée", "Published"),
  };
}

export function proposalType(locale: Locale, type: ProposalType): string {
  const labels: Record<ProposalType, string> = {
    correction: text(locale, "Correction", "Correction"),
    "new-poi": text(locale, "Nouveau lieu", "New POI"),
    "edit-poi": text(locale, "Modification de lieu", "Edit POI"),
    "withdraw-poi": text(locale, "Retrait de lieu", "Withdraw POI"),
    "new-place": text(locale, "Nouvelle localité", "New locality"),
    observation: text(locale, "Observation", "Observation"),
    duplicate: text(locale, "Doublon", "Duplicate"),
    photos: text(locale, "Photos", "Photos"),
  };
  return labels[type];
}

export function actionLabels(locale: Locale): Record<DecisionAction, string> {
  return {
    "request-changes": text(locale, "Demander des précisions", "Request details"),
    reject: text(locale, "Refuser", "Reject"),
    approve: text(locale, "Approuver", "Approve"),
  };
}

export function comparisonLabel(locale: Locale, field: string): string {
  switch (field) {
    case "name": return text(locale, "Nom", "Name");
    case "parent": return text(locale, "Rattachement", "Parent place");
    default: return field;
  }
}

export const statusTone: Record<ProposalStatus, string> = {
  pending: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  "changes-requested": "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-200",
  superseded: "bg-muted text-muted-foreground",
  rejected: "bg-rose-100 text-rose-950 dark:bg-rose-950 dark:text-rose-200",
  approved: "bg-emerald-100 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-200",
  published: "bg-violet-100 text-violet-950 dark:bg-violet-950 dark:text-violet-200",
};
