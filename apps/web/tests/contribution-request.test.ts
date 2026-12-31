import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contributionPayload,
  nextSubmission,
  type ContributionDraft,
} from "../src/lib/contribution-request.ts";

const id = "11111111-1111-4111-8111-111111111111";
const draft: ContributionDraft = {
  type: "correction",
  place: { id, name: "Test", resource: "neighborhoods", ancestors: [] },
  title: "  Nouveau nom  ",
  description: "  Texte de la proposition  ",
  source: " Journal officiel, page 12 ",
  observationDate: "",
  permission: true,
};

test("POI submissions carry a category and a parent, never a correction target", () => {
  const input = { ...draft, type: "new-poi" as const, category: "hospital" };
  const body = contributionPayload(input);
  assert.equal(body?.parentId, id);
  assert.equal(body?.category, "hospital");
  const details={latitude:"-4,3",longitude:"15.25",role:"entrance" as const,address:" 12 rue Test ",secondaryCategories:["clinic"]};
  assert.deepEqual(contributionPayload({...input,details}),{...body,address:"12 rue Test",secondaryCategories:["clinic"],
    location:{latitude:-4.3,longitude:15.25,role:"entrance"}});
  assert.equal(contributionPayload({...input,details:{...details,longitude:""}}),undefined);
  assert.equal(contributionPayload({...input,place:{...draft.place!,resource:"countries"}}),undefined);
  assert.equal(body?.placeId, undefined);
  assert.equal(contributionPayload({ ...input, category: "" }), undefined);
});

test("builds a bounded proposal from the selected stable place and normalizes blank date", () => {
  assert.deepEqual(contributionPayload(draft), {
    type: "correction",
    placeId: id,
    title: "Nouveau nom",
    description: "Texte de la proposition",
    source: "Journal officiel, page 12",
    permission: true,
  });
});

test("new places use a parent and free-text matches cannot stand in for a selected place", () => {
  const addition = contributionPayload({
    ...draft,
    type: "new-place",
    observationDate: "2026-11-14",
  });
  assert.equal(addition?.parentId, id);
  assert.equal(addition?.placeId, undefined);
  assert.equal(addition?.observationDate, "2026-11-14");
  assert.equal(contributionPayload({ ...draft, place: undefined }), undefined);
  assert.equal(contributionPayload({ ...draft, permission: false }), undefined);
  assert.equal(contributionPayload({ ...draft, source: " " }), undefined);
  assert.equal(contributionPayload({ ...draft, title: " " }), undefined);
});

test("retries reuse the same idempotency key only for the same proposal", () => {
  const original = contributionPayload(draft)!;
  const attempt = nextSubmission(original);
  const retry = nextSubmission({ ...original }, attempt);
  const changed = nextSubmission({ ...original, source: "Other proof" }, attempt);
  assert.equal(retry.key, attempt.key);
  assert.notEqual(changed.key, attempt.key);
  assert.match(attempt.key, /^[a-f0-9-]{36}$/i);
});

test("a photo-only proposal needs only a selected place and consent", () => {
  assert.deepEqual(contributionPayload({
    ...draft, type: "photos", title: "", description: "", source: "", observationDate: "",
  }), { type: "photos", placeId: id, permission: true });
});
