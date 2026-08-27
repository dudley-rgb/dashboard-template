# Per-Client Dashboard — Build SOP

A step-by-step guide for a developer to build the per-client sales/marketing dashboard from scratch. Assumes technical proficiency (React, TypeScript, Supabase, REST APIs, webhooks) but **zero prior knowledge of Scaling Offers' business or this dashboard**.

Read this top-to-bottom before writing any code. Then work through it sequentially.

> **Companion doc:** [`requirements.md`](requirements.md) is the WHAT spec (every tab, every metric, every formula). This doc is the HOW spec (build order, code patterns, deployment, per-client onboarding).
>
> **Scope note:** this SOP is ONLY about building the dashboard itself (the Vite/React app + Supabase backend + data ingestion INTO Supabase). It does NOT cover Slack notifications, contract sends, email-sequence triggers, or other operational automations — those are separate automation-layer workflows (e.g. n8n) documented under `playbook/03-automations/per-automation/`. The dashboard and those automations may listen to the same source events (e.g. a payment), but they're independent systems wired in parallel.
>
> **Updated 2026-08-27** against the real, current state of the first production build (Property Hussle). The original 2026-05-05 version significantly undersold what the template now needs to support — this version reflects months of live iteration.

---

## Table of Contents

1. [What you're building + why](#1-what-youre-building--why)
2. [Architecture at a glance](#2-architecture-at-a-glance)
3. [Tech stack](#3-tech-stack)
4. [Repository setup (one-time per client)](#4-repository-setup-one-time-per-client)
5. [Supabase project + schema](#5-supabase-project--schema)
6. [Authentication + role-based permissions](#6-authentication--role-based-permissions)
7. [Data ingestion — webhook endpoints (the primary path)](#7-data-ingestion--webhook-endpoints-the-primary-path)
8. [Data ingestion — scheduled polling jobs](#8-data-ingestion--scheduled-polling-jobs)
9. [Onboarding scripts — backfill, import, provisioning](#9-onboarding-scripts--backfill-import-provisioning)
10. [Building the dashboard tabs](#10-building-the-dashboard-tabs)
11. [Cross-cutting features](#11-cross-cutting-features)
12. [VAT, currency, and commission math](#12-vat-currency-and-commission-math)
13. [Performance: security definer vs. RLS on hot-path RPCs](#13-performance-security-definer-vs-rls-on-hot-path-rpcs)
14. [Testing the build](#14-testing-the-build)
15. [Deployment to Vercel](#15-deployment-to-vercel)
16. [Per-client onboarding (after template is built)](#16-per-client-onboarding-after-template-is-built)
17. [Ongoing maintenance](#17-ongoing-maintenance)

---

## 1. What you're building + why

### The business

Scaling Offers is a done-for-you agency that builds + operates marketing/sales engines for coaches and course creators. Every client gets:
- A funnel (VSL, webinar, or DM-led — often more than one running at once)
- A sales team (closers, phone setters, DM setters)
- Email sequences, ads, content production
- **A custom dashboard** — what you're building

The dashboard is the operational nerve centre for the engagement. Sales team uses it daily, Dudley uses it to track every client's performance, the client themselves uses it to see how things are going, and closers use it as their own personal pacing tool.

### Why per-client (not multi-tenant)

- **Strict data isolation** — Client A's leads/payments/customers must NEVER be visible to Client B
- **Per-client customization** — different funnels, different brand colors, different tools enabled
- **Per-client costs** — each client pays for their own Supabase + Vercel
- **Per-client deploys** — bugs in one client's deploy don't affect others
- **Compliance** — easier when each client owns their data infrastructure

So the build is: **build the template once, clone per client.**

### What you build vs. what's already done

You're building **the template** (the Vite/React/TS app + Supabase schema + Edge Functions for data ingestion). The template has now been proven and heavily extended against one real client (Property Hussle) over several months — treat this document, not the original day-one scaffold, as the baseline for a new client build.

The Slack notifications, contract sends, email-sequence triggers, and other operational automations are SEPARATE automation-layer workflows that someone else builds in parallel. They listen to the same source events but they're not your concern here.

---

## 2. Architecture at a glance

```
┌─ External systems ──────────────────────────────────────────┐
│  Booking platform · Card processor · Alt processor ·        │
│  Financing/instalment processor · Meta/Google Ads ·          │
│  Video platform · CRM · Lead-capture forms · Webinar         │
│  platform (via automation relay)                             │
└─────────────────────────────┬─────────────────────────────────┘
                              │
              ┌───────────────┴────────────────┐
              │                                │
              ▼                                ▼
┌─ Webhook endpoints (PRIMARY path) ─┐  ┌─ Scheduled polling jobs ───┐
│  Real-time, writes data directly    │  │  Only for sources with no  │
│  on every event: booking platform,  │  │  usable webhook, or whose  │
│  card/alt processors, every form    │  │  data is inherently a      │
│  the client owns, webinar milestone │  │  periodic snapshot: ad     │
│  events, page-view/split-test       │  │  spend, view counts, CRM   │
│  beacon                             │  │  call activity, financing  │
│                                     │  │  processor                │
└───────────────┬─────────────────────┘  └─────────────┬──────────────┘
                │                                      │
                └──────────────┬───────────────────────┘
                               ▼
              ┌─── Supabase Postgres ────────────────┐
              │   (per-client project, RLS + a       │
              │   handful of security-definer RPCs   │
              │   on the hot paths)                  │
              └────────────────┬─────────────────────┘
                               ▼
              ┌─── Dashboard frontend ───────────────┐
              │   Vite + React + TS + shadcn         │
              │   Vercel · per-client subdomain      │
              └──────────────────────────────────────┘
```

> **Out of scope for the dashboard build (lives in the automation layer separately):** Slack notifications, contract sends, email-sequence triggers, community invites. Those listen to the SAME source events but fire actions instead of writing dashboard data. Documented in `playbook/03-automations/per-automation/` — not here.

### How dashboard data gets in — corrected mental model

The original scaffold assumed every source needed both a webhook (for actions) and a companion poll (for the data write). **That's wrong for most sources.** In practice:

**1. Webhooks write data directly, in real time — this is the primary path**, for every source that offers a reliable, complete webhook:
- Booking platform bookings/cancellations/no-shows → `bookings` table, in real time
- Card/alt processor payments/refunds → `payments` table, in real time
- Every form the client owns (lead capture, deal form, EOD reports, post-close onboarding survey) → their respective tables, in real time — there's no upstream API to reconcile against, the webhook payload IS the data
- Webinar milestone events (registered/joined/reached-X-minutes), typically relayed through an automation layer since most webinar platforms don't expose per-milestone webhooks natively → `webinar_attendance`
- Landing-page views and split-test click assignment → `page_views` / `split_test_assignments`, via a public no-auth beacon endpoint

**2. Scheduled polling** (cron-triggered Edge Functions), reserved for sources that genuinely need it:
- Ad platforms (Meta/Google) — daily, over a rolling multi-day window, because ad platforms keep revising attribution for ~72h after the fact; a webhook could never tell you "final"
- Video platform stats — daily; view counts are a periodic snapshot, not an event stream
- CRM call activity — daily, plus an on-demand "sync now" button using the identical code path; call activity is read from the CRM's own reporting, not pushed to you
- Financing/instalment-style processors — every few minutes; **some of these have no webhook system at all**, polling is the only option

**Don't scaffold a dead polling job "just in case" a webhook might miss something.** If a source has a solid webhook, build the webhook and stop there. A parallel poll for the same data that never actually gets registered on a cron is worse than not building it — it looks live, isn't, and misleads the next developer who reads it. (This exact thing happened on the reference build: two "sync" functions were written per the original spec, then left with their actual data-writing code commented out once the real webhooks proved sufficient, and never wired to a cron. If you're not going to schedule it, delete it — don't leave dead scaffolding that reads as a real integration.)

**Idempotency, both paths:** every writer upserts on a natural external key (see §5 tables for the specific key per table). Never insert blindly.

---

## 3. Tech stack

| Layer | Tool | Why |
|---|---|---|
| Frontend framework | React 18+ | Industry standard |
| Build tool | Vite | Fast dev server + fast builds |
| Language | TypeScript | Type safety + better IDE support |
| Component library | shadcn/ui | Composable, owned components, no vendor lock-in |
| Styling | Tailwind CSS | Comes with shadcn |
| State | TanStack Query (React Query) | Server-state management with caching; establish a consistent cache-invalidation convention early (see §11) |
| Charts | Recharts | Standard, plays well with shadcn |
| Forms | React Hook Form + Zod | Type-safe forms |
| Routing | React Router v6 | Standard |
| Backend | Supabase | Postgres + Auth + Edge Functions + Storage in one |
| Auth | Supabase Auth | Magic link, no password — see §6 |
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
supabase/.temp/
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
3. Pick a region close to where the team operates
4. Save the project URL + anon key + service role key to `Clients OS/<client>/.env`

### Database schema

Use Supabase migrations — never edit the schema in the UI directly.

```bash
supabase init
supabase link --project-ref <project-ref>
supabase migration new initial_schema
# Edit the generated .sql file, then:
supabase db push
```

### Core tables

(Names are descriptive — name them as you see fit, but the shapes below reflect what a mature build actually needed, not just the day-one minimum.)

#### `team_members`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (pk) | |
| `auth_user_id` | uuid unique (fk → auth.users) | |
| `name`, `email` (unique) | text | |
| `role` | text check(`admin`,`manager`,`sales_team`,`closer`,`phone_setter`,`dm_setter`) | |
| `status` | text default `active` check(`active`,`inactive`) | inactive blocks login, preserves history |
| `joined_at` | timestamptz | |
| `commission_rate` | numeric | legacy escape hatch — real rates live in the commission RPC, not per-row |
| `close_user_id` (or equivalent) | text | external CRM user id, if the client uses a CRM dialer |
| `avatar_url` | text | self-upload, via a storage bucket |
| `timezone` | text default a sensible client-timezone default | |

Guard self-updates at the database level (a trigger, not just RLS) to only `avatar_url`/`timezone` — someone PATCHing their own row to `role: 'admin'` should be blocked by the trigger itself, since RLS alone can still be bypassed by a crafted column-level request.

#### `tab_permissions`

| Column | Type | Notes |
|---|---|---|
| `team_member_id`, `tab_key` | composite pk | |
| `granted` | boolean default true | |

Grant sensible per-role defaults **atomically**, via an `AFTER INSERT OR UPDATE OF role` trigger — not a separate client-side call after the team-member insert. A two-call, non-transactional grant is a real bug class: if the second call fails, that person is silently left with zero tab access.

#### `leads`

| Column | Type | Notes |
|---|---|---|
| `id`, `email`, `phone` | | indexed; partial unique indexes so a collision on one field doesn't fail an update that's correcting the other |
| `first_name`, `last_name` | | |
| `lead_utm_source/medium/campaign/content/term` | text | first-touch UTMs |
| `source_form` | text | which funnel/form this lead entered through |
| `budget_band` | text | |
| `qualified`, `premium` | boolean | computed from `budget_band` vs. configured thresholds |
| `close_lead_id` (or equivalent CRM id) | text | |
| `landed_at`, `submitted_at` | timestamptz | partial vs. full form submit |
| `associated_lead_id` | uuid (fk → leads) | related-lead linkage (see requirements.md §Data Model) |
| `lead_campaign_id` | text | stable ad-platform campaign id, captured as a plain query param, separate from any UTM field |
| `ads_attribution_override` | boolean default false | manual "count this as ads, even though it looks organic" flag — never used for per-ad breakdown, only blended/aggregate ROAS |
| `raw_typeform_answers` (or equivalent) | jsonb | catch-all for every form answer verbatim, so an unrecognized/new question isn't silently dropped |
| `created_at`, `updated_at` | | |

**Critical:** when a partial becomes a full submission, UPDATE the same row (match on email or phone), don't insert. Match phone on the normalized national significant number, not exact string.

#### `lead_touchpoints`

Append-only journey log — separate from the mutable `leads` row.

| Column | Type | Notes |
|---|---|---|
| `id` | | |
| `lead_id` | fk → leads | |
| `source` | text check(form/booking/webinar/etc.) | |
| `source_form`, `form_id`, `external_id` | | |
| `occurred_at` | timestamptz | |
| `utm_source/medium/campaign/content/term` | | snapshot at the time of this touch |
| `raw_answers` | jsonb | |
| unique | `(source, external_id)` | |

Every touch gets its own permanent row here, in addition to updating the current-state `leads` row. This is what powers a lead's full journey timeline (see Calendar tab) and protects attribution history from a bug in the current-state overwrite logic.

#### `bookings`

| Column | Type | Notes |
|---|---|---|
| `id` | | |
| `lead_id` | fk → leads, not null | |
| `calendly_event_id` (or platform equivalent) | unique | |
| `event_type` | text | booking-platform event type slug — see §7 for classification |
| `booked_at`, `scheduled_for` | timestamptz | |
| `cancelled_at`, `no_show_at` | timestamptz null | |
| `cancellation_reason`, `cancelled_by` | text | |
| `closer_id`, `setter_id` | fk → team_members null | |
| `booking_utm_source/medium/campaign/content` | | captured at booking time — see requirements.md for the last-click carve-out around setter links |
| `fathom_call_id`, `fathom_recording_url`, `call_summary`, `call_objections`, `call_outcome_reason` | (if the client uses a call-recording/note platform) | optional, powers the Calendar tab's lead-profile drill-down |

**State is derived at query time** (Cancelled / No Show / Deal / Live / Upcoming), never stored — see requirements.md §Booked Call State Machine.

#### `payments`

| Column | Type | Notes |
|---|---|---|
| `id` | | |
| `lead_id` | fk → leads | matched on email/phone |
| `processor` | text check(each configured processor, plus `manual`) | |
| `processor_payment_id` | | unique with `processor` |
| `total_amount` | numeric | gross charged |
| `net_amount` | numeric | after processor fees, from the processor |
| `currency` default base currency | | |
| `paid_at` | timestamptz | |
| `closer_id`, `setter_id` | fk → team_members null | |
| `setter_role` | text default `setter` check(`setter`,`triage_setter`) | drives the commission rate — see requirements.md §Commissions |
| `paid_in_full` | boolean default false | commission-base override |
| `refunded_amount` numeric default 0, `refunded_at` | | |
| `is_low_ticket` | boolean default false | if the client runs a low-ticket order-bump offer |
| `paid_at_edited_manually` | boolean default false | check this before letting an automated sync overwrite a manually corrected paid_at |
| `customer_email/name/phone` | | denormalised for matching/display |

**On delete:** hard-delete the row and record `(processor, processor_payment_id)` in a companion `payment_exclusions` table, checked by every sync/webhook writer before it upserts — this is the reliable way to keep a manually-deleted payment from silently reappearing on the next sync. Given hard-delete-plus-exclusion is the real deletion mechanism, don't also build a parallel `hidden`-flag-plus-RLS-filter system on top of it — pick one, and make every reader/writer agree on which.

#### `deals`

| Column | Type | Notes |
|---|---|---|
| `id`, `lead_id`, `booking_id` (null) | | |
| `program`, `total_contract_value`, `currency` | | |
| `payment_plan` | jsonb `[{due_date, amount, status}, ...]` | |
| `status` | text default `on_track` check(`on_track`,`behind`,`completed`,`written_off`) | note: in practice this can stay `on_track` on every row if status is fully derived elsewhere for display — decide once whether this column is authoritative or just a legacy field, don't let two different derivation paths disagree |
| `closed_at`, `closer_id` (not null), `setter_id` | | |
| `enrolment_date`, `client_expectations`, `closing_angle`, `client_source`, `payment_methods` (text[]) | | free-text/multi-select sales context fields |
| `customer_email/name/phone` | | denormalised |

#### `failed_payments`

Unchanged shape from the original scaffold: id, deal_id, lead_id, processor, attempted_amount, failure_reason, attempt_number, failed_at, status, resolved_at. Build when the account's payment-recovery volume justifies it — see requirements.md §Failed Payments.

#### `eod_reports`

id, team_member_id, role, report_date, `payload` jsonb (flexible — fields differ per role and change over time, don't hardcode columns per role), submitted_at. Unique on `(team_member_id, report_date)` — resubmission updates in place.

#### `ad_metrics`

id, `platform`, `campaign_id`, `campaign_name`, `ad_set_id`, `ad_set_name`, `ad_id`, `ad_name`, `date`, `spend`, `impressions`, `reach`, `results`, `cost_per_result`. **Real unique constraint on `(platform, ad_id, date)`** from day one — don't rely on app-level idempotency alone, a constraint is cheap insurance.

#### `financials_spend_adjustments`

id, `adjustment_date`, `amount`, `reason`, `created_at`. Read **only** by the Financials Hub query — never joined into `ad_metrics` itself, and never read by Ads Tracking, the Webinar Funnel, per-closer ROAS, or CAC anywhere else. See requirements.md §Financials Hub for why this isolation matters.

#### `youtube_metrics` (or equivalent per video platform)

id, video_id, video_title, date, views, published_at. Unique on `(video_id, date)`.

#### `webinar_attendance`

| Column | Type | Notes |
|---|---|---|
| `id`, `lead_id`, `email` (not null) | | |
| `webinar_id` (e.g. `zoom_webinar_id`) | text | identifies the recurring webinar template |
| `webinar_date` | timestamptz | disambiguates the actual scheduled occurrence — needed because the template id alone isn't enough |
| `registered_at`, `joined_at` | timestamptz | |
| `reached_[milestone]_at` | timestamptz, one per tracked duration milestone | |
| unique | `(webinar_id, email)` | |

RLS: select-only for active team members. Writes happen exclusively through the service-role webhook — there is deliberately no `authenticated`-role insert policy, so a manual backfill would need the service-role key, not a signed-in session. (There's currently no built-in CSV-import UI for this table — see requirements.md §Webinar Funnel.)

#### `split_tests` / `split_test_variants` / `split_test_assignments`

| Table | Key columns |
|---|---|
| `split_tests` | id, name, slug (unique), funnel, webinar_date, status (active/paused/complete) |
| `split_test_variants` | id, test_id, variant_key, label, destination_url, weight, sort_order — unique on `(test_id, variant_key)` |
| `split_test_assignments` | id, test_id, variant_key, visitor_id, assigned_at, referrer, utm_source/medium/campaign/content/term |

Keep the variant identity (`landing_variant`/`split_test_slug` on `page_views`) separate from UTM fields carrying real ad-platform IDs — don't overload `utm_content`/`utm_term` for both purposes, they need to vary independently.

#### `closer_monthly_goals` / `closer_personal_goals` / `closer_habit_ticks` / `closer_work_schedule`

Powers the My Dashboard / goal-pacing tab — a real, fully-built feature, not a stub. Build it if the client's sales team wants personal pacing; skip it if not, but if you build it, build the whole set together (they're tightly coupled):

| Table | Key columns | RLS shape |
|---|---|---|
| `closer_monthly_goals` | team_member_id, month (first-of-month), cash_goal, close_rate_goal, show_rate_goal — unique on `(team_member_id, month)` | self-write, privileged read-only |
| `closer_personal_goals` | team_member_id, month, slot (1–3), label | self-only, no manager/admin read — these are private |
| `closer_habit_ticks` | composite pk `(team_member_id, month, slot, tick_date)` | row existence = done |
| `closer_work_schedule` | team_member_id (pk), working_days (smallint[], ISO weekdays) | readable by any active team member (needed to compute someone else's scheduled-day count for a team roster view), self-write + admin-write |

#### `client_settings`

Per-client overrides, key/value jsonb. Common keys: `qualified_threshold`, `premium_threshold`, `is_uk` (or a more general tax-region flag), `currency`, `funnel_base_urls` (for tracking-link generators), `brand_primary_color`, `brand_secondary_color`, and a conversion rate per non-base currency the client actually receives payments in (fixed, updated manually — not live FX).

#### `webhook_logs`, `sync_state`, `payment_exclusions`

Audit trail for every inbound webhook (source, event_type, payload, processed_at, success, error); last-successful-run bookkeeping per polling source; hard-delete exclusion keys (see `payments` above).

#### `career_applications` (optional)

Only if the client runs a hiring funnel through the dashboard. id, submitted_at, role, name, email, phone, portfolio_url, message, page_url, utm fields. Public write via a no-auth, host-allowlisted endpoint — same pattern as the page-view beacon.

#### `onboarding_responses` (optional)

Only if the client has a distinct post-close onboarding survey, separate from the lead-capture form. id, lead_id, deal_id, email, name, form_id, response_id, submitted_at, `answers` jsonb (generic — don't assume a finalized question set), created_at. Best-effort matched to a lead/deal by email; never blocked from saving just because nothing matched.

### Row-level security (RLS)

Enable RLS by default. Standard policy: only auth'd users from `team_members` can SELECT; privileged roles (or per-tab permission) required for INSERT/UPDATE/DELETE on most tables.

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

Tab-gated tables check `tab_permissions`:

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

**A table that supports hard-delete-plus-exclusion (like `payments`, see above) doesn't need row-level filtering for "this row shouldn't be visible" — deleted means gone.** Don't layer a `hidden`-flag RLS filter on top of an exclusion-table delete mechanism; pick one deletion model per table and be consistent, or you'll end up with two disagreeing sources of truth for "is this row really there."

Private tables (like `closer_personal_goals`/`closer_habit_ticks`) should have **no** manager/admin read policy at all — don't rely on the frontend simply not rendering the data for non-self viewers, enforce it at the RLS layer.

---

## 6. Authentication + role-based permissions

### Supabase Auth setup

Magic-link email auth (no password) — least friction for a non-technical sales team, and it also removes an entire class of "forgot password" support requests.

### Auth-to-team-member linking — build the self-heal step from day one

A `team_members` row can be created before OR after the corresponding Supabase auth user exists (an admin adds someone by email before they've ever logged in; or they sign up and get linked later). Handle both orderings:
1. A trigger on `auth.users` insert/confirm that links to a matching `team_members.email`, if one exists.
2. A callable "link me" RPC the app invokes on login when no link is found yet, matching the newly-authenticated email against an unlinked `team_members` row.

Skipping this and assuming one ordering is a real, recurring source of "I can't log in" support tickets.

### Role hierarchy

| Role | Default tab access | Can edit team |
|---|---|---|
| `admin` | All tabs (bypasses tab_permissions entirely) | Yes, any role |
| `manager` | Broad, minus Settings' raw config section | Roles below manager only, never admin/manager rows |
| `sales_team` / `closer` / `phone_setter` / `dm_setter` | Role-relevant tabs + own EOD form + own profile + My Dashboard | No |

Enforce, both client- and server-side: no self-demotion/self-promotion; a manager can't touch an admin or another manager's row.

### Implementation pattern

Build a `useUser()` hook returning the current `team_members` row + its `tab_permissions` map, plus a companion `useRealUser()` that always returns the true authenticated identity regardless of any "View As" impersonation state (see §11) — most components should call `useUser()`, but the impersonation banner, the "who can impersonate whom" check, and any audit-context logging should call `useRealUser()`.

```tsx
// src/hooks/useUser.ts
export function useUser() {
  const { targetId } = useImpersonation();
  const { data, isLoading } = useQuery({
    queryKey: ["currentUser", targetId],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      const { data: member } = await supabase
        .from("team_members")
        .select("*, tab_permissions(*)")
        .eq("auth_user_id", user.id)
        .single();
      // If impersonating and the real user is privileged, swap to the target's own row.
      if (targetId && (member?.role === "admin" || member?.role === "manager")) {
        const { data: target } = await supabase
          .from("team_members")
          .select("*, tab_permissions(*)")
          .eq("id", targetId)
          .single();
        return target ?? member;
      }
      return member;
    },
  });
  return { user: data, isLoading };
}

export function hasTabAccess(user: TeamMember | null, tab: TabKey) {
  if (!user) return false;
  if (user.role === "admin") return true;
  return user.tab_permissions.some((p) => p.tab_key === tab && p.granted);
}

// src/components/RequireAccess.tsx
export function RequireAccess({ tab, children }: Props) {
  const { user, isLoading } = useUser();
  if (isLoading) return <Spinner />;
  if (!user) return <Navigate to="/login" />;
  if (tab && !hasTabAccess(user, tab)) return <Navigate to="/no-access" />;
  return <>{children}</>;
}
```

**Wrap every route** in `<RequireAccess tab="...">` — this is the single enforcement point for tab gating in the frontend. (RLS is still the real security boundary; `RequireAccess` is UX, not the security control.)

### Team Members management UI

Three sub-tabs (All Users / Sales Team / Pending Invites). Each row: edit role, edit tab permissions, deactivate, delete. Tab-permission modal lists every gated tab grouped by nav section; admin rows show the toggles as visibly disabled/informational, since admins bypass gates regardless.

---

## 7. Data ingestion — webhook endpoints (the primary path)

Build each as a Supabase Edge Function (HTTP-triggered). This is where most of the real ingestion logic lives — treat these as first-class, not as an afterthought to the polling jobs in §8.

### Pattern

```typescript
// supabase/functions/booking-webhook/index.ts
import { createClient } from "@supabase/supabase-js";

Deno.serve(async (req) => {
  // 1. Verify signature (see the table below — method varies by provider)
  const signature = req.headers.get("provider-signature-header");
  const body = await req.text();
  if (!verifySignature(signature, body, Deno.env.get("PROVIDER_SECRET")!)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const supabase = createClient(/*...*/);
  const payload = JSON.parse(body);

  // 2. Always log to webhook_logs (audit trail)
  await supabase.from("webhook_logs").insert({
    source: "booking_platform",
    event_type: payload.event,
    payload,
  });

  // 3. Extract + upsert (idempotent on the provider's own event id)
  const booking = extractBookingFields(payload);
  await supabase.from("bookings").upsert(booking, { onConflict: "calendly_event_id" });

  // Return 200 even on internal errors where the provider will retry — log
  // the failure instead of letting a retry storm hammer the endpoint.
  return new Response("OK");
});
```

### Required endpoints

| Endpoint | Source | Writes to | Idempotency key |
|---|---|---|---|
| Booking webhook | Booking platform (bookings, cancellations, no-shows) | `bookings` (upsert), `lead_touchpoints`, `leads` (update) | provider event id |
| Card processor webhook | Stripe-style | `payments` (upsert) | `(processor, processor_payment_id)` |
| Alt processor webhook | Whop-style | `payments` (upsert) | `(processor, processor_payment_id)` |
| Lead form webhook | Lead-capture form (organic + paid variants) | `leads` (upsert), `lead_touchpoints`, raw response log table | email or phone; `(form_id, response_id)` for the raw log |
| Deal form webhook | Closer-submitted deal form | `deals` (insert), `leads` (upsert-match) | phone-normalized/email match; create the lead if truly no match — don't drop a real deal over a matching miss |
| EOD form webhook | Per-role EOD form | `eod_reports` (insert) | `(team_member_id, report_date)` |
| Webinar milestone webhook | Webinar platform, via an automation relay | `webinar_attendance` (upsert), `leads` (find-or-create on `registered`) | `(webinar_id, email)` |
| Low-ticket purchase webhook (optional) | Order-bump/OTO checkout, relayed by the automation layer regardless of actual processor | `payments` (`processor: manual`, `is_low_ticket: true`) | dedup window (e.g. 10 min) on `(lead, amount, currency)` — a purchase can legitimately arrive through more than one relay path |
| Post-close onboarding form webhook (optional) | Separate from the lead-capture form | `onboarding_responses` | `(form_id, response_id)` |
| Page-view / split-test beacon | Landing page JS | `page_views` | none — pure event log |
| Career application webhook (optional) | Careers landing page | `career_applications` | none |

### Booking classification inside the webhook

This is the single most important piece of logic in the whole ingestion layer — see requirements.md §Booking Classification for the full rationale. Implement it as: try matching the event type's stable ID against known config first; if that doesn't match, fall back to matching the event type's own **display name** against a naming convention (e.g. a suffix like `(IG)`/`(PS)`/`(WB)`). Log which path matched — you will need this for debugging when a booking-platform event type gets silently regenerated.

**Attribution carve-out:** when the booking came through a setter's own dedicated link, don't let that link's UTM overwrite the lead's already-known attribution — inherit the lead's existing attribution instead. Only apply a booking's own UTM as last-click attribution when the booking wasn't made through a setter's dedicated link.

**Lead policy varies by event type:** some event types (e.g. an IG-DM-sourced booking type) should create a lead if none matches; others should be match-only (drop the booking, log it, don't silently fabricate a lead) since `bookings.lead_id` should be not-null and a booking with no real lead behind it corrupts every rollup downstream.

### Webhook security

| Provider pattern | Verification method |
|---|---|
| HMAC-signing providers (booking platform, card processor, lead-capture form) | HMAC-SHA256 over `${timestamp}.${body}` (or provider's documented format), with a replay-tolerance window (e.g. 300s) and a constant-time compare |
| Shared-secret providers (some alt payment processors) | A literal shared-secret string in a custom header — **don't assume every provider signs with HMAC**, check what each one actually supports before building |
| Your own forms / internal automation relays | A custom secret header you generate and configure on both ends |
| Public no-auth endpoints (page-view beacon, career applications) | Host allowlist instead of a secret — reject (or soft-reject with 200, so the beacon script never surfaces an error to a visitor) requests from unexpected origins |

Store webhook secrets as Supabase Edge Function secrets, never in code. If a provider only returns its signing secret once (some do, at subscription-creation time), capture and store it immediately — you won't get a second look.

On signature-verification failure, log the failing headers (redacting anything like `authorization`/`cookie`) and a body preview to `webhook_logs` — you will need this to debug a real mismatch, and "it just returns 401" gives you nothing to work with when a provider's format doesn't match your assumption.

### Test-data filtering

Every lead-creating webhook should filter out the team's own test email addresses before writing anything — maintain a small allowlist/blocklist and check it consistently across every webhook that can create a lead, not just one of them.

---

## 8. Data ingestion — scheduled polling jobs

Reserve these for sources genuinely covered in §2's polling column: ad platforms, video-stats platforms, CRM call activity, financing/instalment-style processors with no webhook support. Build as a Supabase Edge Function registered on a `pg_cron` schedule via `pg_net`.

### Pattern

```typescript
// supabase/functions/ad-spend-sync/index.ts
import { createClient } from "@supabase/supabase-js";

Deno.serve(async (req) => {
  const supabase = createClient(/*...*/);
  const adToken = Deno.env.get("META_ACCESS_TOKEN")!;

  // Pull a rolling window (e.g. last 7 days), not just "since last run" —
  // ad platforms keep revising attribution after the fact, so a narrow
  // incremental pull will miss those revisions.
  const events = await fetch(
    `https://graph.facebook.com/v21.0/act_.../insights?date_preset=last_7d`,
    { headers: { Authorization: `Bearer ${adToken}` } }
  ).then((r) => r.json());

  for (const row of events.data) {
    await supabase.from("ad_metrics").upsert(mapRow(row), {
      onConflict: "platform,ad_id,date",
    });
  }

  return new Response(JSON.stringify({ count: events.data.length }));
});
```

### Registering the cron

```sql
-- Idempotent registration: unschedule-then-recreate by name, so re-running
-- the migration never produces duplicate jobs.
select cron.unschedule('ad-spend-sync') where exists (
  select 1 from cron.job where jobname = 'ad-spend-sync'
);
select cron.schedule(
  'ad-spend-sync',
  '0 6 * * *',  -- daily, 06:00 UTC
  $$ select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/ad-spend-sync',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'))
  ) $$
);
```

### Suggested cadences

| Job | Source | Cadence | Notes |
|---|---|---|---|
| Financing/instalment processor sync | e.g. PayItMonthly-style partner | every 5 min | Iterate all agreements, oldest-first if no sort param exists; make it idempotent so a full re-walk is cheap |
| Ad spend sync | Meta / Google Ads | daily, rolling 7-day window | Also expose as an on-demand "sync now" button using the same code path |
| Video stats sync | Video platform (e.g. YouTube) | daily | View-count snapshot per video |
| CRM call-activity sync | e.g. Close | daily, plus on-demand button | Schedule it to run **after** any daily reporting job that reads from it, so the report sees fresh data — order matters if multiple crons chain together |
| Daily/weekly digest | Internal — reads your own already-ingested tables | daily or weekly | Not really "ingestion," but depends on ingestion having already run — schedule it last in the chain |

**Order dependencies matter.** If a daily report or digest job reads from a CRM-sync table, schedule the CRM sync earlier in the day and have the report job optionally trigger a synchronous pre-sync of its own (short timeout, non-fatal on failure) so it isn't purely at the mercy of cron-ordering luck.

### Idempotency + error handling

Same rules as webhooks: upsert on a unique key (`platform+ad_id+date`, `video_id+date`, external call-activity id), never insert blindly. Wrap each external API call in try/catch; log failures to `webhook_logs` or a dedicated sync-log table; don't let one bad record crash the whole run.

### Backfill capability

Every sync function should accept an optional `since`/window parameter, but the actual historical backfill for a brand-new client is usually a **separate one-off script**, not the daily function itself run repeatedly — see §9.

### Dead code hygiene

If you scaffold a polling job for a source that later turns out to have a good-enough webhook, **delete the polling job** (or clearly mark it unused and never register its cron) rather than leaving it half-built with its actual writes commented out. Scaffolding that looks live but isn't wired to anything is actively misleading to whoever reads the codebase next.

---

## 9. Onboarding scripts — backfill, import, provisioning

Beyond the live ingestion functions in §7–8, a new client onboarding typically needs a handful of one-time Node scripts, run manually against the client's Supabase project with the service-role key (not through the edge functions). Build these once as reusable templates; they get re-run per client.

### Per-source backfill scripts

One per external system that has a live sync/webhook, mirroring that live path's own field-mapping and matching logic (don't let the backfill drift from what the live webhook actually does — copy its logic, don't reinvent it):
- Booking platform — full historical sync; chunk if the API times out on long ranges
- Card / alt processor — full charge/payment history
- Financing/instalment processor — same logic as its daily poll, run once for full history
- Ad platform — chunked into ~30-day windows if the API can't handle a long single range
- Video platform — one-time or repeatable view-count snapshot seed
- Lead form — full historical pull via the API for completed responses

Shared helpers worth centralizing (a small internal `_lib` module): a lead-matching function (email → phone → exact-name-match cascade, cached within a run), an upsert-payment helper that converts non-base-currency amounts at write time using the client's configured rates, and a summary printer. On update, never clobber a manually-set `lead_id`/`closer_id`/`setter_id`; for a brand-new payment on a lead with prior history, auto-inherit that lead's most recent closer/setter attribution so a repeat customer's second payment doesn't need manual re-attribution.

### CSV import scripts — when the API genuinely can't give you what you need

Two real scenarios where a script needs a locally-exported CSV instead of talking to the API:

1. **Partial form submissions with contact info.** Most form platforms' Responses API only returns completed responses or fully-anonymous abandons — never a partial submission that captured a name/email/phone before the visitor left. If you need those "warm" partial leads for a new client's historical data, the CSV export (not the API) is often the only source that includes them.
2. **Pre-dashboard historical deals.** If deals were being tracked in a spreadsheet before the dashboard existed, write a one-time import script that reads that export, auto-creates placeholder leads for anyone not already in the system (tagged with a distinguishing `source_form` value like `deal_form_backfill`, not silently merged into real intake), and auto-creates inactive placeholder team-member rows for any closer/setter name in the export who isn't on the current roster — don't block the import on a clean roster match. Dedup on a natural composite key (e.g. customer email + close date + contract value) so the script is safe to re-run.

### Repair/audit scripts

Worth having as reusable templates, run occasionally rather than as part of onboarding: a script that re-derives `closer_id`/`setter_id` on bookings that are missing one (re-fetching from the booking platform / re-matching UTM), and propagates a lead's most recent closer/setter attribution onto that lead's payment rows where it's missing.

### Team + auth seeding

A script that idempotently creates the client's initial team roster: for each person, create a Supabase Auth user (magic-link, no password required), upsert their `team_members` row, and seed their default `tab_permissions` from a role-defaults map. **Keep the actual roster data out of the reusable script** — pass it as a config/data file per client rather than hardcoding names into the script itself, so the same script works unmodified for the next client.

### Webhook registration scripts

One per provider, run once when standing up a new client's integrations: find and remove any existing webhook subscription pointing at the same function URL (safe to re-run), create a fresh signing secret where the provider allows a client-supplied one (capture what the provider returns when it doesn't), register the subscription against the deployed function URL, and push the secret into the project's Edge Function secrets (via the Supabase CLI, with a manual fallback command printed if the CLI call fails).

### Form-platform integration script (e.g. Google Forms + Apps Script)

If a client's deal form or EOD form lives in a spreadsheet-backed form platform rather than a modern webhook-native one, a small Apps Script deployed on the sheet can fan out each submission to multiple destinations: build it as a config map keyed by sheet/tab name, each entry defining a column-to-field mapping and a list of destination webhooks (each with its own headers and an optional payload-reshaping function). This lets you add the dashboard's webhook as an "extra" destination alongside any pre-existing automation without touching the pre-existing one. Add a short delay before reading the just-submitted row if the platform's write-then-trigger timing isn't guaranteed to be synchronous.

**Never commit a script with a live secret or project URL hardcoded in it** — even for an internal tooling script. Use environment/config injection, the same as everywhere else in the codebase.

---

## 10. Building the dashboard tabs

For each tab, follow the same pattern:
1. Define a SQL RPC function (or, for simpler CRUD tabs, a direct table query with joins) in Supabase that returns the metrics for the tab
2. Build a React Query hook that calls it
3. Render with shadcn components (cards, tables, charts via Recharts)

Detailed per-tab specs in [`requirements.md`](requirements.md). A few build notes worth calling out beyond the individual tab specs:

### Shared components, not per-tab duplication

DM Setters and Phone Setters should render the **same** setter-dashboard component, parameterized by role. Build the shared KPI set, medal-ranked scoreboard, and daily chart once. Don't hand-roll two near-identical tab implementations — every metric fix or UI tweak would then need to happen twice, and they will drift.

### Overview

The hardest tab because it pulls from every data source — build it early anyway (not last), since most other tabs' filter/date-range/RPC patterns are established here and reused everywhere else.

```sql
CREATE OR REPLACE FUNCTION get_overview_counts(
  p_since timestamptz, p_until timestamptz,
  p_closer_id uuid default null, p_setter_id uuid default null,
  p_lead_source text default null, p_traffic text default null
) RETURNS TABLE (
  leads bigint, qualified_leads bigint, premium_leads bigint,
  calls_completed bigint, live_calls bigint, no_shows bigint, cancelled bigint,
  upcoming bigint, deals bigint, booked bigint,
  cash_gross numeric, cash_after_fees numeric, cash_after_vat numeric
) LANGUAGE sql STABLE AS $$
  WITH state_resolved AS (
    SELECT
      b.id AS booking_id, b.lead_id,
      CASE
        WHEN b.cancelled_at IS NOT NULL THEN 'cancelled'
        WHEN b.no_show_at IS NOT NULL THEN 'no_show'
        WHEN d.id IS NOT NULL THEN 'deal'
        WHEN b.scheduled_for < now() THEN 'live'
        ELSE 'upcoming'
      END AS state,
      b.closer_id, b.setter_id
    FROM bookings b
    LEFT JOIN deals d ON d.booking_id = b.id
    WHERE b.booked_at BETWEEN p_since AND p_until
      AND (p_closer_id IS NULL OR b.closer_id = p_closer_id)
      AND (p_setter_id IS NULL OR b.setter_id = p_setter_id)
  )
  SELECT
    -- leads/cash/deals CTEs, all filtered by the SAME is_paid_traffic()-style
    -- ads/organic classification used everywhere else in the schema —
    -- letting the bookings CTE and the cash/leads CTEs disagree on that
    -- classification is a real bug class, keep them on one shared function.
    ...
  FROM state_resolved;
$$;
```

Every CTE inside a multi-source RPC (leads, bookings, cash, deals) must use the **same** shared ads-vs-organic classification helper — don't let one CTE inline its own copy of the logic. They will eventually disagree, and the resulting mismatch (e.g. Overview's "cash from ads" not reconciling with its own "booked calls from ads") is hard to spot until someone notices the totals don't add up.

### Booking classification and attribution — see §7

The RPC layer should trust `bookings.event_type` for what it reliably signals (direction: setter-called-out vs. self-booked) but scope *funnel* membership by the lead's `source_form`, not by forcing every funnel through a dedicated event type — see requirements.md §Booking Classification for why.

### Ads Tracking

Three-tier attribution priority inside the RPC: exact stable-ID match first, name-match (hard-filtered by a stable campaign ID when present) second, nearest-flight-window tie-break last. Pre-aggregate to one row per ad rather than joining day-by-day when the ranges get large — a naive per-day join is a real timeout risk once there's enough history.

Expose **two** ROAS numbers from two different queries, not one: a loose "blended" headline figure (any UTM-campaign match plus manually-attributed leads, against total period spend) and a strict per-ad "attributed" figure (exact ad match, within-period signup only). Don't try to make one number serve both purposes — they answer different questions and will look "wrong" to someone expecting the other one if conflated.

### Commissions

```typescript
function calculateCommissionBase(payment: Payment, isUK: boolean): number {
  const net = payment.total_amount - payment.refunded_amount;
  if (payment.paid_in_full) return toBaseCurrency(net, payment.currency); // no VAT/fee netting at all
  const base = payment.processor === "instalment_partner" ? payment.net_amount : net;
  const converted = toBaseCurrency(base, payment.currency);
  return isUK ? converted / 1.2 : converted;
}

function calculateCommissionRate(payment: Payment, role: Role): number {
  if (role === "closer") return 0.10;
  if (role === "phone_setter" && payment.setter_role === "triage_setter") return 0.03;
  return 0.05; // setter (booked it themselves) or dm_setter
}
```

**Manager-override commissions are a separate function**, not a parameterization of the per-payment commission function above — they're a pool roll-up (a % of a whole group's combined cash), not an individual attribution. Always compute on the net-of-fees-and-tax basis, regardless of any individual payment's `paid_in_full` flag. Gate access with an explicit allow-list check **inside the function itself**, not just a tab-permissions row — see requirements.md §Commissions "Management" sub-tab for why a role check alone isn't sufficient here.

### My Dashboard / goal pacing

The pacing RPC must accept an explicit target-person parameter (not resolve the caller purely from `auth.uid()` inside the function), and authorize that parameter server-side (self, or a privileged caller). This is what makes "View As" impersonation work correctly for this tab — see §11.

### Financials Hub

Sum `financials_spend_adjustments` into the ad-spend line **only inside this RPC** — never write adjustments back into `ad_metrics` itself, and never read the adjustments table from any other tab's query.

### Trends

Gate this RPC to admin/manager server-side (raise an exception for anyone else calling it directly, don't rely solely on the frontend hiding the tab) — it surfaces qualification/diagnostic data, not a number closers need day to day.

---

## 11. Cross-cutting features

### Filters (multi-stack)

Every dashboard tab has a filter bar at the top. Filter state lives in URL search params so links are shareable.

```tsx
const [searchParams, setSearchParams] = useSearchParams();
const filters = {
  closer: searchParams.get("closer"),
  setter: searchParams.get("setter"),
  source: searchParams.get("source"),
  funnel: searchParams.get("funnel"),
  budget: searchParams.get("budget"),
};
const { data } = useOverviewMetrics(filters);
```

### Shared date-range context

A single date-range provider at the app-shell level, shared across every tab for the session — not a per-tab local state. Presets (All time / Today / Yesterday / Last 7/30/90 days / This month / Last month / This year) plus a custom two-month calendar picker. Be careful with the inclusive/exclusive boundary convention (e.g. `since` inclusive, `until` exclusive-next-day-midnight) and document it once, in the picker component, rather than letting every RPC caller guess.

A tab that needs to override the date range entirely (e.g. Webinar Funnel's session-mode picker) should hide the shared date controls while its own selector is active, not show both at once in a way that implies they compose.

### "View As" impersonation

Store the impersonation target client-side, scoped to the browser tab (survives a refresh, doesn't leak across tabs or persist indefinitely — sessionStorage is the right lifetime). Keep `useUser()` (the effective, possibly-impersonated identity — nearly every component should call this) and `useRealUser()` (the true authenticated identity — only the impersonation banner, the "who can impersonate whom" check, and audit logging should call this) as two separate hooks. Access rule: admins can impersonate anyone; managers only roles below manager.

**The one thing this pattern doesn't solve for free:** any RPC that resolves identity server-side from the session token (`auth.uid()`) rather than an explicit parameter will still see the real admin's session underneath an impersonated view. Every such RPC needs an explicit target-person parameter, authorized server-side against the real caller — see the My Dashboard pacing RPC in §10 as the reference pattern.

### Cache-invalidation convention

Any mutation touching money (a new/edited/deleted payment, deal, or expense) should invalidate a consistent cluster of query keys together — payments, financials, commissions, closer/setter rollups, overview counts, and any ads-attribution queries if the mutation touched attribution. Decide this cluster once, early, and keep every money-mutation's `onSuccess` invalidating the same set — a dashboard number that goes stale after an edit because one mutation forgot one query key is a recurring, hard-to-notice bug class.

### Manually-triggerable sync buttons

For every scheduled polling job (§8), also expose an on-demand "sync now" button in the relevant tab, calling the exact same Edge Function the cron calls. This gives the team a fast path for "I need this number right now" without needing you to trigger a backfill manually.

### AI Weekly/Daily Update

Cron job → query the same RPCs/views the dashboard itself uses (don't build a second, parallel query path just for the digest) → call an LLM API with a structured prompt → produce a markdown/formatted digest. If the client uses a call-recording/note platform, optionally cross-reference it to flag shown-but-unrecorded calls and generate a short coaching note on why a call didn't close, from its summary/transcript. Where the digest goes (a chat channel, email, in-dashboard) is a downstream/automation-layer concern — the dashboard's job is to produce the content and, if useful, store it.

### Tracking-link generators

Standard pattern for any organic content channel (video platform is the reference case): pick from a dropdown of already-synced content items (not a free-text title field — this guarantees the generated link's campaign value exactly matches what the daily stats sync will report against), generate a UTM-tagged URL, copy-to-clipboard.

---

## 12. VAT, currency, and commission math

### VAT / regional tax

Read a per-client tax-region flag (e.g. `is_uk`). If set:
- Net-of-tax = net-of-fees ÷ 1.2 — applied on Overview, Financials Hub, and every commission calculation
- **Individual** per-payment commissions skip this division entirely when `paid_in_full` is set (full gross, no netting at all)
- **Manager-override** commissions apply the ÷1.2 (and fee-netting) unconditionally, even on a paid-in-full payment — the paid-in-full exception is deliberately individual-commission-only and must not leak into the manager-override calculation

If no tax region applies: no division anywhere.

### Currency

Read the client's base currency from `client_settings` (default whatever the client's home market is). Format with `Intl.NumberFormat`:

```typescript
const formatter = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: clientBaseCurrency,
});
formatter.format(amount);
```

Convert any non-base-currency payment into the base currency **at write time** (in the ingestion function/backfill script), using fixed rates stored in `client_settings` — not live FX. This is a deliberate simplification; revisit only if a client does significant multi-currency volume.

### Commission base — full matrix

See requirements.md §Commissions for the full table. The one rule most likely to get missed in a first implementation: **`paid_in_full` overrides everything else** — skip both the fee-netting AND the tax division, regardless of processor. Every other rule (processor-specific netting, tax division) only applies when `paid_in_full` is false.

---

## 13. Performance: security definer vs. RLS on hot-path RPCs

For most tables, `security invoker` RPCs (which re-evaluate RLS per row) are fine. But once an RPC joins several large tables with RLS-checking subqueries evaluated per row (a tab-permission check, an active-team-member check, etc. re-run for every joined row), that per-row overhead can blow a reasonable statement timeout — this genuinely happened on the reference build for several of the busiest RPCs (ads tracking, webinar metrics, goal-state, split-test results).

**Fix pattern:** convert the specific RPC to `security definer`, and replace the per-row RLS re-evaluation with a **single up-front authorization check** inside the function body:

```sql
CREATE OR REPLACE FUNCTION get_ads_tracking(p_since timestamptz, p_until timestamptz, p_funnel text default null)
RETURNS TABLE (...) LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (is_active_team_member() OR auth.role() = 'service_role') THEN
    RAISE EXCEPTION 'not authorized';
  END IF;
  RETURN QUERY SELECT ...; -- the actual aggregation, now running without per-row RLS overhead
END;
$$;
```

**Do this deliberately, not by default.** `security definer` bypasses RLS entirely inside the function, so the in-body check is now the *only* gate — don't skip it. These functions are exposed to `anon`/`authenticated` PostgREST roles by default (Supabase's standard exposure), so an RPC converted to `security definer` with no in-body check is a real data leak, not a performance win. Keep a short list, in code comments or a README, of which RPCs are `security definer` and why, so a future migration doesn't accidentally drop the in-body check while "cleaning up."

Leave less frequently-hit or narrowly-scoped RPCs (e.g. the Trends query, which is already gated to admin/manager and doesn't need to run under load) as `security invoker` with a simple in-body role check instead — you don't need to convert everything, only the genuinely hot paths.

---

## 14. Testing the build

### Unit tests (Vitest)

Cover:
- Commission calculations (every processor + region + `paid_in_full` combo, plus the triage-rate case)
- Tax calculations
- Date math (live-call detection, days behind, monthly pacing, the goal-pacing formula)
- Status derivation (Client CRM on-track/behind/completed)
- The ads-vs-organic allowlist classification (add a test per known organic tag, plus a "new/unknown medium defaults to paid" case — this is the exact class of bug that's bitten the reference build before)

### Integration tests (Vitest + Supabase test client)

Cover:
- Lead matching (partial → full form submission updates the same record, not a duplicate)
- Booking creation + state derivation, including the event-type-name-matching fallback
- Payment matching to lead, including the phone-normalization fallback
- The setter-link attribution carve-out (a setter-booked call shouldn't overwrite a lead's existing attribution)

### E2E tests (Playwright)

Cover the funnel walkthrough for each funnel the client actually runs:

```typescript
test("paid ad → premium lead → booking, end-to-end", async ({ page }) => {
  await page.goto("https://test.client.com/paid?utm_source=meta&utm_campaign=test");
  await page.click("text=Get Started");
  await page.fill('[data-testid="budget"]', "10k+");
  // ... complete the form
  await expect(page).toHaveURL(/post-booking-premium/);
  // Verify: pixel fired on the premium threshold, lead row created with
  // correct UTMs + campaign id, dashboard shows the lead with correct
  // attribution.
  //
  // (Chat/notification-side automation is tested separately as part of
  //  the automation layer's own QA — not in this dashboard's test suite.)
});
```

Run a walkthrough for every funnel variant before going live.

---

## 15. Deployment to Vercel

### One-time setup (per client)

```bash
git remote add origin git@github.com:dudley-rgb/<client-slug>-dashboard.git
git push -u origin main

# Vercel UI → New Project → Import Git Repository → pick the repo
# Set env vars: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
# Configure custom domain
```

### Continuous deployment

Pushes to `main` deploy to production. PRs deploy preview URLs.

### Production verification

After every deploy: log in as admin → verify every tab loads (including the ones gated behind manager-override / privileged-only access, logged in as that specific person) → trigger a test webhook for each source → verify the Supabase write → check function logs for errors.

---

## 16. Per-client onboarding (after template is built)

| ✅ | Step |
|---|---|
| ☐ | Provision new Supabase project for the client |
| ☐ | Copy template repo |
| ☐ | Run migrations against the new project |
| ☐ | Configure `client_settings`: currency, tax-region flag, funnel base URLs, brand colors, threshold overrides if any |
| ☐ | Add API keys to `Clients OS/<client>/.env` AND to Supabase Edge Function secrets |
| ☐ | Run the per-provider webhook-registration scripts (§9) |
| ☐ | Register the scheduled polling jobs actually needed for this client's stack (§8) — don't register a poll for a source the client doesn't use |
| ☐ | (Out of dashboard scope — done separately) Wire chat/contract/email automation workflows in the automation layer |
| ☐ | Backfill historical data with the per-source scripts (§9), including the CSV-based partial-lead and pre-dashboard-deal imports if the client has that history |
| ☐ | Seed the initial team roster + auth users + default tab permissions |
| ☐ | Decide, per client: does this build need My Dashboard/goal pacing? Split Tests? A separate Onboarding-portal mirror? Failed Payments day one, or deferred? Build only what's needed — see requirements.md §Build Order |
| ☐ | If a manager-override commission arrangement exists for this client, wire the allow-list check with this client's specific privileged person(s) |
| ☐ | Vercel deploy + custom domain config |
| ☐ | Run the Playwright smoke test for each funnel |
| ☐ | Sign off "ready to go live" |

---

## 17. Ongoing maintenance

### Daily checks

- Vercel deploy status
- Edge Function logs — any failures?
- `webhook_logs` — any rows with `success=false` in the last 24h?

### Weekly checks

- Reconciliation: spot-check a few payments against the processor's own dashboard
- Permissions audit: any new team members need their tab access set?
- Dashboard performance: any RPC creeping toward the statement timeout? Consider the `security definer` pattern in §13 before you consider denormalizing.

### When something breaks

1. Check `webhook_logs` for the failing event
2. Check Edge Function logs
3. Check Vercel function logs
4. Check the source system's own dashboard to confirm the event actually happened
5. If a webhook missed an event, re-run the relevant backfill script (§9) with an appropriate date range rather than trying to hand-patch the row

### When the spec changes

`requirements.md` is the source of truth. When it updates:
1. Update affected RPCs/migrations
2. Update affected components
3. Update tests
4. Deploy
5. Update this BUILD_SOP.md if the build pattern changed — and if a section of this doc no longer matches what a real client build actually needed, fix it here too. This doc drifted badly out of date once already; don't let it happen again.

---

## Appendix A — Common pitfalls

| Pitfall | Avoidance |
|---|---|
| Lead duplication when a partial form submission becomes a full one | Always upsert on email/phone, never insert |
| Live call counted twice as both Live and Deal | Resolve state in a single CASE expression — order matters: cancelled > no_show > deal > live > upcoming |
| Show rate dragged down by future/upcoming calls | Denominator is `live + no_shows`, not `booked − cancelled` |
| Commission paid on the wrong base | `paid_in_full` overrides everything (full gross, no netting); otherwise processor-specific net rules apply; triage-rate only exists for phone setters, never DM setters |
| Tax calculated on gross instead of net | Order is: Gross → minus fees → ÷1.2 |
| A booking's own UTM silently overwrites a lead's real attribution | Apply the setter-dedicated-link carve-out — inherit the lead's existing attribution instead |
| New ad-targeting naming convention silently classified as organic | Use an allowlist of known-organic tags, default everything else to paid |
| Booking-platform event type silently regenerated, breaking ID-based matching | Build the display-name-matching fallback from day one, don't add it after the first incident |
| A manual reclassification of ad spend ripples into every other tab | Keep any manual spend adjustment in its own table, read only by the one report that needs it |
| A `security definer` RPC exposed with no in-body auth check | Never convert to `security definer` without adding the up-front check in the same change — it's a data leak, not just a perf fix |
| Sync job runs twice and double-counts | Always upsert with a real unique-constraint key, not just app-level "check first" logic |
| Dead polling-job scaffolding left in the repo, looking live | If you're not registering the cron, delete the function or clearly mark it unused |
| A "View As"-impersonated closer sees the real admin's own (empty) goal state | Any RPC resolving identity from the session must instead take an explicit, server-authorized target parameter |

## Appendix B — Glossary

- **Lead** — atomic person record in DB
- **Booked Call** — a booking-platform booking (one lead → many bookings possible)
- **Live Call** — a booked call that took place (Deals are a subset of Live)
- **Deal** — a closed sale, created when the Deal Form is submitted
- **Qualified Lead** — budget ≥ a configured threshold (universal default £1K)
- **Premium Lead** — budget ≥ a configured threshold (universal default £2K; pixel fires)
- **Lead UTM** — first-touch attribution captured at lead creation
- **Booking UTM** — captured at booking time, may differ from Lead UTM, with a carve-out for setter-dedicated links
- **Last Click Attribution** — closes attribute to the booking UTM, not lead UTM, except where a touch carries no UTM data (never blanks prior attribution)
- **Touchpoint ledger** — append-only log of every real-world lead touch, separate from the mutable "current state" lead record
- **Setter role: setter vs. triage** — did the setter book the call themselves (full rate), or only qualify/confirm a call the lead booked themselves (reduced rate)?
- **Paid in full** — a payment with no instalment structure to net against; commission is on full gross
- **Manager-override commission** — a pool-based commission on a whole group's collective cash, not an individual attribution; gated by an explicit allow-list, not just a role
- **VAT** — UK Value Added Tax, 20% (divide by 1.2 to remove it)
- **Triage** — a setter calling a lead who already booked, to confirm/qualify rather than originate the booking
- **Speed to Lead** — time between lead creation and first contact attempt
- **Security definer RPC** — a function that bypasses per-row RLS for performance, replacing it with a single up-front auth check inside the function body — use deliberately, only on genuinely hot paths, and never without the in-body check
