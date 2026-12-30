import type { PhotoThumbnail } from "@/lib/place-photo";

export type ProposalStatus = "pending" | "changes-requested" | "rejected" | "superseded" | "approved" | "published";
export type QueueFilter = ProposalStatus | "all" | "resolved";
export type ProposalType = "correction" | "new-place" | "new-poi" | "edit-poi" | "withdraw-poi" | "observation" | "duplicate" | "photos";
export type DecisionAction = "request-changes" | "reject" | "approve";

export type Session = {
  member: { email?: string; roles: readonly string[] };
  csrfToken: string;
};

export type ProposalSummary = {
  id: string;
  title: string;
  type: ProposalType;
  status: ProposalStatus;
  createdAt: string;
  photoSlots?: number[];
  photoStatus?: "processing" | "failed";
};

export type Proposal = ProposalSummary & {
  revision: number;
  ownSubmission?: boolean;
  description: string;
  source: string;
  photos?: ReadonlyArray<{ slot: number; removed: boolean }>;
  removedPhotoIds?: readonly string[];
  removedPhotos?: readonly PhotoThumbnail[];
  sourceLicense?: string | null;
  parentLabel?: string | null;
  category?: string;
  poiId?: string;
  baseRevision?: number;
  placeKind?: string;
  comparison: ReadonlyArray<{ label: string; current?: string | null; proposed?: string | null }>;
  history: ReadonlyArray<{ decision: DecisionAction; reason: string; createdAt: string }>;
  duplicates?: ReadonlyArray<{ id: string; label: string }>;
  observationDate?:string;
  address?:string;
  secondaryCategories?:string[];
  location?: { latitude: number; longitude: number; role?:"entrance"|"centre" };
};

export type Decision = {
  decision: DecisionAction;
  reason: string;
  revision: number;
  requestId: string;
};

export class ModerationError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  constructor(status: number, code?: string) {
    super("Moderation request failed");
    this.status = status;
    this.code = code;
  }
}

export function safeSourceUrl(source: string): string | undefined {
  if (!/^https?:\/\//i.test(source)) return;
  try {
    const url = new URL(source);
    if (url.username || url.password) return;
    return url.href;
  } catch {
    return;
  }
}

export async function request(path: string, options?: RequestInit): Promise<Response> {
  const response = await fetch(path, { credentials: "same-origin", cache: "no-store", ...options });
  if (!response.ok) {
    const body = response.status === 409 ? await response.json().catch(()=>null) : null;
    throw new ModerationError(response.status,body?.error?.code);
  }
  return response;
}

export async function getSession(signal: AbortSignal): Promise<Session> {
  return (await request("/staff/session", { signal })).json() as Promise<Session>;
}

export async function getContributions(
  status: QueueFilter, signal: AbortSignal, { page, query }: { page: number; query: string },
): Promise<{ items: ProposalSummary[]; total: number }> {
  const params = new URLSearchParams({ status, page: String(page) });
  if (query.trim()) params.set("q", query.trim());
  const response = await request("/staff/contributions?" + params, { signal });
  return response.json();
}

export async function getContribution(id: string, signal: AbortSignal): Promise<Proposal> {
  return (await request("/staff/contributions/" + encodeURIComponent(id), { signal })).json() as Promise<Proposal>;
}

export async function recordDecision(id: string, decision: Decision, csrfToken: string): Promise<void> {
  await request("/staff/contributions/" + encodeURIComponent(id) + "/decision", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-242places-csrf": csrfToken },
    body: JSON.stringify(decision),
  });
}

export function contributionPhotoUrl(id: string, slot: number) {
  return "/staff/contributions/" + encodeURIComponent(id) + "/photos/" + slot;
}

export async function setContributionPhotoRemoved(
  id: string, slot: number, removed: boolean, revision: number, csrfToken: string,
) {
  await request(contributionPhotoUrl(id, slot), {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-242places-csrf": csrfToken },
    body: JSON.stringify({ removed, revision }),
  });
}

export async function endSession(csrfToken: string): Promise<void> {
  await request("/staff/auth/sign-out", { method: "POST", headers: { "x-242places-csrf": csrfToken } });
}
