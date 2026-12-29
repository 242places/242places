import { poiDetails, type PointFields, type PoiDetails } from "./poi-details.ts";

export type ContributionType = "correction" | "new-place" | "new-poi" | "observation" | "duplicate" | "photos";

export type ContributionPlace = {
  id: string;
  name: string;
  resource: string;
  ancestors: { name: string; resource: string }[];
};

export type ContributionDraft = {
  details?: PointFields;
  type: ContributionType;
  category?: string;
  place?: ContributionPlace;
  title: string;
  description: string;
  source: string;
  observationDate: string;
  permission: boolean;
};

type Submission = { body: string; key: string };

type Payload = PoiDetails & {
  type: ContributionType;
  category?: string;
  placeId?: string;
  parentId?: string;
  title?: string;
  description?: string;
  source?: string;
  observationDate?: string;
  permission: true;
  photoPermission?: true;
  photos?: string[];
};

export const contributionLimits = { title: 160, description: 2000, source: 500 };
export const contributionPhotoLimits = { perFile: 12, total: 24, count: 3 };

export function contributionPayload(draft: ContributionDraft): Payload | undefined {
  const { type, place, observationDate, permission } = draft;
  if (!place || !permission) return;
  if (type === "photos") return { type, placeId: place.id, permission: true };
  const title = draft.title.trim();
  const description = draft.description.trim();
  const source = draft.source.trim();
  const details = type === "new-poi" && draft.details ? poiDetails(draft.details) : {};
  if (type === "new-poi" && (!draft.category || !details || ["countries","departments"].includes(place?.resource ?? ""))) return;
  if (!title || !description || !source) return;
  return {
    type,
    ...(type === "new-poi" ? {category: draft.category,...details} : {}),
    ...(type === "new-place" || type === "new-poi" ? { parentId: place.id } : { placeId: place.id }),
    title,
    description,
    source,
    ...(observationDate && { observationDate }),
    permission: true,
  };
}

export async function encodeContributionPhoto(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }
  return btoa(binary);
}

export function nextSubmission(payload: Payload, previous?: Submission): Submission {
  const body = JSON.stringify(payload);
  return previous?.body === body ? previous : { body, key: crypto.randomUUID() };
}

export type ContributionReceipt = { id: string; trackingToken: string };

export const contributionStatuses = [
  "pending",
  "changes-requested",
  "approved",
  "rejected",
  "published",
] as const;
export type ContributionStatus = (typeof contributionStatuses)[number];
export type ContributionProgress = { status: ContributionStatus; photoStatus?: "processing" | "failed" };

export class ContributionRequestError extends Error {
  readonly status: number;

  readonly code?: string;

  constructor(status: number, code?: string) {
    super("Contribution request failed");
    this.status = status;
    this.code = code;
  }
}

export async function submitContribution(
  submission: Submission,
): Promise<ContributionReceipt> {
  const response = await fetch("/v1/contributions", {
    method: "POST",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": submission.key,
    },
    body: submission.body,
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    throw new ContributionRequestError(response.status, failure?.error?.code);
  }
  const { id, trackingToken } = await response.json();
  if (typeof id !== "string" || !id || typeof trackingToken !== "string" || !trackingToken)
    throw new ContributionRequestError(502);
  return { id, trackingToken };
}

export async function trackContribution(
  receipt: ContributionReceipt,
): Promise<ContributionProgress> {
  const response = await fetch("/v1/contributions/status", {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(receipt),
  });
  if (!response.ok) throw new ContributionRequestError(response.status);
  const { status, photoStatus } = await response.json();
  if (!contributionStatuses.includes(status)) throw new ContributionRequestError(502);
  return { status, ...(photoStatus === "processing" || photoStatus === "failed" ? { photoStatus } : {}) };
}
