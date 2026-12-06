import { NextResponse, type NextRequest } from "next/server";
import { staffGatewayTarget } from "./lib/staff-gateway";
export function proxy(request: NextRequest) {
  const gateway = staffGatewayTarget(
    request.nextUrl.pathname,
    request.nextUrl.search,
    {
      STAFF_GATEWAY: process.env.STAFF_GATEWAY,
      API_INTERNAL_ORIGIN: process.env.API_INTERNAL_ORIGIN,
    },
  );
  if (gateway && "status" in gateway) {
    return new NextResponse("Staff access is not available", {
      status: gateway.status,
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/plain; charset=utf-8",
      },
    });
  }
  if (gateway) return NextResponse.rewrite(new URL(gateway.target));
  const headers = new Headers(request.headers);
  headers.set(
    "x-242places-locale",
    request.nextUrl.pathname.split("/")[1] === "fr" ? "fr" : "en",
  );
  return NextResponse.next({ request: { headers } });
}
export const config = {
  matcher: ["/((?!_next|v1|docs|health|images|favicon|openapi).*)"],
};
