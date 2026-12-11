import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { loadCatalog } from "242places";
const base = process.env.SITE_URL;
const siteOrigin = (
  process.env.PUBLIC_SITE_URL ?? "https://242places.com"
).replace(/\/$/, "");
const bacongoId = "05d80510-ca0a-4fee-ae4f-44f17e3a8173";
const staticPaths = ["", "/congo", "/project"];
function expectedSitemapPaths(catalog) {
  const ids = new Set(
    Object.values(catalog.resources).flatMap((rows) =>
      rows.map((row) => row.id),
    ),
  );
  const paths = [
    ...staticPaths,
    ...[...ids].map((id) => "/places/" + encodeURIComponent(id)),
  ];
  return paths.flatMap((path) =>
    ["fr", "en"].map((locale) => "/" + locale + path),
  );
}
function sitemapPaths(xml) {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
    ([, url]) => new URL(url).pathname,
  );
}
function descendantCount(catalog, id, resource) {
  return catalog.resources[resource].filter((row) =>
    catalog.hasAncestor(row.id, id),
  ).length;
}
test("production gateway serves the public site, native docs and actual Congo data", async (t) => {
  let child;
  let origin = base;
  if (!origin) {
    const probe = createServer();
    await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    origin = "http://127.0.0.1:" + port;
    child = spawn(process.execPath, ["scripts/serve-site.mjs"], {
      env: { ...process.env, PORT: String(port) },
      stdio: "ignore",
    });
    t.after(async () => {
      if (child.exitCode === null) {
        const exit = new Promise((resolve) => child.once("exit", resolve));
        child.kill("SIGTERM");
        await exit;
      }
    });
  }
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await fetch(origin + "/health/ready");
      await response.arrayBuffer();
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  assert.ok(ready, "combined server is ready");
  const catalog = await loadCatalog();
  const french = await fetch(origin + "/", {
    redirect: "manual",
    headers: { "accept-language": "fr-CG, en;q=0.8" },
  });
  assert.equal(french.status, 307);
  assert.equal(french.headers.get("location"), "/fr");
  await french.arrayBuffer();
  const saved = await fetch(origin + "/", {
    redirect: "manual",
    headers: { "accept-language": "fr", cookie: "242places-locale=en" },
  });
  assert.equal(saved.headers.get("location"), "/en");
  await saved.arrayBuffer();
  for (const locale of ["fr", "en"])
    for (const path of [
      "",
      "/congo",
      "/project",
      "/explore?q=Bacongo&resource=arrondissements",
      "/places/" + bacongoId,
    ]) {
      const response = await fetch(origin + "/" + locale + path);
      assert.equal(response.status, 200, path);
      const html = await response.text();
      const policy = response.headers.get("content-security-policy");
      const scriptSrc = policy
        ?.split("; ")
        .find((directive) => directive.startsWith("script-src"));
      assert.ok(scriptSrc?.includes("'nonce-"), "nonce script-src: " + path);
      assert.ok(
        !scriptSrc?.includes("'unsafe-inline'"),
        "no inline scripts: " + path,
      );
      const nonce = policy?.match(/'nonce-([^']+)'/)?.[1];
      const inlineScripts = [...html.matchAll(/<script\b[^>]*>/gi)]
        .map(([tag]) => tag)
        .filter((tag) => !/\bsrc\s*=/i.test(tag));
      assert.ok(inlineScripts.length > 0, "inline scripts present: " + path);
      for (const tag of inlineScripts)
        assert.ok(
          nonce && tag.includes('nonce="' + nonce + '"'),
          "nonce on every inline script: " + path,
        );
      assert.equal(
        response.headers.get("strict-transport-security"),
        "max-age=300",
        "HSTS: " + path,
      );
      assert.equal(
        response.headers.get("permissions-policy"),
        "camera=(), microphone=(), geolocation=(self), payment=(), usb=()",
        "Permissions-Policy: " + path,
      );
      assert.match(html, new RegExp('<html[^>]+lang="' + locale + '"'));
      assert.match(html, /242Places/);
      assert.match(html, /skyline.webp/);
      const canonical =
        siteOrigin + "/" + locale + path.split("?")[0];
      assert.ok(
        html.includes('rel="canonical" href="' + canonical + '"'),
        "self canonical: " + path,
      );
      assert.match(html, /name="twitter:card" content="summary_large_image"/);
      assert.match(html, /property="og:image"/);
      assert.match(html, /hrefLang="fr"|hreflang="fr"/);
      if (path.startsWith("/explore"))
        assert.match(html, /name="robots" content="noindex, follow"/);
      if (path === "" || path.startsWith("/places"))
        assert.match(
          html,
          /<script type="application\/ld\+json" nonce="[^"]+"/,
          "nonce on structured data: " + path,
        );
      if (path.startsWith("/places")) {
        assert.match(html, /Bacongo/);
        const neighborhoods = descendantCount(
          catalog,
          bacongoId,
          "neighborhoods",
        );
        assert.ok(neighborhoods > 0, "Bacongo has neighborhoods");
        assert.match(
          html,
          locale === "fr"
            ? new RegExp(
                "Le référentiel y recense " + neighborhoods + " quartiers?",
              )
            : new RegExp(neighborhoods + " recorded neighborhoods?"),
        );
      }
      if (path === "") {
        assert.doesNotMatch(
          html,
          /map-disclaimer|map-place-name|Les lieux du Congo|The places of the Congo/,
        );
        assert.match(html, /Pointe-Noire/);
        assert.match(html, /Dolisie/);
      }
    }
  const json = await (
    await fetch(
      origin +
        "/v1/search?parent=" +
        bacongoId +
        "&resource=neighborhoods",
    )
  ).json();
  assert.equal(
    json.meta.total,
    descendantCount(catalog, bacongoId, "neighborhoods"),
  );
  assert.equal(
    (await (await fetch(origin + "/v1/congo")).json()).data.iso2,
    "CG",
  );
  const docs = await fetch(origin + "/docs/fr/congo/list");
  assert.equal(docs.status, 200);
  assert.match(await docs.text(), /data-brand-territory/);
  assert.match(docs.headers.get("content-security-policy"), /nonce-/);
  const logo = await fetch(origin + "/docs/assets/logo.svg");
  assert.equal(logo.status, 200);
  await logo.arrayBuffer();
  const robots = await (await fetch(origin + "/robots.txt")).text();
  assert.match(
    robots,
    new RegExp(
      "Sitemap: " +
        siteOrigin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
        "/sitemap\\.xml",
    ),
  );
  const sitemap = await (await fetch(origin + "/sitemap.xml")).text();
  const paths = sitemapPaths(sitemap);
  assert.equal(
    new Set(paths).size,
    paths.length,
    "each sitemap URL appears once",
  );
  assert.deepEqual(
    [...new Set(paths)].sort(),
    expectedSitemapPaths(catalog).sort(),
    "sitemap lists exactly the static paths and catalog places in both locales",
  );
  for (const locale of ["fr", "en"])
    assert.ok(
      paths.includes("/" + locale + "/places/" + bacongoId),
      "stable place URL in " + locale,
    );
  assert.doesNotMatch(sitemap, /\?q=|\/explore/);
  for (const locale of ["fr", "en"]) {
    const image = await fetch(origin + "/" + locale + "/opengraph-image");
    assert.equal(image.status, 200);
    assert.match(image.headers.get("content-type"), /image\/png/);
    const png = Buffer.from(await image.arrayBuffer());
    assert.equal(png.readUInt32BE(16), 1200);
    assert.equal(png.readUInt32BE(20), 630);
  }
  for (const asset of [
    "skyline",
    "skyline-desktop",
    "skyline-mobile",
    "skyline-1440",
    "brazzaville-384",
    "pointe-noire-384",
    "dolisie-384",
    "footer-sky-day",
    "footer-sky-night",
    "map",
  ]) {
    const response = await fetch(origin + "/images/" + asset + ".webp");
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /image\/webp/);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
    assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
  }
});
