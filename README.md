# SyncSlot — Event Organiser

A responsive Next.js event scheduling web app designed for Discord communities and friend groups to reach consensus on dates and times that work for everyone.

Works **locally out of the box** (with built-in SQLite + SSE + Dev Mode personas) and **deploys free (\$0/mo) to Vercel + Supabase** with **Discord OAuth2 login**, **Channel Poll Embeds**, and **Discord Scheduled Events**.

## Features
- **Two Scheduling Modes per Event:**
  - **Date-only Mode:** Month calendar for multi-day trips and full-day events.
  - **Time-slot Mode:** 30-minute weekly schedule grid for hangouts and meetings.
- **Discord OAuth2 & Server Gating:**
  - Sign in with Discord (`identify`, `guilds`), display Discord avatars, optionally link events to a Discord server, and restrict viewing/joining to members of that server.
  - Local development includes 1-click **Dev Mode Personas** when Discord OAuth credentials are unset.
- **Busy-First Availability & Account Synced Routines:**
  - Participants join as *Want to join (Pending)*, mark unavailable dates/slots by dragging on the calendar or via *My Schedule*, and click **Confirm Availability** or **I'm All Free** to enter consensus.
  - Save reusable weekly recurring routines to your account (`/routines`) and import them into any event with one click; private rule labels are stripped server-side from other participants.
- **Discord Bot, Slash Commands & Activity Integration:**
  - Type `/syncslot` in any channel (via `/api/discord/interactions`) to open the SyncSlot Dashboard, create a new poll, or jump straight into active server events without copy-pasting links.
  - Launch SyncSlot natively inside Discord via **Discord Embedded App (Activity)** support (`@discord/embedded-app-sdk`).
  - Link a Discord text channel to post/update rich poll embeds (`Post / Update in Discord`).
  - Confirm a winning time to publish a native **Discord Scheduled Event** (Voice Channel or External location) plus a confirmed summary embed; edits to confirmed SyncSlot events stay synced to Discord as the single source of truth.
  - Copy dynamic Discord timestamps (`<t:UNIX:F>`) from candidate cards and confirmed banners, and copy pending participant `@mentions` (`<@id1> <@id2>`) with one click.
- **Consensus & Host Controls:**
  - Ranks the best free overlap windows, supports Host **Required** filters (plus local what-if filters for viewers), auto-switches from **Colored Bars** to **Heatmap** past 8 participants, and syncs live via **Supabase Realtime** or **SSE**.

---

## Local Development (Zero-Setup SQLite Mode)

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser. Without any environment variables set, SyncSlot automatically uses `data/events.db` (`node:sqlite`), SSE live updates, and local Dev Mode personas (`Alex (Host)`, `Jamie`, `Sam`).

### Scripts
- `npm run dev` — Start the local Next.js development server
- `npm run build` — Build for production
- `npm run start` — Start the production server
- `npm test` — Run unit, auth, and persistence tests (Vitest)

---

## Discord Developer Portal Setup (OAuth2 + Bot)

1. Go to the [Discord Developer Portal](https://discord.com/developers/applications) and click **New Application**.
2. **OAuth2 Configuration:**
   - Open **OAuth2 → General** and copy your **Client ID** (`DISCORD_CLIENT_ID`) and **Client Secret** (`DISCORD_CLIENT_SECRET`).
   - Under **Redirects**, add your callback URL(s):
     - Local: `http://localhost:3000/api/auth/discord/callback`
     - Production: `https://your-domain.vercel.app/api/auth/discord/callback`
   - SyncSlot requests the `identify` and `guilds` OAuth2 scopes.
3. **Bot Configuration (Optional — enables channel embeds, Slash Commands & Scheduled Events):**
   - Open **Bot**, create/reset a **Bot Token** (`DISCORD_BOT_TOKEN`).
   - Open **General Information** and copy your **Public Key** (`DISCORD_PUBLIC_KEY`).
   - Open **OAuth2 → URL Generator**:
     - Scopes: check `bot` and `applications.commands`.
     - Bot Permissions: check **`View Channels`**, **`Send Messages`**, **`Embed Links`**, and **`Manage Events`**.
   - Open the generated URL to invite the bot to your Discord server(s).
4. **Slash Commands (`/syncslot` — works immediately in any server size):**
   - In **General Information → Interactions Endpoint URL**, enter `https://your-domain.vercel.app/api/discord/interactions` and click **Save Changes**.
   - Register the `/syncslot` command once:
     ```bash
     npm run discord:register-commands
     ```
5. **Discord Embedded App (Activity) Setup & Verification (>25-member servers):**
   - Set `NEXT_PUBLIC_DISCORD_CLIENT_ID` equal to your `DISCORD_CLIENT_ID`.
   - Under **Activities → Settings**, enable Activities and configure **URL Mappings** (enter the prefix without `/.proxy`; Discord mounts each prefix under `/.proxy/...`):
     - Prefix `/` → Target `your-domain.vercel.app`
     - *(Optional)* Prefix `/supabase` → Target `your-project-id.supabase.co` (and set `NEXT_PUBLIC_SUPABASE_ACTIVITY_PROXY_PATH=/.proxy/supabase`)
     - *(Optional)* Prefix `/discord-cdn` → Target `cdn.discordapp.com` (and set `NEXT_PUBLIC_DISCORD_CDN_PROXY_PATH=/.proxy/discord-cdn`)
   - Under **General Information**, set:
     - **Privacy Policy URL:** `https://your-domain.vercel.app/privacy`
     - **Terms of Service URL:** `https://your-domain.vercel.app/terms`
   - Test first in a private server with **<25 members**, then complete **App Verification** (Developer Team + Stripe Identity check, keeping **App Discovery** disabled if private). *(During Discord's review, leave `DISCORD_ALLOWED_GUILD_IDS` empty so reviewers aren't blocked, then restore your server ID after approval.)*

---

## Environment Variables

Copy `.env.example` to `.env.local` for local configuration or add these in **Vercel → Project Settings → Environment Variables**:

| Variable | Required | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | Recommended | Public base URL of the app (e.g. `http://localhost:3000` or `https://syncslot.vercel.app`), used for Discord embed links. |
| `NEXT_PUBLIC_SUPABASE_URL` | Production | Supabase Project URL. Leave unset locally to use SQLite. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Production | Supabase Publishable key (`sb_publishable_...`, used by browser Realtime; also falls back to `NEXT_PUBLIC_SUPABASE_ANON_KEY`). |
| `SUPABASE_SECRET_KEY` | Production | Supabase Secret key (`sb_secret_...`, server-only; never expose to the browser; also falls back to `SUPABASE_SERVICE_ROLE_KEY`). |
| `SESSION_SECRET` | Production | Secret key used to HMAC-SHA256 sign the `syncslot_session` cookie (e.g. `openssl rand -hex 32`). |
| `DISCORD_CLIENT_ID` | For Discord OAuth | Discord Application OAuth2 Client ID. |
| `DISCORD_CLIENT_SECRET` | For Discord OAuth | Discord Application OAuth2 Client Secret. |
| `NEXT_PUBLIC_DISCORD_CLIENT_ID` | For Discord Activity | Same Discord Client ID exposed to the browser Embedded App SDK. |
| `DISCORD_PUBLIC_KEY` | For Slash Commands | Ed25519 Public Key from Discord Developer Portal → General Information. |
| `DISCORD_REDIRECT_URI` | Optional | Explicit OAuth2 callback URL (defaults to `<origin>/api/auth/discord/callback`). |
| `DISCORD_ALLOWED_GUILD_IDS` | Optional | Comma-separated Discord guild IDs allowed to sign in. Leave empty to allow any Discord user. |
| `DISCORD_BOT_TOKEN` | Optional | Discord Bot token for listing channels, posting poll embeds, registering commands, and publishing Scheduled Events. |
| `NEXT_PUBLIC_SUPABASE_ACTIVITY_PROXY_PATH` | Optional | Discord Activity URL Mapping prefix for Supabase Realtime (e.g. `/.proxy/supabase`). |
| `NEXT_PUBLIC_DISCORD_CDN_PROXY_PATH` | Optional | Discord Activity URL Mapping prefix for Discord avatars (e.g. `/.proxy/discord-cdn`). |

---

## Deploy Permanently for Free (Supabase + Vercel, \$0/mo)

### Step 1: Set Up Supabase (Database + Live Realtime)
1. Sign in at [supabase.com](https://supabase.com) (free, no credit card) and click **New Project**.
2. Open **SQL Editor** in your Supabase project, paste the entire contents of [`supabase/schema.sql`](supabase/schema.sql), and click **Run**.
3. Go to **Project Settings → API Keys** and copy **Project URL** (`NEXT_PUBLIC_SUPABASE_URL`), **Publishable key** (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`), and **Secret key** (`SUPABASE_SECRET_KEY`).

### Step 2: Push to GitHub
```bash
git init
git add .
git commit -m "Initial SyncSlot app"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

### Step 3: Deploy on Vercel (\$0/mo Hobby Plan)
1. Sign in at [vercel.com](https://vercel.com) with GitHub and click **Add New → Project**.
2. Import your GitHub repository.
3. Expand **Environment Variables** and add the variables from the table above (`NEXT_PUBLIC_APP_URL`, Supabase keys, `SESSION_SECRET`, and Discord OAuth2 / Bot keys).
4. Click **Deploy**, then ensure your production callback URL (`https://<your-app>.vercel.app/api/auth/discord/callback`) is added to your Discord application's OAuth2 Redirects.
