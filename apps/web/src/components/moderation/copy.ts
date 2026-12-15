import { text, type Locale } from "@/lib/i18n";
import type { DecisionAction, ProposalStatus, ProposalType } from "./api";

export function statusLabels(locale: Locale): Record<ProposalStatus, string> {
  return {
    pending: text(locale, "À examiner", "Needs review"),
    "changes-requested": text(locale, "Précisions demandées", "Details requested"),
    rejected: text(locale, "Refusée", "Rejected"),
    approved: text(locale, "Approuvée", "Approved"),
    published: text(locale, "Publiée", "Published"),
  };
}

export function proposalType(locale: Locale, type: ProposalType): string {
  const labels: Record<ProposalType, string> = {
    correction: text(locale, "Correction", "Correction"),
    "new-place": text(locale, "Nouveau lieu", "New place"),
    observation: text(locale, "Observation", "Observation"),
    duplicate: text(locale, "Doublon", "Duplicate"),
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
