export function createCatalogCache<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined;
  return () => {
    if (pending === undefined) {
      const start = () => {
        try {
          return Promise.resolve(load());
        } catch (error) {
          return Promise.reject(error);
        }
      };
      pending = start().catch((error: unknown) => {
        pending = undefined;
        throw error;
      });
    }
    return pending;
  };
}
