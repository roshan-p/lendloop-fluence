import { env } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
export async function person(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw Error("Sign in first.");
  return identity.subject;
}
export function admin(subject: string) {
  return (env.ADMIN_SUBJECTS ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .includes(subject);
}
export async function requireAdmin(ctx: MutationCtx) {
  const subject = await person(ctx);
  if (!admin(subject)) throw Error("Administrator access required.");
  return subject;
}
