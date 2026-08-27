# Per-Client Sales Dashboard — Template

Reusable Vite + React + TS + Supabase scaffold for the dashboards we deploy per done-for-you client. Cloned into `Clients OS/<client>/Dashboard/` when a client wants one.

> **New to this and setting one up yourself?** Start with [`CLAUDE_CODE_SETUP_PROMPT.md`](CLAUDE_CODE_SETUP_PROMPT.md) — paste that prompt into Claude Code and it will walk you through the entire build interactively, step by step. The full written guide it follows is [`SETUP_SOP.md`](SETUP_SOP.md).
>
> **Already know this stack and just need the credentials list + a prompt?** Use [`DEV_HANDOFF.md`](DEV_HANDOFF.md) instead — a fill-in-the-blanks credentials checklist plus a single prompt for Claude Code to build the dashboard for you, no hand-holding.

> **Spec:** see [`requirements.md`](requirements.md) (the WHAT) and [`BUILD_SOP.md`](BUILD_SOP.md) (the HOW). The scaffold below implements the foundations from those docs.

## What's in here

```
src/
  App.tsx                  ← routes (login, no-access, layout + 14 tabs)
  main.tsx                 ← React Query + Router providers
  components/
    Layout.tsx             ← sidebar + main pane shell
    Sidebar.tsx            ← role/permission-aware nav
    RequireAccess.tsx      ← per-tab gate (HOC)
    PageHeader.tsx, PlaceholderTab.tsx
  hooks/
    useAuthSession.ts      ← Supabase session listener
    useUser.ts             ← team_members + tab_permissions for current user
  lib/
    supabase.ts            ← typed client (browser, anon key)
    format.ts              ← currency / number / percent helpers
    utils.ts               ← cn()
  pages/
    Login.tsx, NoAccess.tsx
    tabs/                  ← 14 tab pages (Overview wired, rest are placeholders)
  types/database.ts        ← hand-maintained Database type

supabase/
  config.toml              ← project + auth + functions config
  migrations/
    20260506000000_initial_schema.sql   ← every table + RLS + helper fns + views
  functions/
    _shared/               ← cors + admin client + sync helpers
    calendly-sync/         ← stub (pulls from /scheduled_events)
    stripe-sync/           ← stub (pulls /charges)
    typeform-lead-webhook/ ← stub with HMAC verify
    deal-form-webhook/     ← stub with shared-secret verify
    eod-form-webhook/      ← stub with shared-secret verify
    README.md              ← cadence + env table
```

## Setup (per client)

1. **Create a Supabase project** at supabase.com (region close to client).
2. **Drop credentials** into `Clients OS/<client>/.env`:
   ```
   VITE_SUPABASE_URL=https://xxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJ...
   SUPABASE_SERVICE_ROLE_KEY=eyJ...
   SUPABASE_PROJECT_REF=xxx
   ```
3. **Copy the template** into the client's folder:
   ```bash
   cp -r "Clients OS/templates/dashboard-template" "Clients OS/<client>/Dashboard"
   cd "Clients OS/<client>/Dashboard"
   cp ../.env .env.local   # or symlink
   ```
4. **Install + push schema:**
   ```bash
   npm install
   # First time you'll need supabase CLI:
   #   brew install supabase/tap/supabase
   supabase link --project-ref $SUPABASE_PROJECT_REF
   supabase db push
   ```
5. **Create the first admin** via Supabase Studio:
   - Auth → Users → Add user (email/password)
   - SQL editor →
     ```sql
     insert into team_members (auth_user_id, name, email, role)
     values ('<auth-user-id>', 'Your Name', 'you@example.com', 'admin');
     ```
6. **Run dev server:**
   ```bash
   npm run dev
   ```
   Login at http://localhost:5173/login.

## Status

| Layer | State |
|---|---|
| Vite/React/TS scaffold | ✅ builds clean (`tsc -b` + `vite build`) |
| Tailwind + design tokens | ✅ |
| Routing + 14 tab shells | ✅ |
| Auth + RLS + per-tab permissions | ✅ schema + helpers + HOC ready |
| Supabase migration | ✅ all 14 tables + RLS + 2 views |
| Edge function shells | ⏳ stubs for 5 of 13 (see `supabase/functions/README.md`) |
| Wired data sources | ❌ none yet (Stripe/Calendly/Meta/etc. — phased rollout) |
| Tab content (real queries/charts) | ❌ Overview only (counts from `v_overview_counts`) |
| Vercel deployment | ❌ not yet |

## Build order from here

Once Supabase keys are in `.env.local` and `supabase db push` succeeds:

1. Create admin user → log in → verify all tabs render with empty states
2. Wire `calendly-sync` end-to-end (pull invitees, upsert leads + bookings)
3. Wire `stripe-sync` end-to-end (match leads by email, upsert payments)
4. Backfill the client's historical data with `since=` parameter on each sync
5. Layer remaining sources: Whop, PIM, Meta Ads, Google Ads, YouTube, Close
6. Build out per-tab content (Overview filters first, then Closers/Setters, then Ads/YouTube, then CRM/Commissions/Financials)
7. Wire webhook endpoints (Typeform, Deal Form, EOD)
8. Vercel deploy → custom domain → smoke test

Don't try to do all this in one go. Wire one source at a time, verify the real data flows correctly, then move to the next.
