// WebCrypto is shared by Convex and Node. No custom cryptographic primitive.
const encoder = new TextEncoder();
export function secretKey(secret: string) {
  if (secret.length < 32)
    throw Error("Automation secret must be at least 32 characters.");
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}
function message(
  timestamp: string,
  nonce: string,
  method: string,
  path: string,
  body: string,
) {
  return encoder.encode(
    [timestamp, nonce, method.toUpperCase(), path, body].join("\n"),
  );
}
export async function signedHeaders(
  secret: string,
  method: string,
  path: string,
  body: string,
  now = Date.now(),
) {
  const timestamp = String(now),
    nonce = crypto.randomUUID();
  const signature = await crypto.subtle.sign(
    "HMAC",
    await secretKey(secret),
    message(timestamp, nonce, method, path, body),
  );
  return {
    "content-type": "application/json",
    "x-timestamp": timestamp,
    "x-nonce": nonce,
    "x-signature": Array.from(new Uint8Array(signature), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join(""),
  };
}
export async function verifySignature(
  secret: string,
  headers: Headers,
  method: string,
  path: string,
  body: string,
  now = Date.now(),
) {
  const ts = headers.get("x-timestamp") ?? "",
    nonce = headers.get("x-nonce") ?? "",
    sig = headers.get("x-signature") ?? "";
  if (
    !/^\d{13}$/.test(ts) ||
    Math.abs(now - Number(ts)) > 300000 ||
    !/^[\w-]{16,80}$/.test(nonce) ||
    !/^([a-f0-9]{2}){32}$/.test(sig)
  )
    return false;
  const bytes = new Uint8Array(sig.match(/../g)!.map((x) => parseInt(x, 16)));
  return crypto.subtle.verify(
    "HMAC",
    await secretKey(secret),
    bytes,
    message(ts, nonce, method, path, body),
  );
}
