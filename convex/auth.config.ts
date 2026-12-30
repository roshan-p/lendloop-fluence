import type { AuthConfig } from "convex/server";
import { env } from "./_generated/server";
// Missing configuration disables sign-in; it NEVER enables a mock identity.
export default {
  providers: env.CLERK_JWT_ISSUER_DOMAIN
    ? [{ domain: env.CLERK_JWT_ISSUER_DOMAIN, applicationID: "convex" }]
    : [],
} satisfies AuthConfig;
