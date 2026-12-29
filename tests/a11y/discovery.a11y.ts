import { expect, test } from "@playwright/test";

test("the public search hydrates cleanly and carries a locality into the places tab", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /hydrat|server rendered/i.test(message.text()))
      errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/fr/places/05d80510-ca0a-4fee-ae4f-44f17e3a8173");
  await expect(page.locator(".result-row").first()).toBeVisible();
  await page.getByRole("tab", { name: "Localités" }).press("ArrowRight");
  await expect(page.getByRole("combobox", { name: "Dans quelle localité ?" })).toHaveValue(
    "Bacongo",
  );
  await page.getByRole("button", { name: "Rechercher", exact: true }).click();
  await expect(page).toHaveURL(/explore\?mode=pois&parent=05d80510/);
  await expect(page.getByRole("tab", { name: "Lieux", selected: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Dans quelle localité ?" })).toHaveValue(
    "Bacongo",
  );
  expect(errors).toEqual([]);
});

test("browser history restores the matching search and scoped results after a tab change", async ({
  page,
}) => {
  await page.goto("/en/explore");
  const localities = page.getByRole("tab", { name: "Localities" });
  await page.getByRole("tab", { name: "Places" }).click();
  await expect(page).toHaveURL(/mode=pois/);
  await page.goBack();
  await expect(localities).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("combobox", { name: "Locality type" })).toBeVisible();
  await page.goForward();
  const filter = page.getByRole("combobox", { name: "Which locality?" });
  await filter.fill("Bacongo");
  await page
    .getByRole("option", { name: /Bacongo/ })
    .first()
    .click();
  await expect(page).toHaveURL(/parent=05d80510/);
  await page.getByRole("button", { name: "Clear locality" }).click();
  await expect(page).not.toHaveURL(/parent=/);
  await expect(filter).toHaveValue("");
});

test("search fields share one continuous surface at rest and on focus", async ({ page }) => {
  await page.goto("/fr");
  const form = page.getByRole("search");
  const surface = await page.getByRole("tablist").evaluate(el => getComputedStyle(el).backgroundColor);
  for (const tab of ["Localités", "Lieux"]) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(form).toHaveCSS("background-color", surface);
    const fields = form.locator("input");
    await expect(fields).toHaveCount(tab === "Lieux" ? 2 : 1);
    for (const input of await fields.all()) {
      await expect(input).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await input.focus();
      await expect(input).toBeFocused();
      await expect(input).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(form).toHaveCSS("background-color", surface);
    }
  }
});
