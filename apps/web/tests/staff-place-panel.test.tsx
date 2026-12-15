import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StaffPlacePanel } from "../src/components/moderation/place-draft.tsx";

afterEach(cleanup);

test("the staff form opens the saved dossier after a CSRF-protected draft request", async (context) => {
  const previousFormData = globalThis.FormData;
  globalThis.FormData = window.FormData;
  context.after(() => { globalThis.FormData = previousFormData; });
  const parentId = "9cb29c35-8069-4c80-9e02-83c4199bddcb";
  const draftId = "1e9f11e8-33ef-4580-979c-5ff39abd32f6";
  const requests: RequestInit[] = [];
  const created: string[] = [];
  context.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    if (path.startsWith("/v1/search?")) {
      return Response.json({ data: [{ id: parentId, name: "Brazzaville", resource: "communes", ancestors: [] }] });
    }
    assert.equal(path, "/staff/places/drafts");
    requests.push(options);
    return Response.json({ id: draftId }, { status: 201 });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}>
    <StaffPlacePanel locale="fr"
      session={{ member: { roles: ["reviewer"] }, csrfToken: "local-test-token" }}
      onCreated={(id) => created.push(id)} onExpired={() => assert.fail("Unexpected session expiry")} />
  </QueryClientProvider>);
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Nom de la localité"), "Quartier exemple");
  await user.type(screen.getByLabelText("Territoire de rattachement"), "Brazzaville");
  await user.click(await screen.findByRole("option", { name: /Brazzaville/ }));
  await user.type(screen.getByLabelText("Description"), "Un lieu décrit par la source.");
  await user.type(screen.getByLabelText("Source"), "Archives territoriales, page 12");
  await user.click(screen.getByRole("button", { name: "Créer le brouillon" }));
  assert.deepEqual(created, [draftId]);
  assert.equal(new Headers(requests[0]?.headers).get("x-242places-csrf"), "local-test-token");
  assert.deepEqual(
    { ...JSON.parse(String(requests[0]?.body)), requestId: typeof JSON.parse(String(requests[0]?.body)).requestId },
    { parentId, title: "Quartier exemple", description: "Un lieu décrit par la source.",
      source: "Archives territoriales, page 12", placeKind: "neighborhood", requestId: "string" },
  );
});
