import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StaffAccessPanel } from "../src/components/moderation/staff-access.tsx";

afterEach(cleanup);

test("the account form completes a Gmail suggestion with Tab and accepts custom domains", async (context) => {
  context.mock.method(globalThis, "fetch", async () => Response.json({ members: [] }));
  const user = userEvent.setup();
  render(<StaffAccessPanel locale="fr" session={{ member: { roles: ["access-admin"] }, csrfToken: "fixture" }} onExpired={() => {}} />);
  await user.click(await screen.findByRole("button", { name: "Ajouter" }));
  const address = screen.getByRole<HTMLInputElement>("textbox", { name: "Adresse Google" });
  await user.type(address, "personne@gm");
  assert.ok(screen.getByRole("button", { name: "personne@gmail.com" }));
  await user.tab();
  assert.equal(address.value, "personne@gmail.com");
  assert.equal(document.activeElement, screen.getByRole("combobox", { name: "Rôle" }));
  await user.clear(address);
  await user.type(address, "personne@organisation.org");
  await user.tab();
  assert.equal(address.value, "personne@organisation.org");
});

test("shows protected admins and revokes reviewer access after confirmation", async (context) => {
  const reviewer = { id: "fixture-reviewer", email: "reviewer@example.test", roles: ["reviewer"], revokedAt: null };
  let revoked = false;
  const mocked = context.mock.method(globalThis, "fetch", async (path: string, options?: RequestInit) => {
    if (path === "/staff/access/fixture-reviewer") {
      assert.equal(options?.method, "PATCH");
      assert.equal(new Headers(options?.headers).get("x-242places-csrf"), "fixture");
      assert.deepEqual(JSON.parse(String(options?.body)), { revoked: true });
      revoked = true;
      return new Response(null, { status: 204 });
    }
    assert.equal(path, "/staff/access");
    return Response.json({ members: [
      { id: "fixture-admin", email: "admin@example.test", roles: ["access-admin"], revokedAt: null },
      { ...reviewer, revokedAt: revoked ? "2026-12-15T10:00:00.000Z" : null },
    ] });
  });
  const user = userEvent.setup();
  render(<StaffAccessPanel locale="fr" session={{ member: { roles: ["access-admin"] }, csrfToken: "fixture" }} onExpired={() => {}} />);
  const adminRow = await screen.findByRole("row", { name: /admin@example.test/ });
  assert.ok(within(adminRow).getByText("Compte protégé"));
  assert.equal(within(adminRow).queryByRole("button"), null);

  const reviewerRow = screen.getByRole("row", { name: /reviewer@example.test/ });
  await user.click(within(reviewerRow).getByRole("button", { name: "Révoquer" }));
  const dialog = await screen.findByRole("dialog", { name: "Révoquer l’accès" });
  assert.equal(mocked.mock.callCount(), 1, "opening the dialog does not revoke access");
  await user.click(within(dialog).getByRole("button", { name: "Confirmer" }));
  assert.ok(await screen.findByRole("button", { name: "Rétablir" }));
  assert.ok(await screen.findByText("Accès révoqué."));
});
