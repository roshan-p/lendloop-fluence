import { it, expect } from "vitest";
import { signedHeaders, verifySignature } from "../lib/signing";
const secret = "test-secret-only-not-a-deployment-key-0123456789";
it("verifies the exact signed body, method and path; rejects tampering and stale timestamps", async () => {
  const now = Date.now(),
    body = '{"eventId":"evt-1"}',
    headers = new Headers(
      await signedHeaders(secret, "POST", "/events", body, now),
    );
  expect(
    await verifySignature(secret, headers, "POST", "/events", body, now),
  ).toBe(true);
  for (const [method, path, payload] of [
    ["GET", "/events", body],
    ["POST", "/other", body],
    ["POST", "/events", body + " "],
  ])
    expect(
      await verifySignature(secret, headers, method, path, payload, now),
    ).toBe(false);
  expect(
    await verifySignature(
      secret,
      headers,
      "POST",
      "/events",
      body,
      now + 300001,
    ),
  ).toBe(false);
});
it("fails closed for malformed signatures, missing headers and weak configuration", async () => {
  expect(
    await verifySignature(secret, new Headers(), "POST", "/events", ""),
  ).toBe(false);
  await expect(signedHeaders("weak", "POST", "/events", "")).rejects.toThrow(
    "32",
  );
});
