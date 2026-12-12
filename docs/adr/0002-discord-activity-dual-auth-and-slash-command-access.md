---
Status: accepted
---

# 0002. Discord Activity Dual Auth and Slash Command Access

SyncSlot pairs a Discord Embedded App (Activity) using `@discord/embedded-app-sdk` with a serverless Ed25519-verified `/api/discord/interactions` Slash Command endpoint (`/syncslot`), and authorizes API requests with the same HMAC-SHA256 signed session payload accepted via either an `HttpOnly` cookie (standard web) or an `Authorization: Bearer` header (injected by the Activity client for `/api/*` requests).

## Considered Options

- **Cookie-only authentication inside the Activity iframe**: Rejected because Discord Activities run inside a third-party sandboxed `*.discordsays.com` iframe where Safari and mobile iOS clients partition or block `Set-Cookie` sessions across navigations.
- **Slash Commands only without an Embedded Activity**: Rejected because the team wants SyncSlot playable directly inside Discord once Discord App Verification completes, while Slash Commands eliminate link-pasting immediately for >25-member servers during verification.

## Consequences

- Standard browser logins continue using `HttpOnly` cookies with zero client-exposed secrets, while Discord Activity users automatically sign in without OAuth full-page redirects inside the iframe.
- Browser `EventSource` (which cannot attach custom `Authorization` headers) is bypassed inside the Activity iframe in favor of Supabase Realtime (when proxied) or lightweight 10-second polling.
