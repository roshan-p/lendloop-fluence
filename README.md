# LendLoop

**Borrow what you need. Lend what you don’t.**

A small tool-lending board built for Fluence's full-stack exercise. Next.js App Router, TypeScript, Clerk, Convex and two n8n automations. Written with AI assistance for Roshan Pandey's application; no patient data or Fluence code is used.

## What works

- Public Convex catalog returns **only tool names and categories**. No owner IDs, descriptions, loan information or contact details.
- Clerk sign-in unlocks the live tool shelf, category filters, listing creation/editing, date-based requests, incoming requests, approvals/declines and returns.
- **Authorization lives in Convex functions.** Owners edit their own listings. Owners or admins can remove listings. Only a lender approves/declines. Only a loan participant can record a return. Admins can inspect all loans and mark a lender trusted; they cannot approve someone else's loan.
- Approval checks overlapping reservations in the same Convex transaction. Pending requests do not reserve inventory. Dates are inclusive, UTC calendar dates, up to 31 days long.
- Soft deletion keeps loan history intact while preventing new requests/approvals for a removed tool.
- Transactional outbox schedules status notifications. Failed delivery retries up to five times with exponential backoff; failure is persisted and shown alongside the loan.
- Daily n8n workflow fetches overdue approved loans and records one reminder per loan per UTC day. Activity appears on requests.
- Notifications are **logged mocks**, as allowed by the brief. They address loan participants by loan reference, without transmitting emails, names or tool descriptions to n8n. This is not a live email delivery service.

## Run the app

Prerequisites: Node 24+, npm, and free development applications in Clerk and Convex (or Convex's local development backend). Docker is needed for n8n and the automation gateway.

```sh
npm ci
cp .env.example .env.local
```

1. Create a Clerk development application. Set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` in `.env.local`.
2. Activate Clerk's **Convex integration**. Copy the Clerk Frontend API / issuer URL. Follow the [official Convex–Clerk guide](https://docs.convex.dev/auth/clerk).
3. Run `npx convex dev` to select a project or a local backend. It generates `NEXT_PUBLIC_CONVEX_URL` and the Convex HTTP actions URL. Keep this process running.
4. In a second terminal set backend configuration:

```sh
npx convex env set CLERK_JWT_ISSUER_DOMAIN 'https://YOUR-CLERK-ISSUER'
npx convex env set ADMIN_SUBJECTS 'YOUR-CLERK-USER-ID'
```

The admin allowlist is server configuration containing Clerk subjects, separated by commas. **Never derive administrator access from client-editable profile metadata.** Ordinary signed-in users need no extra provisioning. Sign in once to obtain your Clerk subject; add only the intended administrator.

5. Run `npm run dev`, open `http://localhost:3000`, and sign in with two separate development users to lend and borrow. Never put deployment secrets in any `NEXT_PUBLIC_` variable.

If the public keys or Convex URL are missing, the app shows a setup page. If the backend issuer is missing/empty, no Clerk identity can authenticate and every private function fails closed. There is no fake-login route, seeded admin, hardcoded account or bypass token.

## Run n8n automation

Three importable workflow JSON files live in [`n8n/`](n8n/): status notifications, daily overdue reminders, and a redacted error handler. All import **inactive** to avoid unintended execution.

1. Generate **four different** random secrets of at least 32 characters, e.g. `openssl rand -hex 32` separately for each. Set these in `.env.local`: `AUTOMATION_SECRET`, `WORKFLOW_KEY`, `N8N_WEBHOOK_KEY`, `N8N_ENCRYPTION_KEY`. These files are ignored by Git.
2. Set `CONVEX_SITE_URL` to your Convex HTTP actions origin (`https://...convex.site`, not `.convex.cloud`). For a local backend from Docker, use `http://host.docker.internal:3211` if that is your local HTTP port.
3. Start containers:

```sh
docker compose --env-file .env.local up -d
```

4. Open `http://localhost:5678`, complete n8n's local owner setup, and import all three JSON files. No n8n Cloud subscription is needed. No passwords are included in the repository.
5. Create two **Header Auth** credentials in n8n:

   | Credential name       | Header name      | Value                  |
   | --------------------- | ---------------- | ---------------------- |
   | LendLoop gateway key  | `x-gateway-key`  | your `N8N_WEBHOOK_KEY` |
   | LendLoop workflow key | `x-workflow-key` | your `WORKFLOW_KEY`    |

   Select the gateway credential on the Webhook node. Select the workflow credential on every HTTP Request node. The export contains only credential references; replace them with your saved credentials after importing. Secrets never belong in exported workflow JSON.

6. Save the error-handler workflow and select it in **Settings → Error workflow** for both main workflows. Activate the two main workflows. The request webhook uses its production `/webhook/lendloop-events` endpoint, not the test endpoint.
7. Set `AUTOMATION_SECRET` on Convex to the same value used by the gateway. Set `AUTOMATION_GATEWAY_URL` on Convex to an origin it can reach. A cloud Convex deployment needs an HTTPS-reachable gateway; localhost is not reachable from the cloud. For local Convex, use the published gateway port `http://127.0.0.1:8123`.

```sh
npx convex env set AUTOMATION_SECRET 'YOUR-RANDOM-SHARED-SECRET'
npx convex env set AUTOMATION_GATEWAY_URL 'https://YOUR-GATEWAY-ORIGIN'
docker compose --env-file .env.local logs -f gateway
```

Create or change a loan. The request workflow invokes the gateway, writes an idempotent receipt and prints a `mock-notification` log. Run the overdue workflow manually to exercise it without waiting for the 08:00 UTC schedule. No overdue loans correctly produces zero reminders. The error workflow logs a redacted failure and n8n retains the execution error for inspection.

## Architecture and security decisions

```text
Browser ─ Clerk JWT ─→ Convex queries/mutations (identity + ownership checks)
                            │ atomic loan + outbox
                            ▼
                      scheduled action / retries
                            │ timestamped HMAC
                            ▼
                 automation gateway ─ Header Auth ─→ n8n webhook
                            ▲                            │
                            └──── separate Header Auth ──┘
                            │ timestamped HMAC
                            ▼
                    Convex HTTP receipt / overdue API
```

- HMAC-SHA256 uses WebCrypto, signing **timestamp, nonce, method, path and exact body**. Verification rejects modified bodies, wrong paths/methods, malformed headers and timestamps outside five minutes. Never parse/re-serialize the body before verifying it.
- The gateway verifies incoming Convex signatures **before** invoking n8n. n8n's webhook additionally requires its own Header Auth credential. n8n calls the gateway with a separate workflow credential; the gateway signs its requests back to Convex. n8n never receives the Convex signing key.
- Convex persists nonce use transactionally for replay rejection. The gateway has an additional short-lived in-memory replay cache. Durable event IDs, not gateway memory, protect callback idempotency across restarts.
- A notification receipt must reference an actual outbox event for that loan. A reminder must reference a currently approved, overdue loan and its canonical daily event ID. Duplicate callbacks return `recorded: false` and do not duplicate activity.
- The signed HTTP surface can only read minimized overdue references and record notifications. It cannot create tools, approve loans, grant admin rights or read user profiles.
- Request bodies are capped at 16 KiB; outgoing HTTP calls have timeouts. Error responses/logs omit bodies, credentials and backend stack traces. React escapes displayed listing text; no HTML injection API is used.
- Docker binds n8n and gateway ports to loopback. Keep n8n private in production; expose only the signed gateway ingress through HTTPS. Do not disable TLS checks or n8n authentication.

## Verification

```sh
npm run typecheck
npm test
npm run build
```

All 17 tests pass, along with TypeScript checks and the Next.js production build. The Convex integration tests use `convex-test` with distinct signed-in identities. They exercise the real query/mutation handlers, not a duplicate access-policy implementation. Tests cover anonymous access, owner/admin boundaries, injected ownership, private request visibility, self-borrowing, invalid dates, conflicting approvals, returns, soft deletion, receipt deduplication and replayed nonces. Signing tests verify exact-message interoperability and rejection cases. Gateway integration tests start the actual HTTP server with local mock services and verify authentication, signed forwarding, replay rejection, callbacks and request-size limits.

**Validation limits:** this repository does not include a provisioned Clerk account or cloud deployment, so a real Clerk sign-in and the imported n8n workflows need the configuration above. Automated backend tests are not a claim that an external Clerk/n8n deployment was tested. No live demo or production readiness is claimed.

## What I would change for production

- Replace logged mocks with a durable notification outbox and a delivery provider supporting idempotency keys. Recording before logging makes the demo mock at-most-once; a crash between those steps can lose a mock log. Do not reuse that sequence for real customer email.
- Add rate limits, per-user listing quotas, monitoring/alerts for exhausted retries and a controlled manual redrive mechanism.
- Paginate and index large collections rather than relying on this exercise's small-data limits; add retention rules for old loans, outbox events and n8n execution data. Treat Clerk subjects and loan references as pseudonymous personal data.
- Use managed secrets, private service networking and HTTPS everywhere; pin the n8n container digest after validating the deployment version. The compose file uses the official `stable` tag for local setup, not an immutable production release.
- Add integration tests against real Clerk development JWTs, a deployed/local Convex backend, n8n and a mock email provider; add browser accessibility and multi-user end-to-end tests.
- Add an event-version field, structured trace IDs, realistic load tests and exhaustive concurrency tests against Convex's actual transaction engine. Local mocks don't prove distributed transaction behavior.

## AI assistance

AI assisted implementation, tests and documentation. The application email should disclose this explicitly. This exercise is separate from commercial work and must not be presented as a previously shipped production system.
