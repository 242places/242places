export const resources = [
  "departments",
  "communes",
  "districts",
  "arrondissements",
  "urbanCommunities",
  "ruralCommunities",
  "neighborhoods",
  "villages",
] as const;
export type Locality = { id: string; name: string };
export type PoiResult = {
  id: string;
  name: string;
  categoryLabel: { fr: string; en: string };
  locality: { name: string; resource: string };
  address?: string;
};
export function parseSearch(params: URLSearchParams) {
  const raw = params.get("resource") ?? "";
  const p = params.get("parent") ?? "";
  const pois = params.get("mode") === "pois";
  const category = params.get("category") ?? "";
  return {
    ...(pois ? { mode: "pois", category: /^[a-z0-9-]{1,64}$/.test(category) ? category : "" } : {}),
    q: (params.get("q") ?? "").trim().slice(0, 100),
    resource: !pois && resources.includes(raw as (typeof resources)[number]) ? raw : "",
    parent: /^[a-f0-9-]{36}$/.test(p) ? p : "",
    offset: Math.max(
      0,
      Math.min(100000, Number.parseInt(params.get("offset") ?? "0", 10) || 0),
    ),
  };
}
export function updateSearch(
  current: URLSearchParams,
  changes: Record<string, string | number>,
) {
  const next = new URLSearchParams(current);
  for (const [key, value] of Object.entries(changes))
    value === "" || value === 0
      ? next.delete(key)
      : next.set(key, String(value));
  if (Object.keys(changes).some((key) => key !== "offset"))
    next.delete("offset");
  return next.toString();
}
