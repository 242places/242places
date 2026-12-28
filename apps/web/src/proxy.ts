import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy } from "./lib/security-headers";
import { staffGatewayTarget } from "./lib/staff-gateway";

export function proxy(request: NextRequest) {
  const staff = staffGatewayTarget(request.nextUrl.pathname, request.nextUrl.search, {
    STAFF_GATEWAY: process.env.STAFF_GATEWAY,
    API_INTERNAL_ORIGIN: process.env.API_INTERNAL_ORIGIN,
  });
  if (staff) {
    const headers = { "Cache-Control": "no-store" };
    if ("target" in staff) return NextResponse.rewrite(staff.target, { headers });
    return NextResponse.json({ error: { code: "STAFF_UNAVAILABLE" } }, { status: staff.status, headers });
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy(
    nonce,
    process.env.NODE_ENV !== "production",
    request.nextUrl.pathname,
  );
  const headers = new Headers(request.headers);
  headers.set(
    "x-242places-locale",
    request.nextUrl.pathname.split("/")[1] === "fr" ? "fr" : "en",
  );
  headers.set("x-242places-csp-nonce", nonce);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}
export const config = {
  matcher: ["/((?!_next|v1|docs|health|images|favicon|openapi).*)"],
};
