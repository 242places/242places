import { test } from "node:test";
import assert from "node:assert/strict";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PoiList } from "../src/components/poi-list.tsx";

test("unlocated POIs are keyboard searchable with credits and an explicit empty result", async () => {
  const user = userEvent.setup();
  render(<PoiList locale="fr" parent="test" photos={{example:[{
    id:"photo", placeId:"example", width:30, height:20, reviewStatus:"approved",
    src:"/images/example.webp", caption:{fr:"Vue du marché",en:"Market view"}, author:"Test",
    sourceUrl:"https://example.org", license:"CC0", licenseUrl:"https://creativecommons.org/publicdomain/zero/1.0/"
  }]}} items={[{
    name:"Marché témoin", category:"market", id:"example", revision:1, administrativeId:"test", credits:["Source test"]
  }]} />);
  const search = screen.getByRole("searchbox");
  await user.type(search,"marche");
  await user.tab();
  await user.tab();
  await user.keyboard("{Enter}");
  assert.ok(screen.getByText("Source test").closest("details")?.open);
  assert.equal(screen.getByAltText("Vue du marché").getAttribute("src"),"/images/example.webp");
  await user.type(search,"zzz");
  assert.ok(screen.getByText(/Aucun lieu publié/));
  assert.equal(screen.queryByText("Marché témoin"),null);
});
