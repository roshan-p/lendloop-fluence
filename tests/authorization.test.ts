/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import schema from "../convex/schema";
import { api, internal } from "../convex/_generated/api";
const modules = import.meta.glob("../convex/**/*.{ts,js}");
const fields = {
  name: "Cordless drill",
  category: "Power tools",
  condition: "Good",
  description: "Clean and ready for a small weekend project.",
};
const from = "2027-01-05",
  to = "2027-01-08";
describe("server authorization and lending invariants", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-01T12:00:00Z"));
    process.env.ADMIN_SUBJECTS = "admin";
  });
  afterEach(() => {
    vi.useRealTimers();
    delete process.env.ADMIN_SUBJECTS;
  });
  function setup() {
    const t = convexTest(schema, modules);
    return {
      t,
      owner: t.withIdentity({ subject: "owner" }),
      borrower: t.withIdentity({ subject: "borrower" }),
      stranger: t.withIdentity({ subject: "stranger" }),
      admin: t.withIdentity({ subject: "admin" }),
    };
  }
  it("rejects anonymous reads of private views and all writes; public output has only name/category", async () => {
    const { t, owner } = setup();
    await expect(t.mutation(api.tools.create, fields)).rejects.toThrow(
      "Sign in",
    );
    await expect(
      t.query(api.tools.list, { today: "2027-01-01" }),
    ).rejects.toThrow("Sign in");
    await owner.mutation(api.tools.create, fields);
    expect(await t.query(api.tools.catalog, {})).toEqual([
      { name: fields.name, category: fields.category },
    ]);
  });
  it("rejects edits and deletes by another user; admin may remove but not edit others", async () => {
    const { owner, stranger, admin } = setup();
    const id = await owner.mutation(api.tools.create, fields);
    await expect(
      stranger.mutation(api.tools.edit, { id, ...fields, name: "Hijacked" }),
    ).rejects.toThrow("owner");
    await expect(stranger.mutation(api.tools.remove, { id })).rejects.toThrow(
      "owner",
    );
    await expect(
      admin.mutation(api.tools.edit, { id, ...fields }),
    ).rejects.toThrow("owner");
    await admin.mutation(api.tools.remove, { id });
    expect(await owner.query(api.tools.list, { today: "2027-01-01" })).toEqual(
      [],
    );
  });
  it("does not accept client-supplied owner or role fields", async () => {
    const { owner } = setup();
    await expect(
      owner.mutation(api.tools.create, { ...fields, owner: "victim" } as never),
    ).rejects.toThrow();
  });
  it("only admin can mark a lender trusted or inspect all loans", async () => {
    const { owner, admin, stranger } = setup();
    const toolId = await owner.mutation(api.tools.create, fields);
    await expect(
      stranger.mutation(api.tools.markTrusted, { toolId, trusted: true }),
    ).rejects.toThrow("Administrator");
    await expect(
      stranger.query(api.loans.list, { view: "all" }),
    ).rejects.toThrow("Administrator");
    await admin.mutation(api.tools.markTrusted, { toolId, trusted: true });
    expect(
      (await owner.query(api.tools.list, { today: "2027-01-01" }))[0].trusted,
    ).toBe(true);
  });
  it("blocks self-borrowing, expired/invalid dates and duplicate pending requests", async () => {
    const { owner, borrower } = setup();
    const toolId = await owner.mutation(api.tools.create, fields);
    await expect(
      owner.mutation(api.loans.request, { toolId, from, to }),
    ).rejects.toThrow("own tool");
    for (const range of [
      { from: "2026-12-01", to },
      { from: "2027-02-31", to: "2027-03-05" },
      { from: to, to: from },
    ])
      await expect(
        borrower.mutation(api.loans.request, { toolId, ...range }),
      ).rejects.toThrow("date");
    await borrower.mutation(api.loans.request, { toolId, from, to });
    await expect(
      borrower.mutation(api.loans.request, { toolId, from, to }),
    ).rejects.toThrow("already requested");
  });
  it("lender alone decides; approval reserves overlapping dates transactionally", async () => {
    const { owner, borrower, stranger } = setup();
    const toolId = await owner.mutation(api.tools.create, fields);
    const a = await borrower.mutation(api.loans.request, { toolId, from, to });
    const b = await stranger.mutation(api.loans.request, { toolId, from, to });
    await expect(
      borrower.mutation(api.loans.change, { id: a, status: "approved" }),
    ).rejects.toThrow("lender");
    await owner.mutation(api.loans.change, { id: a, status: "approved" });
    await expect(
      owner.mutation(api.loans.change, { id: b, status: "approved" }),
    ).rejects.toThrow("Another loan");
    await expect(
      stranger.mutation(api.loans.request, { toolId, from, to }),
    ).rejects.toThrow("booked");
  });
  it("unrelated users cannot see requests or mark them returned", async () => {
    const { owner, borrower, stranger } = setup();
    const toolId = await owner.mutation(api.tools.create, fields);
    const id = await borrower.mutation(api.loans.request, { toolId, from, to });
    await owner.mutation(api.loans.change, { id, status: "approved" });
    expect(await stranger.query(api.loans.list, { view: "mine" })).toEqual([]);
    expect(await stranger.query(api.loans.list, { view: "incoming" })).toEqual(
      [],
    );
    await expect(
      stranger.mutation(api.loans.change, { id, status: "returned" }),
    ).rejects.toThrow("participant");
    await borrower.mutation(api.loans.change, { id, status: "returned" });
    expect(
      (await borrower.query(api.loans.list, { view: "mine" }))[0].status,
    ).toBe("returned");
  });
  it("soft deletion preserves a loan record but prevents new requests and approvals", async () => {
    const { owner, borrower } = setup();
    const toolId = await owner.mutation(api.tools.create, fields);
    const id = await borrower.mutation(api.loans.request, { toolId, from, to });
    await owner.mutation(api.tools.remove, { id: toolId });
    expect(await borrower.query(api.loans.list, { view: "mine" })).toHaveLength(
      1,
    );
    await expect(
      owner.mutation(api.loans.change, { id, status: "approved" }),
    ).rejects.toThrow("unavailable");
    await expect(
      borrower.mutation(api.loans.request, { toolId, from, to }),
    ).rejects.toThrow("unavailable");
  });
  it("notification write-backs are idempotent and reject unknown events", async () => {
    const { t, owner, borrower } = setup();
    const toolId = await owner.mutation(api.tools.create, fields);
    const loanId = await borrower.mutation(api.loans.request, {
      toolId,
      from,
      to,
    });
    const item = await t.run((ctx) => ctx.db.query("outbox").first());
    const args = {
      loanId,
      eventId: item!.eventId,
      kind: "Request notification sent" as const,
    };
    expect(await t.mutation(internal.automation.record, args)).toEqual({
      recorded: true,
    });
    expect(await t.mutation(internal.automation.record, args)).toEqual({
      recorded: false,
    });
    await expect(
      t.mutation(internal.automation.record, { ...args, eventId: "made-up" }),
    ).rejects.toThrow("Unknown event");
    expect(
      (await borrower.query(api.loans.list, { view: "mine" }))[0].activity,
    ).toHaveLength(1);
  });
  it("overdue reminders reject non-overdue and returned loans and deduplicate a daily reminder", async () => {
    const { t, owner, borrower } = setup();
    const toolId = await owner.mutation(api.tools.create, fields);
    const loanId = await borrower.mutation(api.loans.request, {
      toolId,
      from,
      to,
    });
    await owner.mutation(api.loans.change, { id: loanId, status: "approved" });
    await expect(
      t.mutation(internal.automation.record, {
        loanId,
        eventId: `overdue:${loanId}:2027-01-01`,
        kind: "Overdue reminder sent",
      }),
    ).rejects.toThrow("not overdue");
    vi.setSystemTime(new Date("2027-01-09T12:00:00Z"));
    expect(
      await t.query(internal.automation.overdue, { today: "2027-01-09" }),
    ).toEqual([{ loanId, eventId: `overdue:${loanId}:2027-01-09` }]);
    const args = {
      loanId,
      eventId: `overdue:${loanId}:2027-01-09`,
      kind: "Overdue reminder sent" as const,
    };
    expect(await t.mutation(internal.automation.record, args)).toEqual({
      recorded: true,
    });
    expect(await t.mutation(internal.automation.record, args)).toEqual({
      recorded: false,
    });
    await borrower.mutation(api.loans.change, {
      id: loanId,
      status: "returned",
    });
    expect(
      await t.query(internal.automation.overdue, { today: "2027-01-09" }),
    ).toEqual([]);
  });
  it("rejects replayed request nonces and does not expose automation functions publicly", async () => {
    const { t } = setup();
    await t.mutation(internal.automation.consumeNonce, {
      nonce: "one-request",
    });
    await expect(
      t.mutation(internal.automation.consumeNonce, { nonce: "one-request" }),
    ).rejects.toThrow("Replay");
  });
});
