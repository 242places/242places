/** Builds the per-response policy for the public site. */
export function contentSecurityPolicy(
  nonce: string,
  development = false,
): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'nonce-" +
      nonce +
      "'" +
      (development ? " 'unsafe-eval'" : ""),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
  ].join("; ");
}
