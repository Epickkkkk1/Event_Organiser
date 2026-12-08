# SyncSlot — Event Organiser

A responsive Next.js event scheduling website designed to reach consensus on dates and times that work for everyone — zero login or account signup required.

Works **locally out of the box** (with built-in SQLite + SSE) and **deploys free (\$0/mo) to Vercel + Supabase** for permanent 24/7 Discord link sharing.

## Features
- **Two Scheduling Modes per Event:**
  - **Date-only Mode:** Month calendar for multi-day trips and full-day events.
  - **Time-slot Mode:** 30-minute weekly schedule grid for hangouts and meetings.
- **Busy-First Availability & Explicit Submit:**
  - Participants join as *Want to join (Pending)*, mark unavailable dates/slots by dragging on the calendar or via *My Schedule*, and click **Confirm Availability** or **I'm All Free** to enter consensus.
- **Recurring Unavailable Rules:**
  - Define repeating weekly schedules (e.g., Internship Mon–Fri 09:00–18:00), toggle individual rules on/off with the left checkbox, mark per-day exceptions on the calendar, and keep labels private by default (stripped server-side from other guests).
  - Save and reuse recurring routines across events in your browser.
- **Consensus & Host Controls:**
  - Ranks the best free overlap windows, supports Host **Required** filters (plus local what-if filters for viewers), and lets the host lock in a **Confirmed** date/time.
  - Auto-switches from **Colored Bars** to **Heatmap** past 8 participants.
- **Zero-Login Guest Access + Live Updates:**
  - Shareable unguessable links (`/e/[id]`) with Open Graph embed previews for Discord, 10 distinct colour swatches, optional 4-digit PINs for multi-device rejoin, Host Admin recovery link, EN / 中文 toggle, Light / Dark mode, and live sync via **Supabase Realtime** (in production) or **SSE** (local SQLite mode).

---

## Local Development (Zero-Setup SQLite Mode)

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser. Without any environment variables set, SyncSlot automatically uses `data/events.db` (`node:sqlite`) and SSE live updates.

### Scripts
- `npm run dev` — Start the local Next.js development server
- `npm run build` — Build for production
- `npm run start` — Start the production server
- `npm test` — Run unit & persistence tests (Vitest)

---

## Deploy Permanently for Free (Supabase + Vercel, \$0/mo)

### Step 1: Set Up Supabase (Database + Live Realtime)
1. Sign in at [supabase.com](https://supabase.com) (free, no credit card) and click **New Project**.
2. Open **SQL Editor** in your Supabase project, paste the entire contents of [`supabase/schema.sql`](supabase/schema.sql), and click **Run**.
3. Go to **Project Settings → API** and copy these 3 values:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon` `public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` `secret` key → `SUPABASE_SERVICE_ROLE_KEY` *(keep secret — never expose to the browser)*

*(Optional)* To test Supabase locally before deploying, copy `.env.example` to `.env.local` and paste those 3 values.

### Step 2: Push to GitHub
Create a new repository on [github.com](https://github.com) and push this folder:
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
3. Expand **Environment Variables** and add all 3 keys from Step 1:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
4. Click **Deploy**. In ~1 minute you'll get a permanent URL (e.g., `https://syncslot.vercel.app`) to create events and paste directly into Discord!
