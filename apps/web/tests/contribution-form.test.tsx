import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ContributionForm } from "../src/components/contribution-form.tsx";
import { ContributionTracking } from "../src/components/contribution-tracking.tsx";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const originalFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
});

const place = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Exemple",
  resource: "neighborhoods",
  ancestors: [{ name: "Parent", resource: "communes" }],
};
const receipt = {
  id: "22222222-2222-4222-8222-222222222222",
  trackingToken: "example-token-for-tests".padEnd(43, "0"),
};

test("public review shows the address, secondary category and optional point before sending",async()=>{
  const client=new QueryClient({defaultOptions:{queries:{gcTime:0}}});
  globalThis.fetch=async()=>Response.json({data:[{code:"clinic",fr:"Clinique",en:"Clinic"},{code:"hotel",fr:"Hôtel",en:"Hotel"},{code:"restaurant",fr:"Restaurant",en:"Restaurant"}]});
  render(<QueryClientProvider client={client}><ContributionForm locale="fr" initialPlace={place} initialType="new-poi"/></QueryClientProvider>);
  const user=userEvent.setup();
  await user.type(screen.getByRole("combobox",{name:"Catégorie du lieu"}),"hotel{ArrowDown}{Enter}");
  const selected = screen.getByRole("combobox",{name:"Catégorie du lieu"});
  await user.tab();
  await user.click(selected);
  await user.keyboard("{Enter}");
  assert.equal((selected as HTMLInputElement).value,"Hôtel");
  await user.type(screen.getByRole("combobox",{name:"Catégories secondaires"}),"restaurant{ArrowDown}{Enter}");
  await user.type(screen.getByLabelText("Nom du lieu"),"Test");
  await user.type(screen.getByLabelText("Source"),"Relevé");
  await user.type(screen.getByLabelText("Précisions"),"Test");
  await user.type(screen.getByLabelText("Adresse"),"Rue du test");
  await user.type(screen.getByLabelText("Latitude"),"-4,3");
  await user.type(screen.getByLabelText("Longitude"),"15.2");
  await user.click(screen.getByRole("checkbox"));
  await user.click(screen.getByRole("button",{name:"Continuer"}));
  assert.ok(screen.getByText("Hôtel, Restaurant"));
  assert.ok(screen.getByText("Rue du test"));
  assert.ok(screen.getByText("-4,3 · 15.2 · Centre"));
});

test("the context distinguishes places in same-named territories", () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <ContributionForm locale="fr" initialPlace={{
        ...place,
        ancestors: [
          { name: "Brazzaville", resource: "departments" },
          { name: "Brazzaville", resource: "communes" },
        ],
      }} />
    </QueryClientProvider>,
  );
  assert.ok(screen.getByText("Brazzaville (Département) › Brazzaville (Commune)"));
});

test("review precedes submission and a failed request retries with the same key", async () => {
  const posted: RequestInit[] = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(url, "/v1/contributions");
    posted.push(init!);
    return posted.length === 1
      ? new Response(undefined, { status: 503 })
      : Response.json(receipt, { status: 201 });
  };
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <ContributionForm locale="fr" initialPlace={place} />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Correction proposée"), "Nom proposé");
  await user.type(screen.getByLabelText("Source"), "Document de démonstration");
  await user.type(screen.getByLabelText("Précisions"), "Voir la page 12.");
  assert.ok(screen.getByRole("link", { name: /conditions de contribution|contribution terms/i }));
  await user.click(screen.getByRole("checkbox"));
  await user.click(screen.getByRole("button", { name: "Continuer" }));
  assert.equal(posted.length, 0);
  assert.equal(document.activeElement?.textContent, "Vérifier la proposition");
  const submit = screen.getByRole("button", { name: "Envoyer la proposition" });
  await user.click(submit);
  assert.match((await screen.findByRole("alert")).textContent!, /indisponible/);
  assert.ok(!screen.queryByText(receipt.trackingToken));
  await user.click(submit);
  await screen.findByRole("heading", { name: "Proposition envoyée" });
  assert.ok(screen.getByText(receipt.trackingToken));
  assert.ok(screen.getByRole("link", { name: "Suivre ma proposition" }).hasAttribute("data-ui-button"));
  assert.equal(posted.length, 2);
  assert.equal(posted[0].body, posted[1].body);
  assert.equal(new Headers(posted[0].headers).get("idempotency-key"), new Headers(posted[1].headers).get("idempotency-key"));
});

test("an unselected autocomplete value cannot submit the previous place", async () => {
  globalThis.fetch = async () => Response.json({ data: [] });
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <ContributionForm locale="en" initialPlace={place} />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.clear(screen.getByLabelText("Locality concerned"));
  await user.type(screen.getByLabelText("Proposed correction"), "A better name");
  await user.type(screen.getByLabelText("Source"), "Demonstration document");
  await user.type(screen.getByLabelText("Details"), "See page 12.");
  assert.ok(screen.getByRole("link", { name: /conditions de contribution|contribution terms/i }));
  await user.click(screen.getByRole("checkbox"));
  await user.click(screen.getByRole("button", { name: "Continue" }));
  assert.match((await screen.findByRole("alert")).textContent!, /select a locality/i);
  assert.equal(screen.queryByRole("button", { name: "Submit proposal" }), null);
});

test("tracking sends the code in a no-store POST body and displays only the status", async () => {
  const requests: { url: string; init?: RequestInit }[] = [];
  let returnStatus: ((response: Response) => void) | undefined;
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), init });
    return new Promise<Response>((resolve) => { returnStatus = resolve; });
  };
  render(<ContributionTracking locale="en" />);
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Proposal reference"), receipt.id);
  await user.type(screen.getByLabelText("Private code"), receipt.trackingToken);
  await user.click(screen.getByRole("button", { name: "Check status" }));
  assert.equal(requests[0].url, "/v1/contributions/status");
  assert.equal(requests[0].init?.method, "POST");
  assert.equal(requests[0].init?.cache, "no-store");
  assert.deepEqual(JSON.parse(String(requests[0].init?.body)), receipt);
  await act(async () => returnStatus!(Response.json({ status: "pending", secret: "not meant for display" })));
  assert.match(screen.getByRole("status").textContent!, /Awaiting review/);
  assert.equal(screen.queryByText("not meant for display"), null);
});

test("the add-place entry starts with a parent territory and links to the terms", () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <ContributionForm locale="fr" initialType="new-place" />
    </QueryClientProvider>,
  );
  assert.equal(screen.getByRole("combobox", { name: "Type de proposition" }).textContent, "Ajouter une localité");
  assert.ok(screen.getByLabelText("Localité de rattachement"));
  assert.equal(screen.getByRole("link", { name: "conditions de contribution" }).getAttribute("href"), "/fr/contribute/terms");
});

test("the photo entry submits an original over 6 MiB without requiring a correction or a date", async () => {
  const preview = URL.createObjectURL;
  const revoke = URL.revokeObjectURL;
  URL.createObjectURL = () => "blob:phone-preview";
  URL.revokeObjectURL = () => {};
  const original = new File([new Uint8Array(7 * 1024 * 1024)], "street.jpg", { type: "image/jpeg" });
  Object.defineProperty(original, "arrayBuffer", { value: () => Promise.resolve(new ArrayBuffer(original.size)) });
  const requests: RequestInit[] = [];
  globalThis.fetch = async (_url, init) => {
    requests.push(init ?? {});
    return Response.json(receipt, { status: 201 });
  };
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
  try {
    render(<QueryClientProvider client={client}>
      <ContributionForm locale="en" initialPlace={place} initialType="photos" />
    </QueryClientProvider>);
    const user = userEvent.setup();
    assert.equal(screen.queryByLabelText("Proposed correction"), null);
    assert.equal(screen.queryByLabelText("Source"), null);
    assert.equal(screen.queryByLabelText("Details"), null);
    assert.equal(screen.queryByLabelText(/observation date/i), null);
    await user.upload(screen.getByLabelText("Locality photos"), original);
    assert.ok(screen.getByText("street.jpg"));
    await user.click(screen.getByRole("checkbox", { name: /accept the contribution terms/i }));
    await user.click(screen.getByRole("checkbox", { name: /i took these photos/i }));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    assert.equal(requests.length, 0);
    await user.click(screen.getByRole("button", { name: "Submit proposal" }));
    await screen.findByRole("heading", { name: "Proposal submitted" });
    const { photos, ...proposal } = JSON.parse(String(requests[0]?.body));
    assert.deepEqual(proposal, { type: "photos", placeId: place.id, permission: true, photoPermission: true });
    assert.equal(Buffer.from(photos[0], "base64").length, original.size);
  } finally {
    cleanup();
    URL.createObjectURL = preview;
    URL.revokeObjectURL = revoke;
  }
});

test("choosing and removing photos keeps the draft local", async () => {
  const { ContributionPhotos } = await import("../src/components/contribution-photos.tsx");
  const { useState } = await import("react");
  const preview = URL.createObjectURL;
  const revoke = URL.revokeObjectURL;
  URL.createObjectURL = () => "blob:test-preview";
  URL.revokeObjectURL = () => {};
  const requests: unknown[] = [];
  globalThis.fetch = async url => {
    requests.push(url);
    return new Response(null, { status: 500 });
  };
  function DraftPhotos() {
    const [files, setFiles] = useState<File[]>([]);
    return <ContributionPhotos locality locale="fr" files={files} onChange={setFiles}
      accepted={false} onAccept={() => {}} readOnly={false} />;
  }
  try {
    render(<DraftPhotos />);
    const user = userEvent.setup();
    await user.upload(screen.getByLabelText("Photos de la localité"), [
      new File(["one"], "quartier.jpg", { type: "image/jpeg" }),
      new File(["two"], "rue.png", { type: "image/png" }),
    ]);
    assert.ok(screen.getByText("quartier.jpg"));
    assert.ok(screen.getByText("rue.png"));
    await user.click(screen.getByRole("button", { name: "Retirer quartier.jpg" }));
    assert.equal(screen.queryByText("quartier.jpg"), null);
    assert.ok(screen.getByText("rue.png"));
    assert.deepEqual(requests, []);
  } finally {
    cleanup();
    URL.createObjectURL = preview;
    URL.revokeObjectURL = revoke;
  }
});
