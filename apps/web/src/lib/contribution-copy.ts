import { text, type Locale } from "./i18n";
import {
  contributionPhotoLimits,
  ContributionRequestError,
  type ContributionStatus,
  type ContributionType,
} from "./contribution-request";

const typeLabels: Record<ContributionType, [string, string]> = {
  correction: ["Corriger une localité", "Correct a locality"],
  "new-poi": ["Ajouter un lieu", "Add a point of interest"],
  "new-place": ["Ajouter une localité", "Add a locality"],
  observation: ["Partager une observation", "Share an observation"],
  duplicate: ["Signaler un doublon", "Report a duplicate"],
  photos: ["Ajouter des photos", "Add photos"],
};

export const contributionTypes = ["correction", "new-place", "new-poi", "photos"] as const;

export function contributionTypeLabel(locale: Locale, type: ContributionType) {
  return text(locale, ...typeLabels[type]);
}

const statusLabels: Record<ContributionStatus, [string, string]> = {
  pending: ["En attente de revue", "Awaiting review"],
  "changes-requested": ["Précisions demandées", "More information requested"],
  approved: ["Approuvée", "Approved"],
  rejected: ["Refusée", "Declined"],
  published: ["Publiée", "Published"],
};

export function contributionStatusLabel(locale: Locale, status: ContributionStatus) {
  return text(locale, ...statusLabels[status]);
}

export function contributionError(locale: Locale, error: unknown, tracking = false) {
  if (error instanceof ContributionRequestError && error.code === "INVALID_CONTRIBUTION_PHOTO")
    return text(locale, "Choisissez jusqu’à trois photos fixes en JPEG, PNG ou WebP.",
      "Choose up to three still JPEG, PNG or WebP photos.");
  if (error instanceof ContributionRequestError && error.code === "PHOTO_PROCESSOR_BUSY")
    return text(locale, "Plusieurs envois de photos sont déjà en cours. Réessayez dans un instant.",
      "Several photo uploads are already in progress. Try again shortly.");
  const status = error instanceof ContributionRequestError ? error.status : 0;
  if (status === 413)
    return text(locale,
      `Les photos dépassent ${contributionPhotoLimits.perFile} Mio par fichier ou ${contributionPhotoLimits.total} Mio au total.`,
      `Photos exceed ${contributionPhotoLimits.perFile} MiB per file or ${contributionPhotoLimits.total} MiB in total.`);
  if (status === 429)
    return text(locale, "Trop de tentatives. Réessayez dans un instant.", "Too many attempts. Try again shortly.");
  if (tracking && [400, 401, 403, 404, 410].includes(status))
    return text(locale, "Reçu introuvable ou expiré. Vérifiez la référence et le code privé.", "Receipt not found or expired. Check the reference and private code.");
  if (status === 404 || status === 503)
    return text(locale, "Le service de contribution est indisponible pour le moment.", "The contribution service is currently unavailable.");
  if (!tracking && status >= 400 && status < 500)
    return text(locale, "La proposition n’a pas pu être validée. Vérifiez les informations et réessayez.", "The proposal could not be validated. Check the information and try again.");
  return tracking
    ? text(locale, "Impossible de vérifier le statut. Réessayez.", "Unable to check the status. Try again.")
    : text(locale, "Impossible d’envoyer la proposition. Réessayez.", "Unable to submit the proposal. Try again.");
}
