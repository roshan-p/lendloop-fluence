import { query, mutation } from "./_generated/server";
import { v } from "convex/values";
import { person, admin, requireAdmin } from "./access";
import { text, categories, conditions } from "../lib/rules";
const fields = {
  name: v.string(),
  category: v.string(),
  condition: v.string(),
  description: v.string(),
};
function clean(a: {
  name: string;
  category: string;
  condition: string;
  description: string;
}) {
  if (
    !categories.includes(a.category as (typeof categories)[number]) ||
    !conditions.includes(a.condition as (typeof conditions)[number])
  )
    throw Error("Invalid category or condition.");
  return {
    ...a,
    name: text(a.name, "Name", 80),
    description: text(a.description, "Description", 500),
  };
}
// This public projection deliberately exposes neither IDs nor owner information.
export const catalog = query({
  args: {},
  handler: async (ctx) =>
    (
      await ctx.db
        .query("tools")
        .withIndex("by_deleted", (q) => q.eq("deleted", false))
        .take(200)
    ).map((t) => ({ name: t.name, category: t.category })),
});
export const account = query({
  args: {},
  handler: async (ctx) => {
    const subject = await person(ctx);
    return { isAdmin: admin(subject) };
  },
});
export const list = query({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const subject = await person(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_deleted", (q) => q.eq("deleted", false))
      .take(200);
    return Promise.all(
      tools.map(async (t) => {
        const loans = await ctx.db
          .query("loans")
          .withIndex("by_tool", (q) => q.eq("toolId", t._id))
          .take(201);
        if (loans.length > 200)
          throw Error("Too many reservations; contact support.");
        const trust = await ctx.db
          .query("trust")
          .withIndex("by_subject", (q) => q.eq("subject", t.owner))
          .unique();
        return {
          id: t._id,
          name: t.name,
          category: t.category,
          condition: t.condition,
          description: t.description,
          mine: t.owner === subject,
          canRemove: t.owner === subject || admin(subject),
          trusted: trust?.trusted ?? false,
          available: !loans.some(
            (l) => l.status === "approved" && l.to >= today,
          ),
        };
      }),
    );
  },
});
export const create = mutation({
  args: fields,
  handler: async (ctx, a) =>
    ctx.db.insert("tools", {
      ...clean(a),
      owner: await person(ctx),
      deleted: false,
    }),
});
export const edit = mutation({
  args: { id: v.id("tools"), ...fields },
  handler: async (ctx, { id, ...a }) => {
    const me = await person(ctx),
      t = await ctx.db.get(id);
    if (!t || t.deleted || t.owner !== me)
      throw Error("Only the owner can edit this listing.");
    await ctx.db.patch(id, clean(a));
  },
});
export const remove = mutation({
  args: { id: v.id("tools") },
  handler: async (ctx, { id }) => {
    const me = await person(ctx),
      t = await ctx.db.get(id);
    if (!t || (!admin(me) && t.owner !== me))
      throw Error(
        "Only the owner or an administrator can remove this listing.",
      );
    await ctx.db.patch(id, { deleted: true });
  },
});
export const markTrusted = mutation({
  args: { toolId: v.id("tools"), trusted: v.boolean() },
  handler: async (ctx, a) => {
    await requireAdmin(ctx);
    const t = await ctx.db.get(a.toolId);
    if (!t) throw Error("Listing not found.");
    const old = await ctx.db
      .query("trust")
      .withIndex("by_subject", (q) => q.eq("subject", t.owner))
      .unique();
    if (old) await ctx.db.patch(old._id, { trusted: a.trusted });
    else await ctx.db.insert("trust", { subject: t.owner, trusted: a.trusted });
  },
});
