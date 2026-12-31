/** Builds the per-response policy for the public site. */
export function contentSecurityPolicy(
  nonce: string,
  development = false,
  pathname = "",
): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'nonce-" +
      nonce +
      "'" +
      (development ? " 'unsafe-eval'" : ""),
    "style-src 'self' 'unsafe-inline'",
    /^\/(fr|en)\/(admin|contribute)\/?$/.test(pathname)
      ? "img-src 'self' data: blob: https://tile.openstreetmap.org"
      : "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
  ].join("; ");
}
