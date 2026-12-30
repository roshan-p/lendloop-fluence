import { env } from "./_generated/server";
import {
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { signedHeaders } from "../lib/signing";
export const item = internalQuery({
  args: { id: v.id("outbox") },
  handler: (ctx, { id }) => ctx.db.get(id),
});
export const result = internalMutation({
  args: { id: v.id("outbox"), ok: v.boolean() },
  handler: async (ctx, a) => {
    const item = await ctx.db.get(a.id);
    if (!item || item.delivered) return;
    const attempts = item.attempts + 1;
    await ctx.db.patch(item._id, {
      attempts,
      delivered: a.ok,
      error: a.ok ? undefined : "Automation delivery failed",
    });
    if (!a.ok && attempts < 5)
      await ctx.scheduler.runAfter(
        2 ** attempts * 15000,
        internal.automation.dispatch,
        { outboxId: item._id },
      );
  },
});
export const dispatch = internalAction({
  args: { outboxId: v.id("outbox") },
  handler: async (ctx, { outboxId }) => {
    const item = await ctx.runQuery(internal.automation.item, { id: outboxId });
    if (!item || item.delivered) return;
    let ok = false;
    try {
      const secret = env.AUTOMATION_SECRET ?? "",
        base = env.AUTOMATION_GATEWAY_URL;
      if (!base) throw Error("Missing gateway URL");
      const body = JSON.stringify({
        eventId: item.eventId,
        loanId: item.loanId,
        status: item.status,
      });
      const res = await fetch(`${base}/events`, {
        method: "POST",
        headers: await signedHeaders(secret, "POST", "/events", body),
        body,
        signal: AbortSignal.timeout(15000),
      });
      ok = res.ok;
    } catch {
      /* Redacted failure is persisted and visible, never log tokens or payloads. */
    }
    await ctx.runMutation(internal.automation.result, { id: outboxId, ok });
  },
});
export const consumeNonce = internalMutation({
  args: { nonce: v.string() },
  handler: async (ctx, { nonce }) => {
    if (
      await ctx.db
        .query("nonces")
        .withIndex("by_nonce", (q) => q.eq("nonce", nonce))
        .unique()
    )
      throw Error("Replay");
    await ctx.db.insert("nonces", { nonce, at: Date.now() });
  },
});
export const cleanup = internalMutation({
  args: {},
  handler: async (ctx) => {
    const expired = await ctx.db
      .query("nonces")
      .withIndex("by_at", (q) => q.lt("at", Date.now() - 600000))
      .take(1000);
    for (const n of expired) await ctx.db.delete(n._id);
  },
});
export const overdue = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status", (q) => q.eq("status", "approved"))
      .take(201);
    if (loans.length > 200) throw Error("Overdue scan needs pagination");
    return loans
      .filter((l) => l.to < today)
      .slice(0, 200)
      .map((l) => ({ loanId: l._id, eventId: `overdue:${l._id}:${today}` }));
  },
});
export const record = internalMutation({
  args: {
    loanId: v.id("loans"),
    eventId: v.string(),
    kind: v.union(
      v.literal("Request notification sent"),
      v.literal("Overdue reminder sent"),
    ),
  },
  handler: async (ctx, a) => {
    const loan = await ctx.db.get(a.loanId);
    if (!loan) throw Error("Unknown loan");
    if (a.eventId.length > 200) throw Error("Invalid event");
    if (a.kind === "Overdue reminder sent") {
      if (
        a.eventId !==
          `overdue:${loan._id}:${new Date().toISOString().slice(0, 10)}` ||
        loan.status !== "approved" ||
        loan.to >= new Date().toISOString().slice(0, 10)
      )
        throw Error("Loan not overdue");
    } else {
      const matches = await ctx.db
        .query("outbox")
        .withIndex("by_event", (q) => q.eq("eventId", a.eventId))
        .first();
      if (!matches || matches.loanId !== a.loanId) throw Error("Unknown event");
    }
    const previous = await ctx.db
      .query("activity")
      .withIndex("by_event", (q) => q.eq("eventId", a.eventId))
      .unique();
    if (previous) return { recorded: false };
    await ctx.db.insert("activity", { ...a, at: Date.now() });
    return { recorded: true };
  },
});
