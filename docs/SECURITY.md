# ClientSphere Security Architecture

## 1. Authentication & Session Lifecycle

- Passwords hashed with `bcryptjs` (salt rounds = 10).
- Short-lived JWT access tokens (`15m`) paired with opaque 48-byte random refresh tokens stored hashed (`SHA-256`) in `RefreshToken`.
- **Refresh Token Family Reuse Detection**: Each rotation links `replacedById` within a `familyId`. Presenting a previously rotated token revokes the entire token family and its `Session`, logging `REFRESH_TOKEN_REUSE_DETECTED`.
- Production cookies use `HttpOnly`, `SameSite=Lax`, and `Secure` (`COOKIE_SECURE=true`), paired with CSRF origin/custom-header verification on cookie-authenticated mutations.

## 2. Authorization, Tenant Isolation & Field Restrictions

- Tenant (`organizationId`) and `role` are always loaded from the verified DB `Session` -> `User`, never trusted from client bodies or headers.
- Every repository query filters by `organizationId`.
- **Opportunity Visibility**: `SALES_REP` can read/edit only opportunities they own (`ownerId`) or explicitly collaborate on (`OpportunityCollaborator`).
- **Field-Level Redaction**: `SUPPORT_USER` responses strip `lifetimeValueMinor`, `acquisitionCostMinor`, `dealMarginNote`, `taxIdentifier` on Contacts and `annualRevenueMinor`, `creditLimitMinor`, `billingTaxId`, `accountTierInternal` on Companies on the server before JSON serialization.

## 3. API, Webhook & CSV Safety

- Strict CORS allowlist, Helmet security headers, and rate limiting (`authRateLimiter` + `apiRateLimiter`).
- **Signed Webhooks**: `HMAC-SHA256` verification over `${timestamp}.${rawBody}` within a 300-second window plus replay prevention via unique `(organizationId, provider, externalEventId)` in `WebhookEvent`.
- **CSV Formula Injection Prevention**: Exported CSV cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are prefixed with `'`.
