# Per-Client Dashboard — Build SOP

A step-by-step guide for a developer to build the per-client sales/marketing dashboard from scratch. Assumes technical proficiency (React, TypeScript, Supabase, REST APIs, webhooks) but **zero prior knowledge of Scaling Offers' business or this dashboard**.

Read this top-to-bottom before writing any code. Then work through it sequentially.

> **Companion doc:** [`requirements.md`](requirements.md) is the WHAT spec (every tab, every metric, every formula). This doc is the HOW spec (build order, code patterns, deployment, per-client onboarding).
>
> **Scope note:** this SOP is ONLY about building the dashboard itself (the Vite/React app + Supabase backend + data ingestion INTO Supabase). It does NOT cover Slack notifications, PandaDoc contract sends, Kit email triggers, or other operational automations — those are separate n8n workflows documented under `playbook/03-automations/per-automation/`. The dashboard and those automations may listen to the same source events (e.g. a Stripe payment), but they're independent systems wired in parallel.

---

## Table of Contents

1. [What you're building + why](#1-what-youre-building--why)
2. [Architecture at a glance](#2-architecture-at-a-glance)
3. [Tech stack](#3-tech-stack)
4. [Repository setup (one-time per client)](#4-repository-setup-one-time-per-client)
5. [Supabase project + schema](#5-supabase-project--schema)
6. [Authentication + role-based permissions](#6-authentication--role-based-permissions)
7. [Data ingestion — API polling jobs](#7-data-ingestion--api-polling-jobs)
8. [Data ingestion — webhook endpoints](#8-data-ingestion--webhook-endpoints)
9. [Building the 12 dashboard tabs](#9-building-the-12-dashboard-tabs)
10. [Cross-cutting features](#10-cross-cutting-features)
11. [VAT, currency, and commission math](#11-vat-currency-and-commission-math)
12. [Testing the build](#12-testing-the-build)
13. [Deployment to Vercel](#13-deployment-to-vercel)
14. [Per-client onboarding (after template is built)](#14-per-client-onboarding-after-template-is-built)
15. [Ongoing maintenance](#15-ongoing-maintenance)

---

## 1. What you're building + why

### The business

Scaling Offers is a done-for-you agency that builds + operates marketing/sales engines for coaches and course creators. Every client gets:
- A funnel (VSL, webinar, or DM-led)
- A sales team (closers, phone setters, DM setters)
- Email sequences, ads, content production
- **A custom dashboard** — what you're building

The dashboard is the operational nerve centre for the engagement. Sales team uses it daily, Dudley uses it to track every client's performance, the client themselves uses it to see how things are going.

### Why per-client (not multi-tenant)

- **Strict data isolation** — Client A's leads/payments/customers must NEVER be visible to Client B
- **Per-client customization** — different funnels, different brand colors, different tools enabled
- **Per-client costs** — each client pays for their own Supabase + Vercel
- **Per-client deploys** — bugs in one client's deploy don't affect others
- **Compliance** — easier when each client owns their data infrastructure

So the build is: **build the template once, clone per client.**

### What you build vs. what's already done

You're building **the template** (the Vite/React/TS app + Supabase schema + Edge Functions for data ingestion). After the template works for one client (Property Hussle is the test client), per-client deployment is roughly a 1-2 week task.

The Slack notifications, PandaDoc contract sends, Kit email triggers, and other operational automations are SEPARATE n8n workflows that someone else builds in parallel. They listen to the same source events but they're not your concern here.

---

## 2. Architecture at a glance

```
┌─ External systems (read by the dashboard) ─────────────────┐
│                                                              │
│  Calendly · Stripe · Whop · PayItMonthly · Meta Ads ·       │
│  Google Ads · YouTube · Close (CRM) · Typeform              │
│                                                              │
└─────────────────────────────┬────────────────────────────────┘
                              │
              ┌───────────────┴────────────────┐
              │                                │
              ▼                                ▼
┌─ Supabase Edge Functions ─┐  ┌─ Supabase Edge Functions ──┐
│  Scheduled API polling     │  │  Webhook ENDPOINTS         │
│  (every 5 min – daily)     │  │  (for events that          │
│  → Authoritative data sync │  │   originate in OUR forms)  │
│  → Reconciliation          │  │  → Typeform, Deal Form,    │
│                            │  │    EOD forms write here    │
└───────────────┬────────────┘  └─────────────┬──────────────┘
                │                              │
                └──────────────┬───────────────┘
                               ▼
              ┌─── Supabase Postgres ────────────────┐
              │   (per-client project)               │
              └────────────────┬─────────────────────┘
                               ▼
              ┌─── Dashboard frontend ───────────────┐
              │   Vite + React + TS + shadcn         │
              │   Vercel · per-client subdomain      │
              └──────────────────────────────────────┘
```

> **Out of scope for the dashboard build (lives in n8n separately):** Slack notifications when bookings/payments/etc. happen, PandaDoc contract sends on deal close, Kit email sequence triggers, Skool/Circle invites. Those are n8n workflows that listen to the SAME source events but fire actions instead of writing dashboard data. They're documented in `playbook/03-automations/per-automation/` — not here.

### How dashboard data gets in

Two paths, both writing to Supabase:

**1. Scheduled API polling** (Supabase Edge Functions on a cron) — for external systems with APIs:
- Calendly bookings → `bookings` table (every 5 min)
- Stripe / Whop / PIM payments → `payments` table (every 5 min)
- Meta ad spend → `ad_metrics` table (hourly / daily)
- Google ad spend → `ad_metrics` table (daily)
- YouTube views → `youtube_metrics` table (daily)
- Close CRM leads + activity → `leads`, `call_activity` tables (every 15 min)

**2. Webhook ENDPOINTS** (Supabase Edge Functions, HTTP-triggered) — for events that originate in OUR forms (no upstream API to poll):
- Typeform lead form submission → `leads` table (upsert by email/phone)
- WebinarJam custom opt-in → `leads` table
- Deal Form submission → `deals` table + `leads` upsert
- EOD form submission → `eod_reports` table

**Why both paths:** API polling is the authoritative backbone — it catches every event on the next scheduled run, even if a webhook missed. Webhook endpoints handle our internal-form events that have no external API. Reconciliation is idempotent (re-running produces the same state).

---

## 3. Tech stack

| Layer | Tool | Why |
|---|---|---|
| Frontend framework | React 18+ | Industry standard |
| Build tool | Vite | Fast dev server + fast builds |
| Language | TypeScript | Type safety + better IDE support |
| Component library | shadcn/ui | Composable, owned components, no vendor lock-in |
| Styling | Tailwind CSS | Comes with shadcn |
| State | TanStack Query (React Query) | Server-state management with caching |
| Charts | Recharts | Standard, plays well with shadcn |
| Forms | React Hook Form + Zod | Type-safe forms |
| Routing | React Router v6 | Standard |
| Backend | Supabase | Postgres + Auth + Edge Functions + Storage in one |
| Auth | Supabase Auth | Built into Supabase, role-based via JWT claims |
| Deployment | Vercel | One-click GitHub integration |
| Source control | GitHub | One repo per client |

Don't deviate from this stack without a clear reason — every variation increases per-client deployment friction.

---

## 4. Repository setup (one-time per client)

### Step-by-step

```bash
# 1. Clone the template repo (after you've built it)
gh repo create dudley-rgb/<client-slug>-dashboard --template dudley-rgb/dashboard-template --private --clone

cd <client-slug>-dashboard

# 2. Install dependencies
bun install   # or npm install / pnpm install — pick one and stick with it

# 3. Create local env file
cp .env.example .env.local
# Fill in:
#   VITE_SUPABASE_URL=<this-client's-supabase-url>
#   VITE_SUPABASE_ANON_KEY=<this-client's-supabase-anon-key>
#   (NEVER commit .env.local)

# 4. Verify dev server runs
bun run dev
# Open http://localhost:5173 — should see the login screen
```

### `.gitignore` essentials

```
node_modules/
dist/
.env
.env.local
.env.*.local
.vercel/
.DS_Store
```

### `package.json` scripts the template should have

```json
{
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview",
    "lint": "eslint .",
    "format": "prettier --write .",
    "test": "vitest",
    "test:e2e": "playwright test"
  }
}
```

---

## 5. Supabase project + schema

### Provisioning

1. Log in to Supabase → New Project
2. Name it `<client-slug>-dashboard`
3. Pick a region close to where the team operates (UK clients → London, US → us-east-1)
4. Save the project URL + anon key + service role key to `Clients OS/<client>/.env`

### Database schema

Use Supabase migrations — never edit the schema in the UI directly.

```bash
# In the dashboard repo:
supabase init
supabase link --project-ref <project-ref>

# Create your first migration:
supabase migration new initial_schema
# Edit the generated .sql file, then:
supabase db push
```

### Required tables

(Names are descriptive — name them as you see fit, but the shapes are required.)

#### `leads`
The atomic record. Identified by email or phone.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (pk) | Auto |
| `email` | text | indexed |
| `phone` | text | indexed |
| `first_name` | text | |
| `last_name` | text | |
| `lead_utm_source` | text | First-touch UTMs |
| `lead_utm_medium` | text | |
| `lead_utm_campaign` | text | |
| `lead_utm_content` | text | |
| `lead_utm_term` | text | |
| `source_form` | text | `typeform_organic` / `typeform_paid` / `webinar_register` / `dm_book` |
| `budget_band` | text | `<1k` / `1k-2k` / `2k-4k` / `4k-7k` / `7k-10k` / `10k+` |
| `qualified` | boolean | computed: budget ≥ £1K |
| `premium` | boolean | computed: budget ≥ £2K |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | |
| `close_lead_id` | text | external ID in Close |

**Critical:** when a Typeform partial becomes a full submission, UPDATE the same row (match on email or phone), don't insert.

#### `bookings`
One lead → many bookings.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (pk) | |
| `lead_id` | uuid (fk → leads) | |
| `calendly_event_id` | text | from Calendly |
| `event_type` | text | `application_call` / `application_call_ig` / `application_call_ps` |
| `booked_at` | timestamptz | |
| `scheduled_for` | timestamptz | the actual call time |
| `cancelled_at` | timestamptz null | |
| `no_show_at` | timestamptz null | when Calendly flagged it |
| `closer_id` | uuid (fk → team_members) null | |
| `setter_id` | uuid (fk → team_members) null | from booking_utm_campaign |
| `booking_utm_source` | text | DIFFERENT from lead UTMs — captured at booking time |
| `booking_utm_medium` | text | |
| `booking_utm_campaign` | text | |
| `booking_utm_content` | text | |

**State derivation:** the `state` (Cancelled / No Show / Deal / Live) is COMPUTED at query time, not stored. See the SQL view in [§9.1](#91-overview).

#### `payments`
Every payment from every processor.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (pk) | |
| `lead_id` | uuid (fk → leads) | matched on email/phone |
| `processor` | text | `stripe` / `whop` / `pim` / `manual` |
| `processor_payment_id` | text | external ID |
| `total_amount` | numeric | gross charged |
| `net_amount` | numeric | after processor fees (from processor) |
| `currency` | text | `GBP` / `USD` |
| `paid_at` | timestamptz | |
| `closer_id` | uuid (fk → team_members) null | inherited from matched lead's last booking |
| `setter_id` | uuid (fk → team_members) null | same |
| `created_at` | timestamptz | |

#### `deals`
A deal is created when the Deal Form is submitted by a closer.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (pk) | |
| `lead_id` | uuid (fk → leads) | |
| `booking_id` | uuid (fk → bookings) null | the booking that closed |
| `program` | text | what they bought |
| `total_contract_value` | numeric | |
| `currency` | text | |
| `payment_plan` | jsonb | `[{ due_date, amount, status }, ...]` |
| `status` | text | `on_track` / `behind` / `completed` / `written_off` |
| `closed_at` | timestamptz | when Deal Form submitted |
| `closer_id` | uuid (fk → team_members) | |
| `setter_id` | uuid (fk → team_members) null | |

#### `failed_payments`
Failed Stripe/Whop charges.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (pk) | |
| `deal_id` | uuid (fk → deals) | |
| `lead_id` | uuid (fk → leads) | denormalised for query speed |
| `processor` | text | `stripe` / `whop` |
| `attempted_amount` | numeric | |
| `failure_reason` | text | from processor |
| `attempt_number` | int | |
| `failed_at` | timestamptz | |
| `status` | text | `outstanding` / `resolved` / `written_off` |
| `resolved_at` | timestamptz null | |

#### `team_members`
Closers, setters, managers, admins.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (pk) | |
| `auth_user_id` | uuid (fk → auth.users) | Supabase auth |
| `name` | text | |
| `email` | text | |
| `role` | text | `admin` / `manager` / `sales_team` / `closer` / `phone_setter` / `dm_setter` |
| `status` | text | `active` / `inactive` |
| `joined_at` | timestamptz | |
| `commission_rate` | numeric | overrides default if set |
| `calendly_utm_link` | text | their per-setter UTM-tagged Calendly link |

#### `tab_permissions`
Per-user tab access.

| Column | Type | Notes |
|---|---|---|
| `team_member_id` | uuid (fk) | |
| `tab_key` | text | e.g. `overview` / `closers` / `payments` |
| `granted` | boolean | default true |

#### `eod_reports`
Submitted by closers / setters / DM setters.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (pk) | |
| `team_member_id` | uuid (fk) | |
| `role` | text | which form they filled |
| `report_date` | date | |
| `payload` | jsonb | flexible — fields differ per role |
| `submitted_at` | timestamptz | |

#### `ad_metrics`
Daily aggregates from Meta + Google Ads.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (pk) | |
| `platform` | text | `meta` / `google` |
| `campaign_id` | text | |
| `campaign_name` | text | |
| `ad_set_id` | text | |
| `ad_set_name` | text | |
| `ad_id` | text | |
| `ad_name` | text | |
| `date` | date | |
| `spend` | numeric | |
| `impressions` | int | |
| `reach` | int | |
| `results` | int | |
| `cost_per_result` | numeric | |

UNIQUE constraint on (platform, ad_id, date).

#### `youtube_metrics`
Daily aggregates from YouTube.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (pk) | |
| `video_id` | text | |
| `video_title` | text | |
| `date` | date | |
| `views` | int | |
| `published_at` | timestamptz | |

UNIQUE constraint on (video_id, date).

#### `expenses`
For Financials Hub — fixed + variable expenses.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (pk) | |
| `category` | text | `software` / `staff` / `variable` |
| `description` | text | |
| `amount` | numeric | |
| `currency` | text | |
| `month` | date | first of month |
| `is_recurring` | boolean | true = appears every month until disabled |

#### `client_settings`
Per-client overrides.

| Column | Type | Notes |
|---|---|---|
| `key` | text (pk) | |
| `value` | jsonb | |

Common keys: `qualified_threshold` (£1K default), `premium_threshold` (£2K default), `is_uk` (boolean — drives VAT calc), `currency`, `vsl_base_url` (for YouTube generator), `brand_primary_color`, `brand_secondary_color`.

#### `webhook_logs`
Audit trail for every inbound webhook.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (pk) | |
| `source` | text | `stripe` / `calendly` / `typeform` / etc. |
| `event_type` | text | |
| `payload` | jsonb | full incoming body |
| `processed_at` | timestamptz | |
| `success` | boolean | |
| `error` | text null | |

### Row-level security (RLS)

Enable RLS on every table. Default policy: only auth'd users from `team_members` can SELECT, only Admins can INSERT/UPDATE/DELETE on most tables.

Example policy:

```sql
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;

CREATE POLICY "team can read leads"
  ON leads FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE auth_user_id = auth.uid()
      AND status = 'active'
    )
  );
```

For tabs that depend on per-tab permissions (e.g. Payments), check `tab_permissions`:

```sql
CREATE POLICY "users with permission can read payments"
  ON payments FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM team_members tm
      JOIN tab_permissions tp ON tp.team_member_id = tm.id
      WHERE tm.auth_user_id = auth.uid()
      AND tm.status = 'active'
      AND tp.tab_key = 'payments'
      AND tp.granted = true
    )
  );
```

---

## 6. Authentication + role-based permissions

### Supabase Auth setup

Enable Email/Password auth (no magic links — adds friction for sales team).

Don't bother with OAuth providers in v1.

### Role hierarchy

| Role | Default tab access | Can edit team |
|---|---|---|
| `admin` | All tabs | Yes |
| `manager` | All tabs except Settings | No (can edit own team) |
| `sales_team` | Overview, role-relevant tabs | No |
| `closer` | Closers tab, EOD form, own profile | No |
| `phone_setter` | Phone Setters tab, EOD form, own profile | No |
| `dm_setter` | DM Setters tab, EOD form, own profile | No |

### Implementation pattern

Build a `useUser()` hook that returns the current `team_members` row + their `tab_permissions` map. Wrap routes in a `<RequireAccess tab="payments">` HOC that checks `tab_permissions`.

```tsx
// src/hooks/useUser.ts
export function useUser() {
  const { data, isLoading } = useQuery({
    queryKey: ["currentUser"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      const { data: member } = await supabase
        .from("team_members")
        .select("*, tab_permissions(*)")
        .eq("auth_user_id", user.id)
        .single();
      return member;
    },
  });
  return { user: data, isLoading };
}

// src/components/RequireAccess.tsx
export function RequireAccess({ tab, children }: Props) {
  const { user, isLoading } = useUser();
  if (isLoading) return <Spinner />;
  if (!user) return <Navigate to="/login" />;
  const hasAccess =
    user.role === "admin" ||
    user.tab_permissions.some((p) => p.tab_key === tab && p.granted);
  if (!hasAccess) return <NoAccessPage />;
  return <>{children}</>;
}
```

### Team Members management UI

Per `requirements.md` §Team Members. Three sub-tabs (All Users / Sales Team / Pending Invites). Each user row has actions: edit role, edit tab permissions, deactivate, delete. Modal for the granular tab toggle (mirror the existing "Tab Access for User" UI from Sales Dashboard IO screenshots).

---

## 7. Data ingestion — API polling jobs

Build each as a Supabase Edge Function on a cron schedule (Supabase pg_cron extension or external cron via GitHub Actions / Vercel Cron).

### Pattern

```typescript
// supabase/functions/calendly-sync/index.ts
import { createClient } from "@supabase/supabase-js";

Deno.serve(async (req) => {
  const supabase = createClient(/*...*/);
  const calendlyToken = Deno.env.get("CALENDLY_API_KEY")!;

  // 1. Determine sync window — last successful sync up to now
  const { data: lastSync } = await supabase
    .from("sync_state")
    .select("last_run_at")
    .eq("source", "calendly")
    .single();
  const since = lastSync?.last_run_at ?? "1970-01-01";

  // 2. Fetch from external API
  const events = await fetch(
    `https://api.calendly.com/scheduled_events?min_start_time=${since}`,
    { headers: { Authorization: `Bearer ${calendlyToken}` } }
  ).then((r) => r.json());

  // 3. Upsert into Supabase (idempotent)
  for (const event of events.collection) {
    await supabase
      .from("bookings")
      .upsert({
        calendly_event_id: event.uri,
        scheduled_for: event.start_time,
        // ... mapped fields
      }, { onConflict: "calendly_event_id" });
  }

  // 4. Record sync state
  await supabase
    .from("sync_state")
    .upsert({ source: "calendly", last_run_at: new Date().toISOString() });

  return new Response(JSON.stringify({ count: events.collection.length }));
});
```

### Required jobs + cadences

| Job | Source | Cadence | Notes |
|---|---|---|---|
| `calendly-sync` | Calendly API | every 5 min | Bookings + cancellations |
| `stripe-sync` | Stripe API | every 5 min | Charges + refunds + failed |
| `whop-sync` | Whop API | every 5 min | Same |
| `pim-sync` | PIM API | every 30 min | Slower-moving |
| `meta-ads-sync` | Meta Marketing API | every 1 hr (spend), daily (full attribution) | Rate limits |
| `google-ads-sync` | Google Ads API | daily | |
| `youtube-stats-sync` | YouTube Data API | daily | View counts per video |
| `close-leads-sync` | Close API | every 15 min | Custom fields + activity |
| `missed-installment-cron` | Internal | daily | Compare due dates against payments → flip Client CRM status to "behind" |

**Optional / Phase 2 polling jobs (only if the dashboard surfaces this data):**
- `kit-sync` — Kit API hourly for email send/open/click stats (only if Email Sequences tab needs live performance metrics)
- `pandadoc-sync` — PandaDoc API every 30 min for contract status (only if Client CRM needs to show contract-signed status)

### Idempotency rules

Every poll must be safe to run twice. Use `upsert` with a unique key (e.g. `calendly_event_id`, `processor + processor_payment_id`). Never insert blindly.

### Per-poll error handling

Wrap each external API call in try/catch. Log to `webhook_logs` (or a separate `sync_logs` table). Don't crash the whole job if one record fails — log it and move on.

### Backfill capability

Each sync function should accept an optional `since` parameter so you can backfill historical data (e.g. when onboarding a client who already has Stripe history).

---

## 8. Data ingestion — webhook endpoints

> **Scope reminder:** these webhook endpoints write data INTO the dashboard's Supabase. They do NOT fire Slack messages, send PandaDoc contracts, or trigger Kit emails — those are separate n8n workflows wired in parallel. See [`playbook/03-automations/per-automation/`](../../playbook/03-automations/per-automation/) for those.

These endpoints handle events that originate INSIDE our system (no external API to poll). They're built as Supabase Edge Functions (HTTP-triggered).

### Pattern

```typescript
// supabase/functions/typeform-lead-webhook/index.ts
import { createClient } from "@supabase/supabase-js";

Deno.serve(async (req) => {
  // 1. Verify signature
  const signature = req.headers.get("typeform-signature");
  const body = await req.text();
  if (!verifyTypeformSignature(signature, body, Deno.env.get("TYPEFORM_SECRET")!)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const supabase = createClient(/*...*/);
  const payload = JSON.parse(body);

  // 2. Always log to webhook_logs (audit trail)
  await supabase.from("webhook_logs").insert({
    source: "typeform",
    event_type: payload.event_type,
    payload,
  });

  // 3. Extract + upsert (idempotent on email or phone)
  const lead = extractLeadFields(payload);
  await supabase.from("leads").upsert(lead, { onConflict: "email" });

  return new Response("OK");
});
```

### Required endpoints

Only the events that originate in our forms get a webhook endpoint here. External systems (Calendly, Stripe, Whop, PIM) are handled by the polling jobs in §7.

| Endpoint | Source | Writes to | Idempotency key |
|---|---|---|---|
| `typeform-lead-webhook` | Typeform (lead qualification form — organic + paid) | `leads` (upsert) | email or phone |
| `webinarjam-register-webhook` | Custom opt-in page (webinar funnel only) | `leads` (upsert) | email or phone |
| `deal-form-webhook` | Google Form / Typeform (Deal Form — closer submits post-close) | `deals` (insert), `leads` (upsert match) | external form submission ID |
| `eod-form-webhook` | Per-role EOD form (closer / phone setter / DM setter) | `eod_reports` (insert) | (team_member_id, report_date) |

**Optional (Phase 2):**
- `track-pageview` — landing page view JS pings → `pageviews` table for funnel-conversion analytics. Not required for v1.

### Why no Stripe / Calendly / Whop webhook endpoints here

The polling jobs in §7 handle their data. We don't double-ingest. Those events DO have parallel webhooks in n8n (for Slack pings) but those don't write to Supabase — they only fire actions, which is out of scope for this build.

### Webhook security

For every endpoint, verify the source's signature before processing. If verification fails, return 401 + log to `webhook_logs` with `success=false`.

| Source | Verification method |
|---|---|
| Typeform | HMAC SHA-256 on `Typeform-Signature` header |
| Google Forms (via Apps Script) | Shared-secret token in the request body or query |
| WebinarJam | Custom token configured in the opt-in form's submit handler |

Store webhook secrets as Supabase Edge Function secrets, never in code.

---

## 9. Building the 12 dashboard tabs

For each tab, follow the same pattern:
1. Define a SQL view or RPC function in Supabase that returns the metrics for the tab
2. Build a React Query hook that calls that view
3. Render with shadcn components (cards, tables, charts via Recharts)

Detailed per-tab specs in [`requirements.md`](requirements.md). Build order:

### 9.1 Overview

The hardest tab because it pulls from EVERY data source. Build last for maximum reuse of patterns.

Key SQL view:

```sql
CREATE OR REPLACE VIEW v_overview_metrics AS
WITH state_resolved AS (
  SELECT
    b.id AS booking_id,
    b.lead_id,
    CASE
      WHEN b.cancelled_at IS NOT NULL THEN 'cancelled'
      WHEN b.no_show_at IS NOT NULL THEN 'no_show'
      WHEN d.id IS NOT NULL THEN 'deal'
      WHEN b.scheduled_for < now() THEN 'live'
      ELSE 'booked'
    END AS state,
    b.scheduled_for,
    b.booking_utm_source,
    b.booking_utm_medium,
    b.booking_utm_campaign,
    b.closer_id,
    b.setter_id
  FROM bookings b
  LEFT JOIN deals d ON d.booking_id = b.id
)
SELECT
  COUNT(*) FILTER (WHERE state IN ('live', 'deal', 'no_show')) AS calls_completed,
  COUNT(*) FILTER (WHERE state IN ('live', 'deal')) AS live_calls,
  COUNT(*) FILTER (WHERE state = 'no_show') AS no_shows,
  COUNT(*) FILTER (WHERE state = 'cancelled') AS cancelled,
  COUNT(*) FILTER (WHERE state = 'deal') AS deals,
  COUNT(*) AS booked
FROM state_resolved;
```

Filters are applied via `WHERE` clauses on the calling query — not in the view.

### 9.2 Closers / DM Setters / Phone Setters

Same pattern, sliced by `closer_id` / `setter_id`. Build a `team_member_id` parameter into the view or pass it as a WHERE clause.

For Phone Setters specifically, the **avg triage speed** + **avg speed to lead** metrics need Close call activity data — make sure `close-leads-sync` pulls call activity, not just lead records.

### 9.3 Ads Tracking

Joins `ad_metrics` (spend) with `bookings` + `payments` (revenue) via UTM:

```sql
SELECT
  am.campaign_name,
  am.ad_set_name,
  am.ad_name,
  SUM(am.spend) AS spend,
  SUM(am.impressions) AS impressions,
  COUNT(DISTINCT l.id) AS leads,
  COUNT(DISTINCT b.id) AS bookings,
  COUNT(DISTINCT d.id) AS deals,
  COALESCE(SUM(p.net_amount), 0) AS cash_collected
FROM ad_metrics am
LEFT JOIN leads l
  ON l.lead_utm_source = 'meta'
  AND l.lead_utm_campaign = am.campaign_name
  AND l.lead_utm_content = am.ad_id  -- adjust based on your UTM scheme
LEFT JOIN bookings b ON b.lead_id = l.id
LEFT JOIN deals d ON d.booking_id = b.id
LEFT JOIN payments p ON p.lead_id = l.id
WHERE am.platform = 'meta'
GROUP BY am.campaign_name, am.ad_set_name, am.ad_name;
```

### 9.4 YouTube Tracking

Same pattern, joining `youtube_metrics` (views per video) with leads/bookings/payments via `utm_campaign = video_title`.

### 9.5 Client CRM

Read from `deals` + their `payment_plan` JSON. Compute status (`on_track` / `behind` / `completed`) on the fly:

```typescript
function deriveStatus(deal: Deal, payments: Payment[]): Status {
  const totalPaid = payments
    .filter((p) => p.lead_id === deal.lead_id)
    .reduce((sum, p) => sum + p.total_amount, 0);

  if (totalPaid >= deal.total_contract_value) return "completed";

  const overdueInstallments = deal.payment_plan.filter((i) =>
    i.due_date < new Date() && i.status !== "paid"
  );
  if (overdueInstallments.length > 0) return "behind";

  return "on_track";
}
```

### 9.6 Commissions

Apply the matrix from [`requirements.md`](requirements.md):

```typescript
function calculateCommissionBase(payment: Payment, isUK: boolean): number {
  let base = payment.processor === "pim" ? payment.net_amount : payment.total_amount;
  if (isUK) base = base / 1.2;
  return base;
}

function calculateCommission(payment: Payment, role: Role, isUK: boolean): number {
  const base = calculateCommissionBase(payment, isUK);
  const rate = role === "closer" ? 0.10 : 0.05;
  return base * rate;
}
```

### 9.7 Financials Hub

Aggregations across `payments` + `expenses`:

- Total Cash Collected (incl VAT) = SUM(payments.total_amount)
- Total Cash Collected after fees = SUM(payments.net_amount)
- Cash Collected after VAT = SUM(payments.net_amount) / 1.2 (UK only)
- Total Processing Fees = SUM(total_amount) - SUM(net_amount)
- Gross Profit = (Cash after VAT) - (sum of expenses)
- Scaling Offers share = 25% of Gross Profit
- Client Net Profit = Gross Profit - Scaling Offers share

Render as KPI cards on the top + a P&L table below.

### 9.8 EOD Reports

Read from `eod_reports`. Filter by role + date. Render as a wide table (columns vary per role — render the `payload` JSON dynamically).

### 9.9 Payments + Failed Payments

Straight reads from `payments` and `failed_payments`. Edit modal updates `payments.closer_id` + `payments.setter_id`.

---

## 10. Cross-cutting features

### Filters (multi-stack)

Every dashboard tab has a filter bar at the top. Filter state lives in URL search params so links are shareable.

```tsx
// src/components/FilterBar.tsx
const [searchParams, setSearchParams] = useSearchParams();
const filters = {
  closer: searchParams.get("closer"),
  setter: searchParams.get("setter"),
  source: searchParams.get("source"),
  funnel: searchParams.get("funnel"),
  budget: searchParams.get("budget"),
};

// Pass filters to the data hook:
const { data } = useOverviewMetrics(filters);
```

The data hook builds the SQL WHERE clause from the filter state.

### YouTube Tracking Link Generator

Per [§6 YouTube Tracking in requirements.md](requirements.md#6-youtube-tracking).

Build as a small page under YouTube Tracking tab. Form:
- Video title (text input)
- Generate button
- Output URL (read-only with copy-to-clipboard)
- Below: admin-only base URL config (saves to `client_settings`)

### AI Weekly Update

Phase 9.5+ feature. Cron job (Sunday morning) → query Supabase for week's metrics → call Claude API with structured prompt → output a markdown digest. Where the digest goes (Slack post, email, or in-dashboard view) is configured separately — for the dashboard build, just produce the markdown and store it in a `weekly_updates` table; downstream delivery is an n8n concern.

### Date filtering

Most tabs need date filtering. Build a `<DateRangePicker>` component. Defaults to current month.

---

## 11. VAT, currency, and commission math

### VAT

Read `client_settings.is_uk`. If true:
- Show "Cash Collected" on Overview as NET of VAT (= net_after_fees ÷ 1.2)
- Show on Financials Hub as both gross + net of VAT
- Apply to commission calculations

If false: no VAT division anywhere.

### Currency

Read `client_settings.currency` (default `GBP`). Format all numbers using `Intl.NumberFormat`:

```typescript
const formatter = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: clientCurrency,
});
formatter.format(amount); // "£3,000.00"
```

### Commission base for PIM

**Critical correction:** for PayItMonthly payments, use the `net_amount` PIM reports (what they actually deposit), NOT a calculated 0.85 × total. PIM's actual fee may differ from 15% per transaction.

```typescript
const commissionBase = isPIM
  ? (payment.net_amount / (isUK ? 1.2 : 1))
  : (payment.total_amount / (isUK ? 1.2 : 1));
```

---

## 12. Testing the build

### Unit tests (Vitest)

Cover:
- Commission calculations (every processor + UK/non-UK combo)
- VAT calculations
- Date math (live call detection, days behind, monthly pacing)
- Status derivation (Client CRM)

### Integration tests (Vitest + Supabase test client)

Cover:
- Lead matching (Typeform partial → full updates same record)
- Booking creation + state derivation
- Payment matching to lead

### E2E tests (Playwright)

Cover the funnel walkthrough (per `requirements.md` §Phase 10):

```typescript
test("VSL paid premium path end-to-end", async ({ page }) => {
  // 1. Visit paid landing page
  await page.goto("https://test.client.com/paid?utm_source=meta&utm_campaign=test");

  // 2. Click CTA → Typeform
  await page.click("text=Get Started");

  // 3. Fill Typeform with premium budget
  await page.fill('[data-testid="experience"]', "1-3 years");
  await page.fill('[data-testid="challenge"]', "test challenge");
  await page.fill('[data-testid="email"]', "test@example.com");
  // ... etc.
  await page.selectOption('[data-testid="budget"]', "10k+");

  // 4. Verify routing to premium post-booking
  await expect(page).toHaveURL(/post-booking-premium/);

  // 5. Verify pixel fired (check Meta pixel network calls)
  // 6. Verify lead row created in Supabase with correct UTMs
  // 7. Verify dashboard shows the lead with correct attribution
  //
  // (Slack notification side is tested separately as part of n8n workflow QA —
  //  not in this dashboard's test suite.)
});
```

Run a Playwright walkthrough for every funnel variant before going live.

---

## 13. Deployment to Vercel

### One-time setup (per client)

```bash
# 1. Push the repo to GitHub
git remote add origin git@github.com:dudley-rgb/<client-slug>-dashboard.git
git push -u origin main

# 2. Connect the repo to Vercel
# Vercel UI → New Project → Import Git Repository → pick the repo

# 3. Set env vars in Vercel project settings:
# VITE_SUPABASE_URL
# VITE_SUPABASE_ANON_KEY

# 4. Configure custom domain (e.g. <client>.scalingoffers.app)
# Vercel UI → Domains → Add → DNS records
```

### Continuous deployment

Pushes to `main` deploy to production. PRs deploy preview URLs.

### Production verification

After every deploy, run:
- Manual login as admin → verify all tabs load
- Trigger a test webhook → verify Supabase write
- Check Vercel Analytics for errors

---

## 14. Per-client onboarding (after template is built)

For a new client (after the template works for Property Hussle):

| ✅ | Step |
|---|---|
| ☐ | Provision new Supabase project for the client |
| ☐ | Copy template repo: `gh repo create dudley-rgb/<slug>-dashboard --template dudley-rgb/dashboard-template` |
| ☐ | Run Supabase migrations against the new project |
| ☐ | Configure `client_settings` in Supabase: `currency`, `is_uk`, `vsl_base_url`, brand colors, threshold overrides if any |
| ☐ | Add API keys to `Clients OS/<client>/.env` AND to Supabase Edge Function env |
| ☐ | Configure Typeform → Supabase webhook endpoint URL (for the lead form) |
| ☐ | Configure Deal Form → Supabase webhook endpoint URL |
| ☐ | Configure EOD form → Supabase webhook endpoint URL |
| ☐ | (Out of dashboard scope — done separately by n8n owner) Wire Slack/PandaDoc/Kit/etc. notification workflows in n8n |
| ☐ | Backfill historical data: run sync jobs with appropriate `since` parameter |
| ☐ | Create admin user in Supabase auth + add to `team_members` |
| ☐ | Invite Bailey, Shaun, Dudley as admins |
| ☐ | Vercel deploy + custom domain config |
| ☐ | Run Playwright smoke test |
| ☐ | Sign off "ready to go live" |

---

## 15. Ongoing maintenance

### Daily checks

- Vercel deploy status — green?
- Supabase Edge Function logs — any failures?
- `webhook_logs` table — any rows with `success=false` in last 24h?

### Weekly checks

- Reconciliation: spot-check a few payments — does Stripe match Supabase?
- Permissions audit: any new team members need their tab access set?
- Dashboard performance: any slow queries? Add indexes.

### When something breaks

1. Check `webhook_logs` for the failing event
2. Check Supabase Edge Function logs
3. Check Vercel function logs
4. Check the source system (e.g. Stripe events page) to confirm the event actually happened
5. If a sync missed an event, manually trigger a backfill: hit the Edge Function's HTTP endpoint with the appropriate `since` parameter

### When the spec changes

The dashboard requirements.md is the source of truth. When it updates:
1. Update affected SQL views / migrations
2. Update affected components
3. Update tests
4. Deploy
5. Update this BUILD_SOP.md if the build pattern changed

---

## Appendix A — Common pitfalls

| Pitfall | Avoidance |
|---|---|
| Lead duplication when partial → full Typeform | Always upsert on email/phone, never insert |
| Live call counted twice as both Live and Deal | Resolve state in a single CASE expression — order matters: cancelled > no_show > deal > live |
| Commission paid on the wrong base for PIM | Always use `net_amount` for PIM, not calculated 0.85 × |
| VAT calculated on gross instead of net | Order is: Gross → minus fees → ÷ 1.2 |
| UTM doesn't attach to booking → orphaned attribution | Validate UTMs are present at booking creation; raise loud if missing |
| Webhook fires but sync job overwrites with stale data | Use updated_at timestamps; only overwrite if poll has newer data |
| Sync job runs twice and double-counts | Always upsert with unique key constraint |

## Appendix B — Glossary

- **Lead** — atomic person record in DB
- **Booked Call** — a Calendly booking (one lead → many bookings possible)
- **Live Call** — a booked call that took place (Deals are a subset of Live)
- **Deal** — a closed sale, created when Deal Form is submitted
- **Qualified Lead** — budget ≥ £1K (universal default)
- **Premium Lead** — budget ≥ £2K (universal default; pixel fires)
- **Lead UTM** — first-touch attribution captured at lead creation
- **Booking UTM** — captured at booking time, may differ from Lead UTM
- **Last Click Attribution** — closes attribute to the booking UTM, not lead UTM
- **VAT** — UK Value Added Tax, 20% (we divide by 1.2 to remove it)
- **PIM** — PayItMonthly, UK financing partner (15% fee)
- **Triage** — phone setter calling a lead who already booked, to confirm + qualify
- **Speed to Lead** — time between lead creation and first contact attempt
