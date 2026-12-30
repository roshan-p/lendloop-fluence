import { defineApp } from "convex/server";
import { v } from "convex/values";
export default defineApp({
  env: {
    CLERK_JWT_ISSUER_DOMAIN: v.optional(v.string()),
    ADMIN_SUBJECTS: v.optional(v.string()),
    AUTOMATION_SECRET: v.optional(v.string()),
    AUTOMATION_GATEWAY_URL: v.optional(v.string()),
  },
});
