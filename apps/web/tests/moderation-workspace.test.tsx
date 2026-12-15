import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { cleanup, configure, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ModerationWorkspace } from "../src/components/moderation/workspace.tsx";

const contribution = {
  id: "2584d6b5-afc3-4a96-985d-72ae136f1c9a",
  title: "La Glacière",
  type: "correction",
  status: "pending",
  createdAt: "2026-12-15T09:00:00.000Z",
  revision: 3,
  description: "The proposed spelling matches the source.",
  source: "javascript:alert(1)",
  comparison: [{ label: "name", current: "La Glacière", proposed: "Glacière" }],
  history: [],
};

afterEach(cleanup);
configure({ asyncUtilTimeout: 7000 });

test("an anonymous visitor sees only the sign-in action", async (context) => {
  const fetch = context.mock.method(globalThis, "fetch", async () =>
    new Response(null, { status: 401 }),
  );
  render(<ModerationWorkspace locale="fr" />);

  const signIn = await screen.findByRole("link", { name: "Se connecter" });
  assert.equal(signIn.getAttribute("href"), "/staff/auth/start");
  assert.equal(screen.queryByRole("navigation"), null);
  assert.equal(fetch.mock.callCount(), 1);
});

test("displays evidence as text and approves the selected revision with CSRF protection", async (context) => {
  const requests: Array<{ path: string; options: RequestInit | undefined }> = [];
  let approved = false;
  context.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    requests.push({ path, options });
    if (path === "/staff/session") {
      return Response.json({ member: { roles: ["reviewer"] }, csrfToken: "fixture-csrf" });
    }
    if (path === "/staff/contributions?status=pending") {
      return Response.json({ items: approved ? [] : [contribution] });
    }
    if (path === "/staff/contributions/" + contribution.id) return Response.json(contribution);
    if (path.endsWith("/decision")) {
      approved = true;
      return Response.json({});
    }
    throw Error("Unexpected request: " + path);
  });
  const user = userEvent.setup();
  render(<ModerationWorkspace locale="fr" />);

  const table = await screen.findByRole("table", { name: "Comparaison des données" });
  assert.equal(within(table).getByRole("cell", { name: "Glacière" }).textContent, "Glacière");
  assert.equal(screen.getByText(contribution.source).tagName, "P");
  assert.equal(screen.queryByRole("link", { name: contribution.source }), null);
  assert.equal(screen.queryByText("Relecteur"), null);
  assert.equal(screen.queryByText("Espace éditorial"), null);
  const approve = screen.getByRole("button", { name: "Approuver" }) as HTMLButtonElement;
  assert.equal(approve.disabled, true);
  await user.type(screen.getByLabelText("Motif de la décision"), "Source vérifiée.");
  await user.click(approve);
  await screen.findByText("La décision a été enregistrée.");
  await screen.findByText("Aucune contribution à afficher.");

  const post = requests.find(({ path }) => path.endsWith("/decision"));
  assert.equal(post?.options?.method, "POST");
  assert.equal(new Headers(post?.options?.headers).get("x-242places-csrf"), "fixture-csrf");
  const body = JSON.parse(String(post?.options?.body));
  assert.deepEqual({ ...body, requestId: typeof body.requestId }, {
    decision: "approve", reason: "Source vérifiée.", revision: 3, requestId: "string",
  });
});

test("a concurrent review refreshes the dossier without overwriting the newer revision", async (context) => {
  let conflict = false;
  context.mock.method(globalThis, "fetch", async (path: string) => {
    if (path === "/staff/session") return Response.json({ member: { roles: ["publisher"] }, csrfToken: "fixture-csrf" });
    if (path.includes("?status=pending")) return Response.json({ items: [contribution] });
    if (path.endsWith("/decision")) {
      conflict = true;
      return new Response(null, { status: 409 });
    }
    return Response.json({
      ...contribution,
      revision: conflict ? 4 : 3,
      description: conflict ? "Updated proposal." : contribution.description,
    });
  });
  const user = userEvent.setup();
  render(<ModerationWorkspace locale="en" />);

  await screen.findByText(contribution.description);
  await user.type(screen.getByLabelText("Reason for the decision"), "Verify again.");
  await user.click(screen.getByRole("button", { name: "Request details" }));
  await screen.findByRole("alert", { name: "" });
  await screen.findByText("This proposal changed. Review the latest version before deciding.");
  await screen.findByText("Updated proposal.");
});
