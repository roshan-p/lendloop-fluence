import { env } from "./_generated/server";
import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { verifySignature } from "../lib/signing";
import type { Id } from "./_generated/dataModel";
const http = httpRouter();
for (const path of ["/automation/overdue", "/automation/record"]) {
  const method = path.endsWith("overdue") ? "GET" : "POST";
  http.route({
    path,
    method,
    handler: httpAction(async (ctx, req) => {
      const raw = await req.text();
      if (raw.length > 16384) return new Response("Too large", { status: 413 });
      try {
        if (
          !(await verifySignature(
            env.AUTOMATION_SECRET ?? "",
            req.headers,
            method,
            path,
            raw,
          ))
        )
          return new Response("Unauthorized", { status: 401 });
        await ctx.runMutation(internal.automation.consumeNonce, {
          nonce: req.headers.get("x-nonce")!,
        });
        if (method === "GET")
          return Response.json(
            await ctx.runQuery(internal.automation.overdue, {
              today: new Date().toISOString().slice(0, 10),
            }),
          );
        const a = JSON.parse(raw);
        if (
          typeof a.loanId !== "string" ||
          typeof a.eventId !== "string" ||
          !["Request notification sent", "Overdue reminder sent"].includes(
            a.kind,
          )
        )
          return new Response("Invalid request", { status: 400 });
        return Response.json(
          await ctx.runMutation(internal.automation.record, {
            loanId: a.loanId as Id<"loans">,
            eventId: a.eventId,
            kind: a.kind,
          }),
        );
      } catch {
        return new Response("Request rejected", { status: 400 });
      }
    }),
  });
}
export default http;
