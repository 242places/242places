import type { PublishedEdition } from "242places";

export function createPublishedEditionReader(
  origin: string,
  token: string,
  digest: (payload: string) => string,
  fetchEdition: typeof fetch = fetch,
): () => Promise<PublishedEdition> {
  const url = new URL("/internal/edition", origin);
  let verified: { etag: string; edition: PublishedEdition } | undefined;
  let pending: Promise<PublishedEdition> | undefined;

  async function revalidate() {
    const headers = new Headers({ authorization: "Bearer " + token });
    if (verified) headers.set("if-none-match", verified.etag);
    const response = await fetchEdition(url, {
      headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
    });
    if (response.status === 304 && verified) return verified.edition;
    if (!response.ok) throw new Error("The published edition is temporarily unavailable");

    const payload = await response.text();
    const sha = digest(payload);
    const etag = `"${sha}"`;
    const edition = JSON.parse(payload) as PublishedEdition;
    if (sha !== response.headers.get("x-content-sha256") || etag !== response.headers.get("etag") ||
        edition.metadata?.datasetVersion !== response.headers.get("x-242places-edition")) {
      throw new Error("The published edition failed integrity verification");
    }
    verified = { etag, edition };
    return edition;
  }

  return () => (pending ??= revalidate().finally(() => { pending = undefined; }));
}
