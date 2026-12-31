import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PoiList } from "../src/components/poi-list.tsx";
import { PoiDetails } from "../src/components/poi-details-public.tsx";
import { previewPoints } from "../src/lib/poi-preview.ts";

afterEach(cleanup);
const photo = {
  id: "photo",
  placeId: "example",
  width: 30,
  height: 20,
  reviewStatus: "approved",
  src: "/images/example.webp",
  caption: { fr: "Vue du marché", en: "Market view" },
  author: "Test",
  sourceUrl: "https://example.org",
  license: "CC0",
  licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
} as const;
const point = {
  name: "Marché témoin",
  category: "market",
  id: "example",
  revision: 1,
  administrativeId: "child",
  credits: ["Source test"],
};
const categories = [
  { code: "market", fr: "Marché", en: "Market" },
  { code: "hotel", fr: "Hôtel", en: "Hotel" },
];
test("the bounded preview shows different categories first without dropping the full scoped search", async () => {
  const items = [
    point,
    ...Array.from({ length: 14 }, (_, i) => ({ ...point, id: String(i), name: "Marché " + i })),
    { ...point, category: "hotel", id: "hotel", name: "Hôtel test" },
  ];
  const preview = previewPoints(items);
  assert.equal(preview.length, 8);
  assert.deepEqual(
    preview.slice(0, 2).map((p) => p.id),
    ["example", "hotel"],
  );
  assert.equal(new Set(preview.map((p) => p.id)).size, 8);
  assert.equal(items[1].id, "0");
  render(
    <PoiList
      locale="fr"
      parent="city"
      name="Brazzaville"
      items={preview.map((p) => ({ ...p, locality: "Mpila" }))}
      categories={categories}
      photos={{ example: [photo] }}
    />,
  );
  const link = screen.getByRole("link", { name: /Marché témoin.*Mpila/ });
  assert.equal(link.getAttribute("href"), "/fr/pois/example");
  assert.equal(screen.getByAltText("Vue du marché").getAttribute("src"), photo.src);
  assert.equal(screen.getAllByRole("img").length, 1);
  assert.equal(
    screen.getByRole("link", { name: /Voir tout/ }).getAttribute("href"),
    "/fr/explore?mode=pois&parent=city",
  );
  assert.match(
    screen.getByRole("link", { name: /Ajouter un lieu/ }).getAttribute("href")!,
    /type=new-poi&place=city/,
  );
});
test("an empty locality has a distinct, concise empty state without inactive carousel controls", () => {
  render(<PoiList locale="fr" parent="department" name="Plateaux" items={[]} canAdd={false} />);
  assert.ok(screen.getByText(/Aucun lieu publié/));
  assert.equal(screen.queryByRole("link"), null);
  assert.equal(screen.queryByRole("button"), null);
});
test("keyboard photo access and credit survive on a place with no coordinates", async () => {
  const user = userEvent.setup();
  render(
    <PoiDetails
      locale="fr"
      item={point}
      locality="Mpila"
      categories={categories}
      photos={[photo]}
    />,
  );
  assert.ok(screen.getByText("Source test"));
  assert.equal(
    screen.getByRole("link", { name: "Mpila" }).getAttribute("href"),
    "/fr/places/child",
  );
  assert.equal(screen.queryByText(/GPS/), null);
  const trigger = screen.getByRole("button", { name: /Ouvrir la photo/ });
  trigger.focus();
  await user.keyboard("{Enter}");
  assert.ok(screen.getByRole("dialog"));
  await user.keyboard("{Escape}");
  assert.equal(screen.queryByRole("dialog"), null);
});
