import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
// An unconfigured development checkout can show its setup screen. Every private
// database function still requires a verified identity, including in this mode.
export default process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
  ? clerkMiddleware()
  : () => NextResponse.next();
export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico)).*)",
    "/(api|trpc)(.*)",
  ],
};
