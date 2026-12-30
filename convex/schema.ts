import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
export default defineSchema({
  tools: defineTable({
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
    owner: v.string(),
    deleted: v.boolean(),
  })
    .index("by_owner", ["owner"])
    .index("by_deleted", ["deleted"]),
  loans: defineTable({
    toolId: v.id("tools"),
    borrower: v.string(),
    lender: v.string(),
    from: v.string(),
    to: v.string(),
    status: v.union(
      v.literal("requested"),
      v.literal("approved"),
      v.literal("declined"),
      v.literal("returned"),
    ),
    updatedAt: v.number(),
  })
    .index("by_tool", ["toolId"])
    .index("by_borrower", ["borrower"])
    .index("by_lender", ["lender"])
    .index("by_status", ["status"]),
  trust: defineTable({ subject: v.string(), trusted: v.boolean() }).index(
    "by_subject",
    ["subject"],
  ),
  activity: defineTable({
    loanId: v.id("loans"),
    eventId: v.string(),
    kind: v.string(),
    at: v.number(),
  })
    .index("by_event", ["eventId"])
    .index("by_loan", ["loanId"]),
  outbox: defineTable({
    loanId: v.id("loans"),
    eventId: v.string(),
    status: v.string(),
    attempts: v.number(),
    delivered: v.boolean(),
    error: v.optional(v.string()),
  })
    .index("by_loan", ["loanId"])
    .index("by_event", ["eventId"]),
  nonces: defineTable({ nonce: v.string(), at: v.number() })
    .index("by_nonce", ["nonce"])
    .index("by_at", ["at"]),
});
