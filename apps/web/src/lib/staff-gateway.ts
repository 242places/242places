/** Decides whether the public gateway forwards a staff path to the API, and where. */

export interface StaffGatewayEnv {
  /** `1` enables the gateway. Off by default, so `/staff` is not exposed by the public site. */
  STAFF_GATEWAY?: string | undefined;
  API_INTERNAL_ORIGIN?: string | undefined;
}

export type StaffGatewayDecision = { target: string } | { status: 503 } | undefined;

/**
 * Returns `undefined` outside `/staff` or while the gateway is disabled, so the request falls
 * through to the public site (404). Rewrites are resolved at request time, unlike the static
 * `next.config` rewrites, so enabling the gateway needs no rebuild.
 */
export function staffGatewayTarget(
  pathname: string,
  search: string,
  env: StaffGatewayEnv,
): StaffGatewayDecision {
  const staffPath = pathname === "/staff" || pathname.startsWith("/staff/");
  if (!staffPath || env.STAFF_GATEWAY !== "1") return undefined;
  if (!env.API_INTERNAL_ORIGIN) return { status: 503 };
  try {
    return { target: new URL(pathname + search, env.API_INTERNAL_ORIGIN).toString() };
  } catch {
    return { status: 503 };
  }
}
