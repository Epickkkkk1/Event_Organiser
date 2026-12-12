# SyncSlot

Group event scheduling for Discord communities and friend groups, combining shared availability calendars, recurring personal routines, and Discord coordination.

## Language

**User**:
A signed-in person authenticated via Discord (or a local development persona) who owns an Account Color, Account Routines, and Account Busy Blocks.
_Avoid_: Account holder, member profile

**Participant**:
A person's membership and availability record inside a specific Event, either pending (not yet counted in consensus) or responded.
_Avoid_: Attendee, guest, voter

**Sync-Only Participant**:
A Participant automatically added from a linked Discord Scheduled Event's Interested RSVP list who has not manually edited their schedule in SyncSlot and is removed automatically if they un-click Interested.
_Avoid_: Auto-participant, bot-synced user

**Account Color**:
The single canonical color uniquely owned by one User within a Discord server (auto-assigned without collisions on sign-in, auto-reassigned for newer duplicates if collisions exist, and editable in Account with taken colors disabled) and used consistently across all calendars and Events.
_Avoid_: Default color, event color, participant color override

**Event**:
A group scheduling workspace owned by SyncSlot as the source of truth in either date-only or time-slot mode that moves from polling to confirmed once the host locks a winning window and pushes details to any linked Discord Scheduled Event.
_Avoid_: Poll, meeting, invite

**Confirmed Event Window**:
The locked date span (and Hong Kong Time range for time-slot events) chosen for a confirmed Event, which automatically marks attending Users busy in their personal calendar, community calendar, and other polling Events.
_Avoid_: Locked slot, winning time

**Account Routine**:
A reusable weekly recurring busy schedule owned by a User in Account and snapshotted onto Events they create or join.
_Avoid_: Recurring rule, template, weekly block

**Routine Exception**:
A specific date (on an Account Routine or Event) or single time slot (inside an Event) where an otherwise active routine is overridden as free.
_Avoid_: Day off, skip date, override

**Account Busy Block**:
A one-off busy date span or time range owned by a User—entered directly in Account or calendars, mirrored from manual busy marks in an Event, or derived from a Confirmed Event Window.
_Avoid_: Busy date, blackout entry
