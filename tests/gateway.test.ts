// @vitest-environment node
import { createServer, type Server } from "node:http";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { beforeAll, afterAll, it, expect } from "vitest";
import { signedHeaders, verifySignature } from "../lib/signing";
let mock: Server, child: ChildProcess, origin: string;
const secret = "automation-test-only-012345678901234567890",
  workflow = "workflow-test-only-012345678901234567890",
  webhook = "webhook-test-only-012345678901234567890";
let forwarded = 0,
  callbacks = 0;
beforeAll(async () => {
  mock = createServer(async (req, res) => {
    let body = "";
    for await (const b of req) body += b;
    res.setHeader("content-type", "application/json");
    if (req.url === "/webhook/lendloop-events") {
      if (req.headers["x-gateway-key"] !== webhook) {
        res.writeHead(401).end("{}");
        return;
      }
      forwarded++;
      res.end("{}");
      return;
    }
    const headers = new Headers(
      Object.entries(req.headers).filter(([, v]) => typeof v === "string") as [
        string,
        string,
      ][],
    );
    if (
      !(await verifySignature(secret, headers, req.method!, req.url!, body))
    ) {
      res.writeHead(401).end("{}");
      return;
    }
    callbacks++;
    res.end('{"recorded":true}');
  });
  mock.listen(0, "127.0.0.1");
  await once(mock, "listening");
  const port = (mock.address() as { port: number }).port;
  child = spawn(process.execPath, ["gateway/server.mjs"], {
    env: {
      ...process.env,
      PORT: "0",
      AUTOMATION_SECRET: secret,
      WORKFLOW_KEY: workflow,
      N8N_WEBHOOK_KEY: webhook,
      CONVEX_SITE_URL: `http://127.0.0.1:${port}`,
      N8N_URL: `http://127.0.0.1:${port}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise<void>((resolve, reject) => {
    let output = "";
    const timeout = setTimeout(
      () => reject(Error("Gateway did not start")),
      10000,
    );
    child.stdout!.on("data", (b) => {
      output += b;
      const m = output.match(/listening on (\d+)/);
      if (m) {
        origin = `http://127.0.0.1:${m[1]}`;
        clearTimeout(timeout);
        resolve();
      }
    });
    child.once("exit", () => {
      clearTimeout(timeout);
      reject(Error("Gateway exited before listening"));
    });
  });
});
afterAll(async () => {
  child?.kill();
  if (mock) await new Promise<void>((r) => mock.close(() => r()));
});
it("blocks unauthenticated n8n callbacks", async () => {
  const r = await fetch(origin + "/notify", { method: "POST", body: "{}" });
  expect(r.status).toBe(401);
  expect(callbacks).toBe(0);
});
it("validates an incoming signature before forwarding; rejects exact replay and tampering", async () => {
  const body = JSON.stringify({
      eventId: "evt",
      loanId: "loan",
      status: "requested",
    }),
    headers = await signedHeaders(secret, "POST", "/events", body);
  expect(
    (await fetch(origin + "/events", { method: "POST", headers, body })).status,
  ).toBe(200);
  expect(forwarded).toBe(1);
  expect(
    (await fetch(origin + "/events", { method: "POST", headers, body })).status,
  ).toBe(409);
  expect(
    (
      await fetch(origin + "/events", {
        method: "POST",
        headers,
        body: body + " ",
      })
    ).status,
  ).toBe(401);
  expect(forwarded).toBe(1);
});
it("signs callbacks to the correct Convex HTTP route", async () => {
  const r = await fetch(origin + "/notify", {
    method: "POST",
    headers: { "x-workflow-key": workflow },
    body: JSON.stringify({ eventId: "evt", loanId: "loan" }),
  });
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({ recorded: true });
  expect(callbacks).toBe(1);
});
it("rejects oversized request bodies", async () => {
  expect(
    (
      await fetch(origin + "/events", {
        method: "POST",
        body: "x".repeat(17000),
      })
    ).status,
  ).toBe(413);
});
