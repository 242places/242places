import assert from "node:assert/strict";
import { test, mock, afterEach } from "node:test";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
let query = "";
const pushed: string[] = [];
mock.module("next/navigation", {
  namedExports: {
    useSearchParams: () => new URLSearchParams(query),
    usePathname: () => "/fr/places/territory",
    useRouter: () => ({ push: (href: string) => pushed.push(href) }),
  },
});
const { Explorer } = await import("../src/components/explorer.tsx");
const originalFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  query = "";
  pushed.length = 0;
  globalThis.fetch = originalFetch;
});
function mount(detail = true) {
  const requests: URL[] = [];
  globalThis.fetch = async (url) => {
    const request = new URL(String(url), "http://localhost");
    requests.push(request);
    const data =
      request.searchParams.has("direct") || request.searchParams.get("q") === "missing"
        ? []
        : [{ id: "quarter-id", name: "Example quarter", resource: "neighborhoods", ancestors: [] }];
    return Response.json({ data, meta: { total: data.length, limit: 20, offset: 0 } });
  };
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      <Explorer locale="fr" parent={detail ? "territory" : undefined} direct={detail} />
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), requests };
}
test("detail search finds places outside the current territory and opens the selected stable place", async () => {
  const { user, requests } = mount();
  await user.type(screen.getByRole("combobox", { name: "Rechercher une localité" }), "Example");
  await screen.findByRole("option", { name: /Example quarter/ });
  const suggestions = requests.find((url) => url.searchParams.get("limit") === "6")!;
  assert.equal(suggestions.searchParams.has("parent"), false);
  assert.equal(suggestions.searchParams.has("direct"), false);
  await user.keyboard("{ArrowDown}{Enter}");
  assert.equal(pushed.at(-1), "/fr/places/quarter-id");
});
test("detail free-text search navigates to global results with no hidden parent filter", async () => {
  const { user } = mount();
  await user.type(screen.getByRole("combobox", { name: "Rechercher une localité" }), "Another");
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: "Rechercher" }));
  assert.equal(pushed.at(-1), "/fr/explore?q=Another");
});
test("an empty direct-child list is distinguished from an unsuccessful search", async () => {
  const { requests } = mount();
  await screen.findByText("Aucune localité rattachée");
  assert.equal(requests[0].searchParams.get("direct"), "true");
  assert.equal(screen.queryByText("Aucune localité trouvée"), null);
});
test("empty search offers a reset that removes query and category", async () => {
  query = "q=missing&resource=neighborhoods";
  const { user } = mount(false);
  await screen.findByText("Aucune localité trouvée");
  await user.click(screen.getByRole("button", { name: "Effacer la recherche" }));
  assert.equal(pushed.at(-1), "/fr/places/territory?");
});
test("a shared POI search scopes categories and pagination without leaking locality filters", async () => {
  const parent = "11111111-1111-4111-8111-111111111111";
  query = "mode=pois&q=rive&parent=" + parent + "&resource=communes&category=hotel&offset=20";
  const requests: URL[] = [];
  globalThis.fetch = async (url) => {
    requests.push(new URL(String(url), "http://localhost"));
    return Response.json({
      data: [
        {
          id: "hotel-1",
          name: "Les Rives",
          categoryLabel: { fr: "Hôtel", en: "Hotel" },
          locality: { name: "Mpila", resource: "neighborhoods" },
        },
      ],
      meta: { total: 21, limit: 20, offset: 20 },
    });
  };
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      <Explorer
        locale="fr"
        parentName="Brazzaville"
        categories={[{ code: "hotel", fr: "Hôtel", en: "Hotel" }]}
      />
    </QueryClientProvider>,
  );
  const link = await screen.findByRole("link", { name: /Les Rives.*Hôtel.*Mpila/ });
  assert.equal(link.getAttribute("href"), "/fr/pois/hotel-1");
  assert.equal(requests[0].pathname, "/v1/pois");
  assert.deepEqual(Object.fromEntries(requests[0].searchParams), {
    limit: "20",
    offset: "20",
    q: "rive",
    administrativeId: parent,
    category: "hotel",
  });
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Précédent" }));
  assert.ok(!pushed.at(-1)?.includes("offset"));
  await user.click(screen.getByRole("tab", { name: "Localités" }));
  assert.doesNotMatch(pushed.at(-1)!, /category|mode=pois|offset/);
});
