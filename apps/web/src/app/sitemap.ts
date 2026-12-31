import { catalog, publishedPointIds } from "@/lib/catalog";
import { placeSitemap } from "@/lib/seo";
export const dynamic = "force-dynamic";
export default async function sitemap() {
  const c = await catalog();
  return placeSitemap(
    Object.values(c.resources).flatMap((rows) => rows.map((row) => row.id)),
    await publishedPointIds(),
  );
}
