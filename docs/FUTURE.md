# Future

What this SDK doesn't cover yet, and why.

## API areas an API key may call but the SDK doesn't wrap yet

These exist in `qeet-id-server` and accept an API key. They were left for a later release to keep this
one reviewable; each is additive.

- **Attribute-based access control** — `/v1/organizations/{organizationID}/abac/*` (policies, versions,
  evaluate).
- **Directory sync** — `/v1/organizations/{organizationID}/directory/*` (connection mappings, errors, activity,
  alerts, profiles).
- **OpenID Connect enterprise connections** — `/v1/organizations/{organizationID}/oidc-connections`.
- **Compliance evidence** — `/v1/organizations/{organizationID}/compliance/*`.
- **Activity feed and search** — `/v1/activity*`; `/v1/search` is user-only today.
- **Group templates and import** — `/v1/groups/templates*`, `/v1/groups/import`.
- **User administration extras** — suspended-user review (`/v1/users/suspended`,
  `PUT /v1/users/{id}/suspension`), statistics and trends, trusted and push devices, passkeys,
  sign-in history, break-glass members and login-domain checks.
- **Email delivery** — messages and suppressions.
- **Qeet AI organization settings and usage**, **service health**, **billing trial**.

## Not wrapped on purpose

These need a person's own session rather than a server's API key, and the server refuses API keys on
them: a person's sessions, second factors, passkeys, email change and account export; the end-user
approval steps of the device and backchannel flows; the token vault's connect flow and a person's own
connected accounts; notifications; Qeet AI conversations. The browser SDK and hosted pages cover them.

Creating, joining and resetting a test organization refuse an API key or a service
(`organization.test_needs_person`), and deleting or resetting one needs a recent step-up, which an API key
can't give: `organizations.testOrganizations` only lists and reads them. The console does the rest.

## Waiting on the API

- A brokered call for the token vault, so code never handles a raw third-party token
  (`tokenVault.getAccessToken` is deprecated until then).
- Nested organizations and workload identity (SPIFFE), once the server has them.
