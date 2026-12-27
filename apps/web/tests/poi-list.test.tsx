import { test } from "node:test";
import assert from "node:assert/strict";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PoiList } from "../src/components/poi-list.tsx";

test("unlocated POIs are keyboard searchable with credits and an explicit empty result", async () => {
  const user = userEvent.setup();
  render(<PoiList locale="fr" parent="test" items={[{
    name:"Marché témoin", category:"market", id:"example", revision:1, administrativeId:"test", credits:["Source test"]
  }]} />);
  const search = screen.getByRole("searchbox");
  await user.type(search,"marche");
  await user.tab();
  await user.tab();
  await user.keyboard("{Enter}");
  assert.ok(screen.getByText("Source test").closest("details")?.open);
  await user.type(search,"zzz");
  assert.ok(screen.getByText(/Aucun lieu publié/));
  assert.equal(screen.queryByText("Marché témoin"),null);
});
