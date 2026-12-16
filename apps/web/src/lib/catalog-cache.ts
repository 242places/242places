/**
 * Caches a catalog load. A rejected load is evicted so the next call can
 * retry, while concurrent callers share the same in-flight promise.
 */
export function createCatalogCache<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined;

  const evict = () => {
    pending = undefined;
  };

  return () =>
    (pending ??= startLoad(load).catch((error: unknown) => {
      evict();
      throw error;
    }));
}

/** Normalizes a synchronous loader throw into a rejected promise. */
async function startLoad<T>(load: () => Promise<T>): Promise<T> {
  return load();
}
