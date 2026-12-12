---
Status: accepted
---

# 0003. SyncSlot as Single Source of Truth for Discord Events

Events are created, polled, edited, confirmed, unlocked, and deleted in SyncSlot as the single source of truth; SyncSlot pushes confirmations, metadata edits, unlocks, and deletions out to linked Discord Scheduled Events and poll announcement embeds, while Discord-side syncing is restricted to "Interested" RSVP participants.

## Considered Options

- **Always-on Discord Gateway bot importing `GUILD_SCHEDULED_EVENT_CREATE` events**: Rejected because it requires hosting a persistent WebSocket worker outside Vercel's \$0/mo serverless model and splits ownership between Discord's native event modal and SyncSlot's scheduling workflow.
- **Serverless REST pull auto-importing all Discord Scheduled Events as confirmed SyncSlot Events**: Rejected to prevent accidental dual-hosting confusion and keep hosts creating events directly in SyncSlot.

## Consequences

- SyncSlot stays 100% serverless on Vercel + Supabase (\$0/mo) with zero background daemon processes.
- Hosts can still manually attach a pre-existing Discord Scheduled Event when needed via Link Existing Event, while SyncSlot controls the canonical schedule and pushes confirmed edits to Discord.
