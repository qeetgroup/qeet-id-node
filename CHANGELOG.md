# Changelog

All notable changes to the Qeet ID Node.js SDK are documented here. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Webhook events for account rights and consent.** `WEBHOOK_EVENT_TYPES` names `user.erased` (an account
  erased at its owner's request), `consent.withdrawn` (a person withdrew an application's access), and
  `consent.purpose_granted` and `consent.purpose_withdrawn` (a person answered a consent purpose), as the API now
  sends them.
- **Test organizations:** `qeetId.organizations.testOrganizations.list(organizationId)` and
  `.get(organizationId, testOrganizationId)`, and `Organization.parent_organization_id`, set only on a
  test organization. Creating, joining, resetting and deleting one refuse API keys, so they aren't wrapped.
- **`test_organization`** on `AccessTokenClaims` and `Introspection`: `true` on a token issued in a test
  organization, absent elsewhere.
- **Delegation chains (RFC 8693).** `act` on `AccessTokenClaims` and `Introspection` is a `DelegationAct`, nesting
  the earlier actors, with `actor_type` and `agent_id`. `delegationChain(act)` lists the actors from the first to act
  for the person to the current one, and `isDelegated(claims)` says whether anyone acts. `Introspection` adds
  `exchange_depth`, and `introspect(token, client, { explain: true })` adds `delegation`, the chain explained hop by
  hop with each scope removed and why, a `summary` and `trace` lines.
- **`applications.delegation`:** `getPolicy` and `setPolicy` for the organization's ceilings (chain depth, the scopes
  a delegated token may hold, and `may_act`), and `explain` for one delegated token by its jti.
- **`sendingDomain`**: `get` reads the organization's sending domain (the DNS records to publish, what
  the last check found for each, its status and 30-day bounce and complaint rates), and `verify` checks
  it now (`retrySafe`). Setting and removing it need a person's step-up, so they aren't wrapped.
- **Workload identity federation.** `oauth.workloadTokenGrant` swaps a workload's own token for a service
  principal's (RFC 8693 token exchange, no client authentication). `WorkloadTokenProvider` caches and renews that
  token, asking for a fresh identity token at every exchange, from `identityTokenFromFile` (Kubernetes),
  `identityTokenFromEnv` (GitLab CI), `githubActionsIdentityToken`, `googleIdentityToken`,
  `azureManagedIdentityToken` or any function (AWS `sts:GetWebIdentityToken`); settings may come from
  `QEET_ID_TRUST_SOURCE_ID` with `QEET_ID_IDENTITY_TOKEN_FILE` or `QEET_ID_IDENTITY_TOKEN`.
- `workloadIdentity`: the platform presets, `trustSources` (list, create, get, update, delete, test a token) and
  `rules` (list, create, get, update, delete).
- **MCP servers:** `protectedResourceMetadata`, `protectedResourceMetadataFromDiscovery` (RFC 9728),
  `wwwAuthenticate` (RFC 6750 §3, RFC 9728 §5.1) and `challengeFor`, which turns a `TokenGuard` or
  `TokenVerifier` refusal into the status and `WWW-Authenticate` header MCP clients follow.
- **`oauth.registerClient`:** RFC 7591 dynamic client registration of a public client, without the API key;
  its refusals are `OAuthError`s `invalid_redirect_uri` and `invalid_client_metadata`.
- **Self-registered applications:** `applications.approve`, `applications.getSelfRegistrationPolicy` and
  `applications.setSelfRegistrationPolicy`; `Application` gains `registration`, `external_client_id`,
  `verified`, `pending_approval`, `approved_at`, `approved_by` and `last_used_at`.
- **Sign-in by phone.** `authPolicies.getPhoneSignIn` and `authPolicies.updatePhoneSignIn` read and replace an
  organization's sign-in by SMS or WhatsApp (`PhoneSignInSettings`); second-factor types include `"whatsapp"`.
- Dormant-admin and grant-spike alerts: `auditLogs.anomalies.getPrivilegeAlertSettings` and
  `updatePrivilegeAlertSettings` (`PrivilegeAlertSettings`), and `auditLogs.anomalies.suspend`, which suspends the
  account an anomaly is about and resolves it (`AnomalySuspension`). `AuditAnomaly` gains `details` and `resolution`,
  and the reasons `dormant_admin`, `admin_reactivated` and `grant_spike`.

### Security

- **`organizationId` on `TokenVerifier` and `createTokenVerifierFromDiscovery`.** Every organization's tokens
  share one issuer, so a verifier checking only the issuer and audience took another organization's token. With
  `organizationId` (an ID, or a list), a token whose `organization_id` isn't one of them is refused with the new
  `TokenVerificationError` code `invalid_organization`. `examples/protect-an-api.ts` now requires
  `QEET_ID_ORGANIZATION_ID`.

## [0.2.0] — 2026-12-17

Follows the Qeet ID API, which now says organization where it said tenant and serves every OAuth
grant at one token endpoint. The API accepts only the new names, so 0.1.0 can no longer reach the
calls below: upgrade, and rename as listed.

### Added

- **ML-DSA tokens (post-quantum).** `TokenVerifier` and `createTokenVerifierFromDiscovery` take
  `postQuantum: true` to verify the tokens of applications signed with ML-DSA-65 or ML-DSA-87 (FIPS 204,
  RFC 9964), with the keys at the discovery document's `pq_jwks_uri` (`/.well-known/jwks-pq.json`); ES256
  keys still come from `jwks_uri`. Without `pq_jwks_uri` (post-quantum tokens off) the verifier checks ES256
  alone; a `pq_jwks_uri` that isn't https on `jwks_uri`'s origin is refused. Without `postQuantum`, ML-DSA
  tokens are refused and no ML-DSA key is loaded. Each key verifies only its own algorithm. Needs Node.js
  24.7 or later; elsewhere an ML-DSA token is refused with `unsupported_algorithm`. `TokenVerifierOptions`
  gains `pqJwksUrl`, `TokenVerifier` gains `pqJwksUrl` and `DiscoveryDocument` gains `pq_jwks_uri`.
- **`encryptionKeys.get(organizationId)`**: what protects the organization's stored secrets: the data key's
  strength and custody, its rotation, and how long a deleted organization's data stays in backups. 404 while the
  server has key management off.
- **`SigningKey` gains `activates_at` and `retired_reason`**: when a server-made candidate starts signing
  (ML-DSA, or ES256 with key management on), and `compromised` for a key withdrawn at once.
- **`users.list` filters:** `admins_without_mfa`, `in_group`, `id` and `email` (repeated, up to 200
  each), `include_deleted`, and `sort` (`created`, `name`, `last_seen`) with `order`, paged by cursor in
  every order. `User` carries `deleted_at`, and its status may be `deleted`, on a list that includes
  deleted members.
- `ipRules.list` reports `truncated`; `AuthHook.previous_secret_expires_at`; SAML service providers
  take `status` on create and update, and their `certificate_details` may be null; the audit chain's
  `reason_code` may be `audit.chain_checkpoint_gone` or `audit.chain_checkpoint_unsigned`.

### Changed

- **Breaking: `emailTemplates.update`, `preview` and `sendTest` take the template as the API now does**
  (since 10 Dec 2026): its words in `content` (`subject`, `preheader`, `heading`, `message`, `button_text`
  for a link template), with `translations` and `default_locale` beside it. The API refuses the old
  `subject`, `body` and `options` with 400. To update, change `update(organizationId, key, { subject, body })`
  to `update(organizationId, key, { content: { subject, heading, message, button_text } })`, and the same
  for `draft` in `preview` and `sendTest`.
- **The types follow:** `EmailLocalizedContent` holds those words; `EmailTemplateContent` is
  `{ content, translations?, default_locale? }`; `EmailTemplateOptions` is removed, as the API dropped
  `show_logo`, `alignment` and `body_html`. `EmailTemplate` gains `kind` (`code` or `link`) and always has
  `description`, `translations`, `default_locale`, `variables` and `delivery_scope`.
- **`emailTemplates.list` also returns `capabilities`** (`localization`, `test_email`: whether `sendTest`
  can send), and `EmailTemplatePreview` gains `preheader`.
- **Discovery and the token verifier's key sets follow redirects by hand:** never to plain http, and for the
  ML-DSA key set never off its origin. A `fetch` you pass gets `redirect: "manual"`; one that follows
  redirects anyway is held to the same rules by its `response.url`.
- **The token verifier caches keys for the issuer's `max-age`**, at most one hour and at least 30 seconds;
  five minutes, as before, when the response names none. When the issuer can't be reached, the keys in hand
  now stop working an hour after they were fetched, where before they were used until it answered again.
- **`tenants` is `organizations`** (`qeetId.organizations.get`, `update`, `delete`, `cancelDeletion`),
  and the types follow: `Tenant` → `Organization`, `TenantUpdateParams` → `OrganizationUpdateParams`,
  `TenantDeletion` → `OrganizationDeletion`, `TenantBranding` → `OrganizationBranding`,
  `TenantRateLimits` → `OrganizationRateLimits`. Every `tenantId` argument is `organizationId`.
- **Paths:** every `/v1/tenants/{tenantID}/…` call goes to `/v1/organizations/{organizationID}/…`, and
  `roles.assign`, `roles.unassign` and `permissions.listEffective` to
  `/v1/users/{userID}/organizations/{organizationID}/…`.
- **Fields:** every `tenant_id` is `organization_id`: in requests and answers, the webhook event's
  envelope, introspection and `AccessTokenClaims` (the access token's claim). A user's
  `home_tenant_name` is `home_organization_name`.
- **Values:** the rate-limit bucket `tenant` is `organization`, an email template's `delivery_scope`
  `"tenant"` is `"organization"`, a permission check's deciding `model` `"tenant"` is `"organization"`,
  and the webhook events `tenant.suspended`, `tenant.reactivated` and `tenant.deleted` are
  `organization.suspended`, `organization.reactivated` and `organization.deleted`.
- **One token endpoint:** `authorizationCodeGrant`, `refreshTokenGrant`, `tokenExchangeGrant`,
  `deviceCodeGrant` and `cibaGrant` post to `POST /v1/oauth/token`, as `clientCredentialsGrant` does;
  `/v1/oauth/token-code` is gone from the API.
- **Agent tokens:** `agents.createToken(agentId, secret)` is the `client_credentials` grant at
  `/v1/oauth/token`, with the agent's id as `client_id` and its secret as `client_secret`
  (`/v1/agents/token` is gone). A refusal throws `OAuthError` (`invalid_client`, or
  `unauthorized_client` for an agent that isn't active), and it is never retried. `AgentToken` is
  `ClientCredentialsToken`, with `expires_at` and `scope`.
- **`Organization` follows the API document:** it carries `logo_url`, its plan may be `starter`, its
  `metadata` may be null and `deletion_due_at` is always present (null when no deletion is scheduled).
  `OrganizationUpdateParams` takes `logo_url`, and no longer `plan`, which an update doesn't take.
- **Request fields the API doesn't take are gone:** `GroupCreateParams.organization_id` (a group is
  created in the API key's organization); the security policy's `password_min_length` and
  `password_complexity` (ignored and never returned: password rules are `authPolicies`'), with
  `update` and `replace` taking `SecurityPolicyUpdateParams`, without the read-only
  `mfa_enforced_since`; and the branding's `email_from_address` (ignored and never returned).
- **`auditLogs.anomalies.updateSettings`** takes `AuditAnomalySettingsUpdateParams`, all three
  settings required as the API replaces them all; the answer, `AuditAnomalySettings`, carries
  `organization_id`.
- **`threatDetection.getBotActivity`** reads the page's detections from `items`
  (`BotActivity.items`; the API sends no `recent`).
- **`SamlConnectionUpdateParams`** is its own type, with `allow_idp_initiated`.

### Fixed

- `users.list({ mfa })` sends `mfa=on` or `mfa=off`, as the API takes it; `true` and `false` were
  refused with 400.

## [0.1.0] — 2026-11-05

The first published version: a rework of the whole SDK against the API as it is today. The 0.1.0
draft below was never published, so these breaking changes against it ship without a major version.

### Added

- **Typed errors.** `QeetIDError` is the base of every error the SDK throws. `ApiError` carries
  `status`, `code`, `message`, `requestId`, `detail`, `fields`, `metadata`, `retryable`,
  `retryAfterSeconds` and `headers`, with a subclass per status: `BadRequestError`,
  `AuthenticationError`, `SessionRevokedError` (401 `auth.session_revoked`), `PermissionDeniedError`,
  `NotFoundError`, `ConflictError`, `ValidationError` (422), `RateLimitError`, `InternalServerError`
  and `ServiceUnavailableError`. `OAuthError` for the token endpoints' RFC 6749 errors.
  `NetworkError` and `TimeoutError` when no response came. `instanceof` works across the CommonJS
  and ES module copies of the package.
- **Retries that can't do anything twice.** Exponential backoff with jitter, honouring `Retry-After`
  up to 60 s, for retry-safe requests only: `GET`, `DELETE`, read-only POSTs and requests carrying an
  `Idempotency-Key`; after no response, a timeout, 408, 429, 500, 502, 503, 504 or `409
  idempotency.in_progress`. A 401 `auth.session_revoked` is never retried.
- **Idempotency keys** on the nine calls the API makes idempotent (`users.create`, `groups.create`,
  `invitations.create`, `servicePrincipals.create`, `apiKeys.create`, `agents.create`,
  `webhooks.create`, `billing.checkout`, `billing.payInvoice`): generated per call, or the caller's
  own through `idempotencyKey`.
- **Per-call options** on every method: `signal`, `timeoutMs`, `maxRetries`, `headers`.
- **Pagination:** paged lists return a `PagePromise` that is awaitable (one `CursorPage`) and
  async-iterable (every item). Whole lists return `{ data, truncated }`; `truncated` reports a list the
  API capped.
- **Webhook verification** of the timestamped signature: `constructWebhookEvent`,
  `verifyWebhookSignature`, `signWebhookPayload`, `WEBHOOK_HEADERS`, `WEBHOOK_EVENT_TYPES` and the
  `WebhookEvent` type. Several secrets during a rotation; a five-minute replay window by default.
- **Access-token verification:** `TokenVerifier` and `createTokenVerifierFromDiscovery`, with a
  required issuer and audience.
- **OAuth:** `clientCredentialsGrant` (with `expires_in` and `expires_at`), `authorizationCodeGrant`,
  `refreshTokenGrant`, `tokenExchangeGrant`, `deviceCodeGrant`, `cibaGrant`, `deviceAuthorization`,
  `backchannelAuthentication`, and `grants.revokeMany`.
- **Calls the API gained:** user sessions, security posture and access; role update, delete,
  permission sets and holders; group update; invitation resend; domain SSO and provisioning switches;
  webhook update, enable, secret rotation, event catalogue, failed-delivery retry and delivery
  attempts; API key, agent and service-principal secret rotation; `agents.resumeAll`;
  service-principal enable; application auth failures and RFC 8707 resources; SAML import, metadata,
  certificates, group mappings and service-provider assignments; LDAP group mappings; SCIM tokens and
  groups; social provider update and delete; AuthZEN batch evaluations and the decision log;
  auth-policy usage; audit anomalies and verification status; analytics ranges; billing profile,
  payment method, invoice payment and entitlements; email template test sends; log-sink tests.
- `appInfo` and `logger` client options; `VERSION`, `DEFAULT_BASE_URL`, `DEFAULT_TIMEOUT_MS` and
  `DEFAULT_MAX_RETRIES` exports.

### Changed

- **Resources renamed and regrouped** after the API's five areas, without a `Service` suffix and with
  acronyms as words: `organizations` → `tenants`, `oidc` → `applications`, `saml` → `samlConnections`,
  `samlProviders` → `samlServiceProviders`, `ldap` → `ldapConnections`, `social` → `socialProviders`,
  `credentials` → `verifiableCredentials`, `vault` → `secrets`, `adminLinks` → `adminPortalLinks`,
  `authPolicy` → `authPolicies`, `policy` → `securityPolicies`, and `botDetection`, `riskSettings` and
  `auditLogs.anomalies` (the sign-in anomalies) → `threatDetection`. Input types are named
  `<Resource><Action>Params`.
- **Request and response types follow the API documents**, field by field (users, tenants, domains,
  groups, roles, applications, SAML, LDAP, SCIM, social providers, agents, webhooks, secrets, audit,
  billing, GDPR, email templates, rate limits and more).
- **`invitations.create`** returns `{ invite }` with its `delivery`; the invitation's token is no
  longer returned.
- **`ldapConnections.authenticate`** returns `{ type: "tokens", tokens }` or
  `{ type: "mfa_challenge", challenge }`, is never retried, and sends no API key.
- **OAuth token exchange** posts to `/v1/oauth/token-code`; `/v1/oauth/token` serves
  `client_credentials` only. OAuth calls take snake_case parameters and send client credentials in
  the form body.
- **`client.sessions.verify()`** is replaced by `TokenVerifier`, which returns the token's claims as
  they are on the wire and requires an issuer and an audience.
- **`constructEvent(payload, signature, event, secret)`** is replaced by
  `constructWebhookEvent(payload, headers, secret, options)`.
- **`TokenGuard`** is created with `oauth.createTokenGuard({ audience, client_id, client_secret })`;
  a token without an audience is always refused (`allowAnyAudience` is gone).
- Default timeout 10 s → 30 s per attempt. `userAgent` option → `appInfo`.
- The base URL must use https, except for localhost.
- Arguments are checked with `TypeError`/`RangeError`; `ValidationError` now means a 422 from the API.
- Requires Node.js 22.12 or later. Built with tsdown into one file per module, ES module and CommonJS;
  checked with publint and Are the Types Wrong. TypeScript 7, Vitest 5.1, Biome 2.6.

### Removed

- Calls an API key can't make: listing and creating tenants, a user's own email and phone
  verification, the token vault's own-account calls (`listGrants`, `disconnect`), billing plans, the
  OAuth end-user decisions (`deviceContext`, `deviceDecision`, `backchannelPending`,
  `backchannelDecision`) and signing-key rotation, which the API no longer has.
- `mfa` (use `users.resetMfa`), `AuthError`, `NetworkError`'s `status: 0`, `resolveEnvelope`,
  `Envelope`, `discover(issuer, fetch)`'s old signature and `createFromDiscovery`.

### Fixed

- Lists read the API's `items`; paged ones follow `next_cursor`.
- `permissions.check` asks without `explain`; the result reads `allowed`.
- Identifiers that are empty or `.`/`..` are refused instead of addressing another endpoint.
- A cancelled call stops waiting between retries.

### Security

- The API key and client secrets are kept in private fields: they don't appear when a client is
  printed or serialised, nor in errors or logs.
- Webhook signatures are timestamped and checked for replay; token verification pins ES256 and
  requires an issuer and an audience.
- `tokenVault.getAccessToken()` stays deprecated and warns once per process: it hands out a raw
  third-party token.

## 0.1.0 draft — 2026-07-10 (never published)

The first draft.

### Added

**Client**

- `new QeetID(config)` — one client, every resource a property directly on
  the instance (comment-banner grouped in `client.ts`: Identity /
  Authentication / Authorization / Administration — no nesting).
- `QeetIDConfig`: `apiKey`, `baseUrl`, `timeoutMs`, `maxRetries`, `headers`,
  `userAgent`, `fetch`, `logger`.
- Zero third-party runtime dependencies — only the Node.js runtime
  (`fetch`, `node:crypto`).

**Identity** — `users` (CRUD, bulk create/import, recycle-bin, MFA reset,
email/phone verification, auto-pagination), `organizations`,
`servicePrincipals`, `agents` (ephemeral tokens + full
suspend/resume/decommission/kill-all/sponsor-transfer lifecycle), `domains`.

**Authentication** — `sessions` (local ES256 JWT verification against
cached JWKS via `node:crypto`'s `webcrypto`), `oauth` (RFC 8693 token
exchange, RFC 7662 introspection, RFC 7009 revocation, an MCP token guard,
RFC 8628 device flow, CIBA, signing-key rotation, grant/device-session admin
views), `oidc` (tenant-scoped client CRUD + shadow-AI discovery/review),
`saml` (Qeet ID as SP), `samlProviders` (Qeet ID as IdP — the mirror image
of `saml`, a distinct resource despite the shared URL prefix), `scim`
(tenant-admin provisioning config), `ldap` (connections, bind test, public
authenticate passthrough), `social` (provider config, linked identities),
`mfa` (admin-initiated factor reset — the backend has no admin endpoint to
list a user's factors), `credentials` (W3C Verifiable Credentials),
`authHooks` (a multi-record collection: list/create/update-by-id/delete-by-id,
not a singleton), `authPolicy`, `policy` (an older, broader combined
security-policy record alongside `authPolicy`/`ipRules`), `ipRules` (rules, a
dry-run `check`, and enforcement on/off), `botDetection` and `riskSettings`
(new resources not yet present in the sibling Go SDK — tenant-scoped
threat-detection settings, ported directly from the backend's
`access/threat-detection` domain).

**Authorization** — `roles` (tenant-scoped create/list, user assignment,
permission grants — there is no per-role get/update/delete in the backend),
`permissions` (the platform's permission catalog, a user's effective
permissions, plus `check`/`checkAll`/`explain` — RBAC with grant-path
explanation), `groups` (membership + role bindings), `relationships`
(Zanzibar-style ReBAC: tuple CRUD, recursive `check` with `explain`, `graph`
identity-graph expansion), `decisions` (AuthZEN unified evaluation fronting
both RBAC and ReBAC).

**Administration** — `branding`, `invitations` (accepting an invite is
deliberately not wrapped — like login/signup, it's an end-user auth action),
`emailTemplates` (a fixed catalog of resolved templates — list, get,
override, reset-to-default, preview-render), `apiKeys` (create, revoke,
list — no per-key get or rotate in the backend), `vault` (encrypted secrets
store), `tokenVault` (a new resource: connected third-party OAuth accounts
held on behalf of your users, ported directly from the backend — the
browser-redirect connect/callback endpoints are deliberately not wrapped),
`webhooks` (management CRUD — most operations are scoped by the caller's own
API key, not a tenant path segment, and there is no update), `auditLogs`
(hash-chain read + whole-chain `verify` + free-text search + an `anomalies`
sub-resource backed by independently-verified backend routes, not the
sibling Go SDK's not-yet-fixed ones), `analytics` (dashboard overview),
`gdpr` (erasure + export requests), `billing`, `retention`, `rateLimits`,
`logSinks` (SIEM forwarding), `adminLinks` (delegated admin-portal links).

**Cross-cutting**

- Auto-pagination: every listable resource has an `all(...)` method
  returning an `AsyncGenerator<T>` — `for await` walks every page lazily.
- Automatic retry with exponential backoff + jitter on `429`/`5xx`
  (idempotent requests only for `5xx`).
- Every method returns a `Promise` and throws `ApiError` (HTTP failures),
  `ValidationError` (missing required arguments), or `AuthError` (local
  JWT/webhook-signature verification failures) — no result/error tuples.
- Webhook signature verification: `verifyWebhookSignature`/`constructEvent`
  (HMAC-SHA256, constant-time comparison via `node:crypto`).
- Zero-config OIDC discovery (`discover`, `createFromDiscovery`) from
  `/.well-known/openid-configuration`.
- Optional per-request `logger` observability hook — no logging dependency
  baked into the core.

### Notes

This is a from-scratch TypeScript port of the sibling
[`qeet-id-go`](https://github.com/qeetgroup/qeet-id-go) SDK, using its
already-audited-correct implementation as the source of truth for every
endpoint path and wire shape, adapted to Node/TypeScript idioms (thrown
`Promise` rejections instead of `(result, error)` tuples, async generators
instead of `iter.Seq2`, category folders instead of one flat directory —
each adaptation is documented in [docs/design-decisions/](docs/design-decisions/)).
Two resources (`tokenVault`, plus `auditLogs.anomalies`'s real routes) and
two new tenant-settings resources (`botDetection`, `riskSettings`) were
verified directly against the live Qeet ID backend's Go handler source,
ahead of the sibling Go SDK, which does not yet have them. See
[docs/architecture/ARCHITECTURE.md](docs/architecture/ARCHITECTURE.md) for
the folder layout and [docs/design-decisions/](docs/design-decisions/) for
every Node-specific API-shape trade-off.

[Unreleased]: https://github.com/qeetgroup/qeet-id-node/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/qeetgroup/qeet-id-node/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/qeetgroup/qeet-id-node/releases/tag/v0.1.0
