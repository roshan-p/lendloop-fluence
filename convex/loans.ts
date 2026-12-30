import { query, mutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { person, admin } from "./access";
import { dates, overlaps } from "../lib/rules";
async function event(ctx: MutationCtx, id: Id<"loans">, status: string) {
  const eventId = crypto.randomUUID();
  const item = await ctx.db.insert("outbox", {
    loanId: id,
    eventId,
    status,
    attempts: 0,
    delivered: false,
  });
  await ctx.scheduler.runAfter(0, internal.automation.dispatch, {
    outboxId: item,
  });
}
export const request = mutation({
  args: { toolId: v.id("tools"), from: v.string(), to: v.string() },
  handler: async (ctx, a) => {
    const me = await person(ctx);
    dates(a.from, a.to);
    const tool = await ctx.db.get(a.toolId);
    if (!tool || tool.deleted) throw Error("Listing unavailable.");
    if (tool.owner === me) throw Error("You cannot borrow your own tool.");
    const existing = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", a.toolId))
      .take(201);
    if (existing.length > 200)
      throw Error("Too many reservations; contact support.");
    if (existing.some((l) => l.status === "approved" && overlaps(l, a)))
      throw Error("This tool is booked for those dates.");
    if (
      existing.some(
        (l) =>
          l.borrower === me &&
          l.status === "requested" &&
          l.from === a.from &&
          l.to === a.to,
      )
    )
      throw Error("You already requested these dates.");
    const id = await ctx.db.insert("loans", {
      ...a,
      borrower: me,
      lender: tool.owner,
      status: "requested",
      updatedAt: Date.now(),
    });
    await event(ctx, id, "requested");
    return id;
  },
});
export const change = mutation({
  args: {
    id: v.id("loans"),
    status: v.union(
      v.literal("approved"),
      v.literal("declined"),
      v.literal("returned"),
    ),
  },
  handler: async (ctx, a) => {
    const me = await person(ctx),
      l = await ctx.db.get(a.id);
    if (!l) throw Error("Loan not found.");
    if (a.status === "returned") {
      if (l.status !== "approved" || (me !== l.lender && me !== l.borrower))
        throw Error("Only a participant can return an approved loan.");
    } else {
      if (me !== l.lender || l.status !== "requested")
        throw Error(
          "Only the lender can approve or decline a pending request.",
        );
      if (a.status === "approved") {
        const t = await ctx.db.get(l.toolId);
        if (!t || t.deleted || l.to < new Date().toISOString().slice(0, 10))
          throw Error("Listing or dates unavailable.");
        const other = await ctx.db
          .query("loans")
          .withIndex("by_tool", (q) => q.eq("toolId", l.toolId))
          .take(201);
        if (other.length > 200)
          throw Error("Too many reservations; contact support.");
        if (
          other.some(
            (x) => x._id !== l._id && x.status === "approved" && overlaps(l, x),
          )
        )
          throw Error("Another loan already uses these dates.");
      }
    }
    await ctx.db.patch(l._id, { status: a.status, updatedAt: Date.now() });
    await event(ctx, l._id, a.status);
  },
});
export const list = query({
  args: {
    view: v.union(v.literal("mine"), v.literal("incoming"), v.literal("all")),
  },
  handler: async (ctx, { view }) => {
    const me = await person(ctx);
    if (view === "all" && !admin(me))
      throw Error("Administrator access required.");
    const loans =
      view === "all"
        ? await ctx.db.query("loans").order("desc").take(200)
        : await ctx.db
            .query("loans")
            .withIndex(view === "mine" ? "by_borrower" : "by_lender", (q) =>
              view === "mine" ? q.eq("borrower", me) : q.eq("lender", me),
            )
            .order("desc")
            .take(200);
    return Promise.all(
      loans.map(async (l) => ({
        id: l._id,
        tool: (await ctx.db.get(l.toolId))?.name ?? "Removed listing",
        from: l.from,
        to: l.to,
        status: l.status,
        canDecide: me === l.lender && l.status === "requested",
        canReturn:
          (me === l.lender || me === l.borrower) && l.status === "approved",
        activity: (
          await ctx.db
            .query("activity")
            .withIndex("by_loan", (q) => q.eq("loanId", l._id))
            .take(20)
        ).map((e) => ({ kind: e.kind, at: e.at })),
        automation: (
          await ctx.db
            .query("outbox")
            .withIndex("by_loan", (q) => q.eq("loanId", l._id))
            .take(20)
        ).map((e) => ({
          delivered: e.delivered,
          attempts: e.attempts,
          error: e.error ? "Delivery needs attention" : undefined,
        })),
      })),
    );
  },
});
