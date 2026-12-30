import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { signedHeaders, verifySignature } from "../lib/signing.ts";
const {
  AUTOMATION_SECRET = "",
  WORKFLOW_KEY = "",
  N8N_WEBHOOK_KEY = "",
  CONVEX_SITE_URL = "",
  N8N_URL = "http://n8n:5678",
} = process.env;
for (const [name, value] of Object.entries({
  AUTOMATION_SECRET,
  WORKFLOW_KEY,
  N8N_WEBHOOK_KEY,
}))
  if (value.length < 32) throw Error(`${name} needs at least 32 characters`);
function equal(a, b) {
  const x = Buffer.from(a ?? ""),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
async function convex(path, method = "GET", data) {
  const body = data ? JSON.stringify(data) : "";
  const res = await fetch(`${CONVEX_SITE_URL}${path}`, {
    method,
    headers: await signedHeaders(AUTOMATION_SECRET, method, path, body),
    ...(body ? { body } : {}),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Error("Convex request failed");
  return res.json();
}
// Replay cache is an additional gateway check. Durable Convex event IDs make
// retries harmless even after gateway restarts or with multiple instances.
const seen = new Map();
const server = createServer(async (req, res) => {
  res.setHeader("content-type", "application/json");
  try {
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 16384) {
        res.writeHead(413).end("{}");
        return;
      }
    }
    const path = new URL(req.url, "http://gateway").pathname;
    if (path === "/events" && req.method === "POST") {
      const headers = new Headers(
        Object.entries(req.headers).filter(([, v]) => typeof v === "string"),
      );
      if (
        !(await verifySignature(AUTOMATION_SECRET, headers, "POST", path, raw))
      ) {
        res.writeHead(401).end("{}");
        return;
      }
      const nonce = headers.get("x-nonce");
      for (const [n, at] of seen) if (Date.now() - at > 600000) seen.delete(n);
      if (seen.has(nonce)) {
        res.writeHead(409).end("{}");
        return;
      }
      seen.set(nonce, Date.now());
      const data = JSON.parse(raw);
      if (
        !data.eventId ||
        !data.loanId ||
        !["requested", "approved", "declined", "returned"].includes(data.status)
      )
        throw Error("Invalid event");
      const next = await fetch(`${N8N_URL}/webhook/lendloop-events`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-gateway-key": N8N_WEBHOOK_KEY,
        },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(10000),
      });
      if (!next.ok) throw Error("n8n workflow failed");
      res.end('{"accepted":true}');
      return;
    }
    if (!equal(req.headers["x-workflow-key"], WORKFLOW_KEY)) {
      res.writeHead(401).end("{}");
      return;
    }
    if (path === "/overdue" && req.method === "GET") {
      res.end(JSON.stringify({ loans: await convex("/automation/overdue") }));
      return;
    }
    if ((path === "/notify" || path === "/remind") && req.method === "POST") {
      const a = JSON.parse(raw);
      const kind =
        path === "/remind"
          ? "Overdue reminder sent"
          : "Request notification sent";
      const result = await convex("/automation/record", "POST", {
        eventId: a.eventId,
        loanId: a.loanId,
        kind,
      });
      if (result.recorded)
        console.info(
          JSON.stringify({
            kind: "mock-notification",
            eventId: a.eventId,
            loanId: a.loanId,
          }),
        );
      res.end(JSON.stringify(result));
      return;
    }
    if (path === "/failure" && req.method === "POST") {
      console.error(
        JSON.stringify({
          kind: "n8n-workflow-failure",
          at: new Date().toISOString(),
        }),
      );
      res.end('{"logged":true}');
      return;
    }
    res.writeHead(404).end("{}");
  } catch {
    console.error(
      JSON.stringify({
        kind: "automation-request-failed",
        at: new Date().toISOString(),
      }),
    );
    res.writeHead(502).end('{"error":"Automation failed; retry with backoff"}');
  }
});
server.listen(Number(process.env.PORT ?? 8123), "0.0.0.0", () =>
  console.info(`Automation gateway listening on ${server.address().port}`),
);
