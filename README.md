<div align="center">

# 🔐 Qeet ID for Node.js

**The server-side SDK for Qeet ID: manage an organization's people and access, verify webhooks and access tokens, and run OAuth flows from Node.js.**

[![Node.js](https://img.shields.io/badge/Node.js-22.12%2B-5FA04E?logo=nodedotjs&logoColor=white)](#-install)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](#-typescript-and-modules)
[![ESM + CJS](https://img.shields.io/badge/modules-ESM%20%2B%20CJS-F7DF1E)](#-typescript-and-modules)
[![Runtime dependencies](https://img.shields.io/badge/runtime%20dependencies-0-2EA043)](package.json)
[![Tests](https://img.shields.io/badge/tests-427%20passing-2EA043)](test)

[📖 Docs](#-learn-more) · [🚀 Quick start](#-quick-start) · [🧩 API](#-resources) · [📝 Changelog](CHANGELOG.md) · [🏗️ Architecture](docs/architecture/ARCHITECTURE.md)

</div>

> [!IMPORTANT]
> Use it on servers only. It authenticates with a secret API key that must never reach a browser.

## 📦 What's inside

| | |
|:--|:--|
| 🧭 **Typed client** | One `QeetID` client with 38 resource namespaces and **266 API calls**, each checked against the server's OpenAPI documents. Every request, response and error code is typed |
| 🚨 **Typed errors** | A `QeetIDError` hierarchy: one class per HTTP status, `SessionRevokedError`, `OAuthError`, `NetworkError`, `TimeoutError`. Each carries a stable `code` and the `requestId` |
| 🔁 **Safe retries** | Exponential backoff with jitter and `Retry-After`, only for requests that can't act twice. Idempotency keys sent automatically on the nine creates the API makes idempotent |
| 📄 **Pagination** | `for await` walks every item across pages; whole lists come as `{ data, truncated }` |
| 🪝 **Webhooks** | Timestamped HMAC-SHA256 verification, constant-time, two secrets during a rotation, a five-minute replay window, typed events |
| 🔑 **Access tokens** | Local ES256 verification against the issuer's signing keys, with a required issuer and audience, and an organization check; ML-DSA-65/87 (post-quantum) with `postQuantum` |
| 🤝 **OAuth** | Client credentials (with `expires_in`), authorization code, refresh, token exchange, device and CIBA grants, introspection, revocation, a token guard |
| 🪶 **Lean** | No runtime dependencies (`fetch`, Web Crypto and `node:crypto` only), ES module and CommonJS builds, one file per module for tree shaking |

## 🔗 How it fits

```mermaid
flowchart LR
    subgraph you["🖥️ Your server"]
        SDK["@qeet-id/node"]
    end
    SDK -->|"ApiKey · retries · idempotency keys"| API["☁️ api.id.qeet.in"]
    API -->|"signed webhooks"| SDK
    App["📱 Your apps"] -->|"access tokens"| SDK
    SDK -.->|"JWKS, cached"| API
```

## 📥 Install

Node.js 22.12 or later; tested on 22, 24 and 26.

```sh
npm install @qeet-id/node
# or: bun add @qeet-id/node · pnpm add @qeet-id/node · yarn add @qeet-id/node
```

## 🚀 Quick start

Create an API key in the Qeet ID console and keep it in a secret store.

```ts
import { QeetID } from "@qeet-id/node";

const qeetId = new QeetID({ apiKey: process.env.QEET_ID_API_KEY });
const organizationId = process.env.QEET_ID_ORGANIZATION_ID!;

const user = await qeetId.users.create({
  organization_id: organizationId,
  email: "meera@brightleaffoods.in",
  display_name: "Meera Iyer",
});

await qeetId.roles.assign(organizationId, user.id, financeRoleId);

const allowed = await qeetId.permissions.check({ user_id: user.id, organization_id: organizationId, permission: "invoice.approve" });
```

Create one client per process and share it: it is safe for concurrent use.

## ⚙️ Configuration

```ts
const qeetId = new QeetID({
  apiKey: process.env.QEET_ID_API_KEY,
  timeoutMs: 30_000,
  maxRetries: 2,
  appInfo: { name: "brightleaf-onboarding", version: "1.4.0" },
  logger: console,
});
```

| Option | Default | |
|:--|:--|:--|
| `apiKey` | none | Sent as `Authorization: ApiKey <key>`. Every management call needs it; the OAuth token endpoints, directory sign-in and credential verification work without it |
| `baseUrl` | `https://api.id.qeet.in` | Must be `https`; plain `http` only for `localhost` and `*.localhost` |
| `timeoutMs` | `30000` | Each attempt's limit, response body included |
| `maxRetries` | `2` | Retries after a transient failure, for retry-safe requests only; `0` turns them off |
| `headers` | `{}` | Sent on every request; can't replace `Authorization`, `Accept`, `Content-Type`, `User-Agent` or `Idempotency-Key` |
| `appInfo` | none | `{ name, version?, url? }`, put in front of the User-Agent |
| `logger` | none | Any object with `debug`, `info`, `warn`, `error` (`console` fits) |
| `fetch` | global `fetch` | For a proxy, custom TLS or tests |

Every method takes an options object last, overriding the client for that call:

```ts
await qeetId.users.get(userId, { timeoutMs: 5_000, maxRetries: 0, signal: AbortSignal.timeout(8_000) });
```

## 🧭 Resources

Identifiers come first, then the request body, then options. Request and response objects keep the API's
field names (`display_name`, `created_at`).

| Area | Namespaces |
|:--|:--|
| 👥 **Identity** | `organizations` (the organization) · `domains` · `users` · `groups` · `invitations` · `branding` |
| 🛡️ **Access** | `roles` · `permissions` · `relationships` (ReBAC tuples) · `decisions` (OpenID AuthZEN) · `authPolicies` · `securityPolicies` · `ipRules` · `threatDetection` (bots, risk, anomalies) |
| 🌐 **Federation** | `oauth` · `applications` (OAuth/OpenID clients and RFC 8707 resources) · `servicePrincipals` · `workloadIdentity` · `samlConnections` · `samlServiceProviders` · `ldapConnections` · `scim` · `socialProviders` · `adminPortalLinks` |
| 🛠️ **Developer** | `apiKeys` · `agents` · `verifiableCredentials` · `authHooks` · `webhooks` · `secrets` · `tokenVault` |
| 📊 **Operations** | `auditLogs` · `analytics` · `billing` · `gdpr` · `emailTemplates` · `sendingDomain` · `retention` · `logSinks` · `rateLimits` · `encryptionKeys` |

```ts
const page = await qeetId.auditLogs.list(organizationId, { action: "user.deleted", from: "2026-11-01T00:00:00Z" });
await qeetId.webhooks.update(organizationId, webhookId, { events: ["user.created", "user.deleted"] });
const { secret } = await qeetId.webhooks.rotateSecret(organizationId, webhookId);
const { data: secrets, truncated } = await qeetId.secrets.list(organizationId);
await qeetId.emailTemplates.update(organizationId, "invite", {
  content: { subject: "Join {{organization_name}}", heading: "You're invited", message: "{{inviter_name}} invited you.", button_text: "Join" },
});
```

The SDK covers the calls an API key may make. A person's own account (their sessions, factors, passkeys,
email changes) is theirs to manage through the hosted pages. What isn't wrapped yet is listed in
[docs/FUTURE.md](docs/FUTURE.md).

### 🧪 Test organizations

A test organization is an organization of its own for development or staging, under yours: its people,
applications and settings are its own, it has your plan, and it isn't billed. An API key may list and read
them; creating, joining, resetting and deleting one are a person's actions in the console, and refuse an API key
(`organization.test_needs_person`, or `step_up_required`).

```ts
const { data: tests, truncated } = await qeetId.organizations.testOrganizations.list(organizationId);
const staging = await qeetId.organizations.testOrganizations.get(organizationId, testOrganizationId);
staging.parent_organization_id; // the parent; null on any other organization
```

Every token issued in a test organization carries `test_organization: true` (`AccessTokenClaims`, introspection);
it's absent anywhere else, so your API can tell a test sign-in from a real one. Billing changes inside one are
refused with `ConflictError` `organization.test_billed_by_parent`.

## 🚨 Errors

Every failure is thrown. Branch on the class or on `code`, never on `message`.

| Class | When | Worth reading |
|:--|:--|:--|
| `BadRequestError` | 400 | `code`, `detail` |
| `AuthenticationError` | 401 | `code` |
| ↳ `SessionRevokedError` | 401 `auth.session_revoked` | sign in again; never retried |
| `PermissionDeniedError` | 403 | `code` |
| `NotFoundError` | 404 | |
| `ConflictError` | 409 | `code`, such as `idempotency.outcome_unknown` |
| `ValidationError` | 422 | `fields`: each field's `code` and `message` |
| `RateLimitError` | 429 | `retryAfterSeconds` |
| `InternalServerError` | 5xx | `requestId` |
| ↳ `ServiceUnavailableError` | 503 | `retryAfterSeconds` |
| `OAuthError` | an OAuth token endpoint refused | `code` is the RFC 6749 `error`, such as `invalid_grant` |
| `NetworkError` · `TimeoutError` | no response, or none in time | `cause` |
| `WebhookVerificationError` | a delivery failed verification | `code`, such as `signature_mismatch` |
| `TokenVerificationError` | an access token failed verification | `code`, such as `token_expired` |

All of them extend `QeetIDError`; the API ones extend `ApiError`, which also has `status`, `requestId`
(quote it to support), `metadata`, `retryable` and `headers`.

```ts
import { ConflictError, RateLimitError, ValidationError } from "@qeet-id/node";

try {
  await qeetId.users.create({ organization_id: organizationId, email });
} catch (error) {
  if (error instanceof ValidationError) {
    for (const field of error.fields) console.log(field.field, field.code, field.message);
  } else if (error instanceof ConflictError && error.code === "user.domain_managed_elsewhere") {
    // another organization manages that email domain
  } else if (error instanceof RateLimitError) {
    console.log(`retry in ${error.retryAfterSeconds} s, request ${error.requestId}`);
  } else {
    throw error;
  }
}
```

A mistake in your own arguments (an empty id, a malformed idempotency key) is a `TypeError` or `RangeError`.
A cancelled call rejects with the signal's reason. `instanceof` works even when both the CommonJS and the ES
module build of this package are loaded in one process.

## 🔁 Retries & timeouts

| | |
|:--|:--|
| ✅ **Retried** | `GET` and `DELETE`; POSTs that change nothing (permission and relationship checks, AuthZEN evaluations, previews, introspection); requests carrying an `Idempotency-Key` |
| ⚡ **After** | no response, a timeout, `408`, `429`, `500`, `502`, `503`, `504`, `409 idempotency.in_progress` |
| ⛔ **Never** | `PUT`, `PATCH` and other POSTs; OAuth grants (single-use); directory sign-in (counts toward the lockout); `401 auth.session_revoked`, whatever the server's `retryable` hint says |
| ⏱️ **Waits** | the server's `Retry-After` up to 60 s (a longer one is thrown as is), otherwise 0.5 s doubling to 8 s with jitter |

Each attempt has its own `timeoutMs`. An `AbortSignal` bounds the whole call, retries included:

```ts
await qeetId.users.get(userId, { signal: AbortSignal.timeout(10_000) });
```

### 🔂 Idempotency

`users.create`, `groups.create`, `invitations.create`, `servicePrincipals.create`, `apiKeys.create`,
`agents.create`, `webhooks.create`, `billing.checkout` and `billing.payInvoice` always send an
`Idempotency-Key`: one generated per call, so the SDK's own retries never create twice. Pass your own to make
retries across calls, deployments or processes safe too:

```ts
await qeetId.users.create(
  { organization_id: organizationId, email: "meera@brightleaffoods.in" },
  { idempotencyKey: `onboarding-${employee.id}` }, // 1 to 255 printable ASCII characters
);
```

The API keeps the answer for 24 hours. The same key with another body is refused (`422
idempotency.key_reused`); `409 idempotency.outcome_unknown` means the first request was interrupted: check
whether it took effect before trying again with a new key.

## 📄 Pagination

Paged lists (users, audit log, consent grants, SCIM users and groups, anomalies, decisions, webhook
deliveries, relationship objects) return a `PagePromise`: iterate it for every item, or await it for one page.

```ts
for await (const user of qeetId.users.list({ status: "active", limit: 100 })) {
  console.log(user.email);
}

const page = await qeetId.users.list({ limit: 50 });
page.data;                                  // this page
if (page.hasNextPage()) await page.getNextPage();
for await (const p of page.iterPages()) console.log(p.data.length);
```

Other lists come whole as `{ data, truncated }`; `truncated` is `true` when the API capped the list.

## 🪝 Webhooks

Each delivery is a signed POST whose body is an event:

```json
{ "id": "…", "type": "user.created", "organization_id": "…", "occurred_at": "2026-11-05T09:30:00Z", "data": { … } }
```

`constructWebhookEvent` checks `X-Qeet-Signature` (`sha256=` and the HMAC-SHA256 of `X-Qeet-Timestamp`, `.`
and the raw body) in constant time, refuses a delivery signed more than five minutes from now, and returns
the typed event. Always pass the **raw** body: a parsed and re-serialised one won't match.

**Express**

```ts
import express from "express";
import { constructWebhookEvent, WebhookVerificationError } from "@qeet-id/node";

app.post("/webhooks/qeet-id", express.raw({ type: "application/json" }), async (req, res) => {
  let event;
  try {
    event = constructWebhookEvent(req.body, req.headers, process.env.QEET_ID_WEBHOOK_SECRET!);
  } catch (error) {
    if (error instanceof WebhookVerificationError) return res.status(400).send(error.code);
    throw error;
  }
  if (await alreadyHandled(event.id)) return res.sendStatus(204); // deliveries can repeat
  if (event.type === "user.deleted") await removeLocalData(event.data);
  res.sendStatus(204);
});
```

**Next.js route handler, or any Fetch API server**

```ts
export async function POST(request: Request) {
  const event = constructWebhookEvent(await request.text(), request.headers, process.env.QEET_ID_WEBHOOK_SECRET!);
  // …
  return new Response(null, { status: 204 });
}
```

**node:http** — see [examples/webhook-receiver.ts](examples/webhook-receiver.ts).

| | |
|:--|:--|
| 🔄 **Rotating the secret** | `webhooks.rotateSecret()` returns a new secret; for 24 hours deliveries carry both signatures. Pass both meanwhile: `constructWebhookEvent(body, headers, [newSecret, oldSecret])` |
| 🧾 **Duplicates** | an event's `id` is the same in every delivery of it, retries included |
| 🆕 **Unknown events** | `event.type` may be newer than this SDK; ignore what you don't handle. `WEBHOOK_EVENT_TYPES` lists those this version knows |
| 🧪 **Testing** | `signWebhookPayload(body, secret)` signs a body the way Qeet ID does |
| ⚠️ **`X-Qeet-Event`** | isn't signed: read `event.type` instead |

## 🔑 Verifying access tokens

To accept Qeet ID access tokens in your own API, verify them locally against the issuer's signing keys:

```ts
import { createTokenVerifierFromDiscovery, TokenVerificationError } from "@qeet-id/node";

const verifier = await createTokenVerifierFromDiscovery({
  audience: "https://api.brightleaffoods.in",
  organizationId: process.env.QEET_ID_ORGANIZATION_ID!, // your organization's ID
});

const claims = await verifier.verify(bearerToken); // throws TokenVerificationError
claims.sub; claims.organization_id; claims.scope;
```

**Set `organizationId`.** Every Qeet ID organization's tokens come from the same issuer, so issuer and audience
alone let another organization's token in, with the scopes its own owner gave it. With `organizationId`, a token
whose `organization_id` is not yours is refused with `invalid_organization`. An API that serves several
organizations passes a list of their IDs. [examples/protect-an-api.ts](examples/protect-an-api.ts) requires it.

Or configure it directly with `new TokenVerifier({ issuer, audience, organizationId, jwksUrl })`. Both `issuer`
and `audience` are required. The verifier accepts ES256, needs a known `kid`, checks `iss`, `aud`, `exp`, `nbf`
and `iat` with 30 seconds of clock tolerance (`clockToleranceSeconds`), and takes its key URLs from its options
or the discovery document, never from the token. It caches the keys for the `max-age` the issuer sends, at most
one hour (five minutes without one, never under 30 seconds), and refetches them for an unknown `kid` at most
every 30 seconds: a key rotated in is found, a made-up one fails without a flood of requests. If the issuer
can't be reached, the keys in hand keep working until an hour after they were fetched; then tokens fail with
`jwks_unavailable` until it answers again.

### ML-DSA (post-quantum) tokens

An application can have its tokens signed with ML-DSA-65 or ML-DSA-87 (FIPS 204, RFC 9964) instead of ES256.
Their keys are published apart, at the discovery document's `pq_jwks_uri` (`/.well-known/jwks-pq.json`, a Qeet
ID extension); `jwks_uri` never holds them. Pass `postQuantum: true` to read that key set too:

```ts
const verifier = await createTokenVerifierFromDiscovery({ audience: "https://api.brightleaffoods.in", postQuantum: true });
```

It then verifies ES256 and ML-DSA tokens alike, each only with a key published for its own algorithm, so
`none`, HMAC and algorithm confusion are refused. Where the issuer has post-quantum tokens off, discovery has no
`pq_jwks_uri` and the verifier checks ES256 alone, without errors. `pq_jwks_uri` must be an https URL on
`jwks_uri`'s origin, or the verifier isn't built. Discovery and the key sets follow no redirect to plain http,
and the ML-DSA key set none off its origin, even with your own `fetch`. Configured directly, give both key sets:
`new TokenVerifier({ issuer, audience, jwksUrl, pqJwksUrl, postQuantum: true })`, for example from a document
`discover()` returned. With `jwksUrl` but no `pqJwksUrl`, only ES256 is accepted; with `baseUrl` alone, both
default to its `/.well-known/` paths, and a 404 from the ML-DSA set means post-quantum tokens are off.

ML-DSA needs Node.js 24.7 or later, where Web Crypto has it (Node prints an experimental-feature warning the
first time). On Node.js 22, an ML-DSA token is refused with `unsupported_algorithm`, saying so, and ES256
tokens still verify. ML-DSA tokens are larger: about 4.4 KB (ML-DSA-65) or 6.2 KB (ML-DSA-87).

A token verified offline stays valid until it expires, even if its session was revoked. Where revocation must
take effect at once, introspect instead:

```ts
const guard = qeetId.oauth.createTokenGuard({
  audience: "https://mcp.brightleaffoods.in",
  client_id: process.env.MCP_CLIENT_ID!,
  client_secret: process.env.MCP_CLIENT_SECRET!,
});
const claims = await guard.verify(bearerToken, ["files:read"]); // AuthenticationError or PermissionDeniedError
```

## 🛰️ MCP servers

An MCP server protected by Qeet ID serves RFC 9728 metadata that names Qeet ID, and answers a refused token
with a `WWW-Authenticate` header that points to it (MCP authorization, revision 2025-11-25):

```ts
import { challengeFor, protectedResourceMetadataFromDiscovery } from "@qeet-id/node";

const resource = "https://mcp.brightleaffoods.in"; // the RFC 8707 resource your organization registered
const metadata = await protectedResourceMetadataFromDiscovery({ resource, scopesSupported: ["files:read"] });
// GET /.well-known/oauth-protected-resource → JSON.stringify(metadata)

try {
  await guard.verify(bearerToken, ["files:read"]);
} catch (error) {
  const { status, header } = challengeFor(error, { resourceMetadataUrl: `${resource}/.well-known/oauth-protected-resource`, scope: "files:read" });
  // answer `status` (401, or 403 for a missing scope) with `WWW-Authenticate: ${header}`
}
```

`protectedResourceMetadata({ resource, authorizationServer })` and `wwwAuthenticate({ resourceMetadataUrl, scope,
error })` build the same without a network call. MCP clients register themselves with Qeet ID (a client ID
metadata document, or `qeetId.oauth.registerClient`, RFC 7591) and join your organization on their first sign-in,
unverified. Your organization decides which may:

```ts
await qeetId.applications.setSelfRegistrationPolicy(organizationId, {
  enabled: true,
  approval_mode: "approval", // or "open" (the default), "trusted_only"
  trusted_domains: ["claude.ai"],
});
const waiting = (await qeetId.applications.list(organizationId)).items.filter((app) => app.pending_approval);
await qeetId.applications.approve(organizationId, waiting[0].id);
```

## 🤝 OAuth

Every grant goes to the one token endpoint, `POST /v1/oauth/token`, and `grant_type` picks the flow.

```ts
// Machine-to-machine: a service principal's or an AI agent's own token (client_credentials).
const token = await qeetId.oauth.clientCredentialsGrant({ client_id, client_secret });
token.access_token; token.expires_in; token.expires_at;
await qeetId.agents.createToken(agentId, agentSecret); // the same grant, with the agent's id as client_id

// The grants for applications.
await qeetId.oauth.authorizationCodeGrant({ client_id, client_secret, code, redirect_uri, code_verifier });
await qeetId.oauth.refreshTokenGrant({ client_id, client_secret, refresh_token });
await qeetId.oauth.tokenExchangeGrant({ client_id, client_secret, subject_token, actor_token, scope });
await qeetId.oauth.deviceCodeGrant({ client_id, device_code });
await qeetId.oauth.cibaGrant({ client_id, client_secret, auth_req_id });

await qeetId.oauth.introspect(accessToken, { client_id, client_secret });
await qeetId.oauth.revoke(refreshToken, { client_id, client_secret });

// RFC 7591: a public client registers itself, as an MCP client does. No API key.
const { client_id } = await qeetId.oauth.registerClient({ client_name: "Notes CLI", redirect_uris: ["http://127.0.0.1/callback"] });
```

The token endpoints' errors are thrown as `OAuthError`, with `code` set to the RFC 6749 `error`:
`invalid_request`, `invalid_client` (status 401), `invalid_grant`, `unauthorized_client`,
`unsupported_grant_type`, `invalid_scope`, `invalid_target`, and while polling `authorization_pending`,
`slow_down`, `access_denied` and `expired_token`; registration's are `invalid_redirect_uri` and
`invalid_client_metadata`. Grants are never retried. Client credentials travel in the
form body and are never logged. A token cache for machine-to-machine calls is in
[examples/machine-to-machine.ts](examples/machine-to-machine.ts).

### 🤖 Agents acting for people: delegation chains

`tokenExchangeGrant` with an `actor_token` hands a person's work to an AI agent (RFC 8693). The token keeps the
person as `sub` and names the agent in `act`; when the agent hands work on, the sub-agent goes outermost and the
agent nests beneath it. Scopes only ever narrow: the person's, what the agent holds, the organization's list.

```ts
import { delegationChain, isDelegated } from "@qeet-id/node";

// The planner agent acts for Ada; then it hands one task to the writer agent.
const forPlanner = await qeetId.oauth.tokenExchangeGrant({ client_id, client_secret, subject_token: adasToken, actor_token: plannerToken });
const forWriter = await qeetId.oauth.tokenExchangeGrant({
  client_id, client_secret, subject_token: forPlanner.access_token, actor_token: writerToken, scope: "files.read",
});

// In the MCP server: who is acting, first to last, and why the token holds what it holds.
const claims = await verifier.verify(bearerToken);
if (isDelegated(claims)) delegationChain(claims.act).forEach((a) => console.log(a.actor_type, a.sub, "for", claims.sub));
const explained = await qeetId.oauth.introspect(bearerToken, { client_id, client_secret }, { explain: true });
explained.delegation?.summary; // "agent …, then agent … acts for user … with files.read, 2 of at most 2 exchanges deep."
explained.delegation?.trace;   // one line per hop: the application, the actor, the scopes granted and removed, and why
```

Introspection answers `active: false` as soon as any agent in the chain is suspended or stopped by the kill switch.
The organization's ceilings, and the explanation of any delegated token from its audit event:

```ts
await qeetId.applications.delegation.setPolicy(orgId, {
  max_depth: 2, // person → agent → sub-agent, no deeper
  scopes: ["files.read", "mail.draft"], // the only scopes agents may be given
  may_act: { actor_types: ["agent"], actors: null, agents_act_for: "sponsor" },
});
await qeetId.applications.delegation.explain(orgId, tokenIdFromAuditEvent);
```

## ☁️ Workload identity federation

A workload swaps its own token for a service principal's, so it holds no secret: the organization trusts the
platform's issuer (a workload trust source) and a rule maps the workload's claims to the principal.
`WorkloadTokenProvider` asks for a fresh identity token at each exchange (a trust source may take each token once)
and reuses the access token until shortly before it expires.

```ts
import {
  QeetID, WorkloadTokenProvider, azureManagedIdentityToken, githubActionsIdentityToken,
  googleIdentityToken, identityTokenFromEnv, identityTokenFromFile,
} from "@qeet-id/node";

const provider = new WorkloadTokenProvider({
  client: new QeetID(), // no API key needed for the exchange
  trustSourceId: process.env.QEET_ID_TRUST_SOURCE_ID,
  identityToken: githubActionsIdentityToken("https://id.qeet.in"), // the job needs permissions: id-token: write
});
const accessToken = await provider.getToken(); // Authorization: Bearer <accessToken>

identityTokenFromEnv("QEET_ID_TOKEN");                            // GitLab CI: id_tokens: { QEET_ID_TOKEN: { aud: … } }
identityTokenFromFile("/var/run/secrets/qeet-id/token");          // Kubernetes projected service account token
googleIdentityToken("https://id.qeet.in");                        // Google Cloud metadata server
azureManagedIdentityToken({ resource: "api://<app-id>" });        // Azure managed identity (IMDS or App Service)
async () => (await sts.send(new GetWebIdentityTokenCommand({ /* Audience */ }))).WebIdentityToken!; // AWS
```

With no `trustSourceId` and `identityToken`, the provider reads `QEET_ID_TRUST_SOURCE_ID` and
`QEET_ID_IDENTITY_TOKEN_FILE` (else `QEET_ID_IDENTITY_TOKEN`). `qeetId.oauth.workloadTokenGrant({ audience, subject_token })`
runs one exchange. Refusals throw an `OAuthError`: `invalid_target` (unknown or disabled trust source),
`invalid_request` (the token isn't accepted: the same answer whatever failed, with the reason in the organization's
audit log; `workloadIdentity.trustSources.test` explains a token), `invalid_scope`, or `unauthorized_client` (the
principal is disabled). `qeetId.workloadIdentity` manages trust sources, their rules and the platform presets.

## 🗂️ Directory sign-in

`ldapConnections.authenticate` signs a person in with their directory password. The result is tokens, or a
second-factor challenge:

```ts
const result = await qeetId.ldapConnections.authenticate(connectionId, { username, password });
if (result.type === "mfa_challenge") {
  return askForSecondFactor(result.challenge.mfa_token, result.challenge.factors);
}
startSession(result.tokens);
```

## 📝 Logging

Pass a `logger` to see each request, response and retry. Messages carry the method, path, attempt, status,
duration and request id; never the API key, client secrets, query strings, headers or bodies.

## 🧩 TypeScript and modules

ES module and CommonJS builds with matching declarations: `import` and `require` both work. Types are exported
for every request, response and error code:

```ts
import type { User, UserListParams, WebhookEvent, OAuthErrorCode } from "@qeet-id/node";
```

## 🔨 Building

```sh
bun install
bun run verify   # typecheck, Biome, tests, build, publint and Are the Types Wrong
```

Every command is in [CONTRIBUTING.md](CONTRIBUTING.md).

## 📚 Learn more

| | |
|:--|:--|
| 🧪 [Examples](examples) | Webhook receiver, protecting an API, machine-to-machine tokens, managing users |
| 🏗️ [Architecture](docs/architecture/ARCHITECTURE.md) | How a request travels from a method to the API and back |
| 🧠 [Design decisions](docs/design-decisions) | Namespaces, errors, wire names, retries, the dual package |
| 📐 [Engineering practices](docs/engineering-practices.md) | The practices this SDK follows, with their sources |
| 🗺️ [What's not covered yet](docs/FUTURE.md) | API areas still to wrap, and those left out on purpose |
| 🤝 [Contributing](CONTRIBUTING.md) | Setting up, conventions, tests |
| 📝 [Changelog](CHANGELOG.md) | What's in each version |
| 🔒 [Security](SECURITY.md) | Reporting a vulnerability to security@qeet.in |

---

<div align="center">

Made with 🧡 by Qeet Group · [⬆️ Back to top](#-qeet-id-for-nodejs)

</div>
