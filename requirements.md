# Per-Client Dashboard — Full Requirements

The complete spec for the per-client dashboard that gets built once as a template and cloned per client. Originally spec'd 2026-05-05 in a deep walkthrough with Dudley. **Updated 2026-08-27** against the real, live state of the first production build (Property Hussle's dashboard), after months of iteration well beyond the original scaffold. Anywhere this doc conflicts with your memory of the original spec, this version wins — it reflects what the template should actually support today.

> **Reference implementation:** the existing dashboard at `hyrbridtrader.salesdashboard.io` (Sales Dashboard IO SaaS, white-labeled) was the original visual reference. The rebuild kept the visual structure but owns the underlying logic. The first live client build has since grown far past that reference — this doc now describes the grown-up version.

---

## Architectural Decisions

### 1. Build from scratch as a per-client template

The existing Sales Dashboard IO SaaS has logic gaps (per Dudley) that can't be fixed within the SaaS. Rebuild as our own template means:
- Full control of attribution + financial logic
- Per-client Supabase isolation
- Custom features (YouTube generator, AI Weekly/Daily Update, Financials Hub, goal pacing, etc.)
- One template, cloned per client → ongoing cost = Vercel hosting only

### 2. Stack

- **Vite + React + TypeScript + shadcn/ui + Tailwind**
- **TanStack Query** for all server-state — every metrics-heavy tab calls a Postgres RPC function that does the aggregation server-side; simpler CRUD tabs query tables directly with joins
- **Supabase** (per-client project — separate from Dudley's master Scaling Offers Supabase)
- **Vercel** hosting (per-client deployment under a subdomain)

### 3. Data flow — webhook-first, polling only where webhooks can't do the job

The original spec assumed every source system needed both a webhook (for Slack-style actions) and a companion polling job (for the actual data write). In practice, the systems that offer reliable webhooks should write data **directly** from the webhook — a parallel "reconciliation" poll for the same data is dead weight that just needs maintaining. Reserve scheduled polling for the systems that genuinely need it: ones with no webhook support at all, or ones whose data is inherently a periodic snapshot rather than a discrete event.

```
External system event
    │
    ├─► System HAS a reliable, complete webhook (booking platform, payment
    │   processor, your own forms) ──► webhook writes the dashboard's data
    │   directly, in real time. No separate poll needed.
    │
    └─► System has NO usable webhook, or its data is fundamentally a
        periodic snapshot (ad spend, view counts, CRM call activity)
        ──► scheduled poll on a cron, on top of an on-demand "sync now"
            button for the same code path.
```

| Source | Pattern | Why |
|---|---|---|
| Booking platform (e.g. Calendly) | Webhook writes bookings directly | Payload is complete; no upstream truth to reconcile against |
| Card processor (e.g. Stripe) | Webhook writes payments directly | Signed, reliable, real-time |
| Alternative processor (e.g. Whop) | Webhook writes payments directly | May use a shared-secret header instead of HMAC — check what the provider actually supports, don't assume HMAC everywhere |
| Financing/instalment processor (e.g. PayItMonthly-style partner) | Scheduled polling only | Some of these platforms have **no webhook system at all** — polling every few minutes is the only option |
| Meta / Google Ads | Scheduled polling, daily, over a rolling multi-day window | Ad platforms keep revising attribution for ~72h after the fact; pulling a fixed lookback window catches those revisions. A webhook could never tell you "final" |
| Video platform stats (e.g. YouTube) | Scheduled polling, daily | View counts are a periodic snapshot, not an event stream |
| CRM (e.g. Close) | Scheduled polling, daily + on-demand sync button | Call-activity is read from the CRM's own reporting, not pushed to you |
| Lead capture form (e.g. Typeform) | Webhook writes leads directly | It's your own form — there's no upstream API to reconcile against |
| Deal Form | Webhook writes deals directly | Same |
| EOD Reports | Webhook writes eod_reports directly | Form submission IS the data |
| Webinar milestone events (registered / joined / reached-X-minutes) | Webhook, typically relayed through an automation layer (e.g. n8n) off the webinar platform's own event stream | Most webinar platforms don't expose granular per-milestone webhooks natively — an automation layer bridges that |
| Landing-page views / split-test assignment | Public, no-auth beacon endpoint | Needed for opt-in-rate and split-test measurement; must fail soft (200 OK) so a blocked/misconfigured beacon never shows a visitor an error |
| Career applications (optional) | Public, no-auth webhook | Only if the client runs a hiring funnel through the dashboard |

**Idempotency, regardless of path:** every writer upserts on a natural external key — `processor + processor_payment_id` for payments, `calendly_event_id` for bookings, `webinar_id + email` for attendance, `form_id + response_id` for form responses, `source + external_id` for the touchpoint ledger, `video_id + date` / `ad_id + date` for daily metrics, `team_member_id + report_date` for EOD reports. Never insert blindly.

**Don't clobber manual corrections.** Nearly every upsert path needs a "don't overwrite a human-edited field" rule — e.g. a manually corrected `paid_at` timestamp, a manually re-attributed `closer_id`/`setter_id`, a manually set `budget_band`. Track that a field was edited by hand (a boolean flag is enough) and check it before letting an automated sync overwrite it.

**Deleting is exclusion, not just soft-delete.** For a row a human genuinely wants gone (e.g. a bad/duplicate payment), hard-delete it and record its external key in a small companion exclusion table (`payment_exclusions`-style: `processor, processor_payment_id, excluded_at`). Every writer that could recreate that row checks the exclusion table before upserting. This is more reliable than a `hidden` flag alone, since a `hidden` flag only works if every reader remembers to filter it out.

### 4. Per-client isolation

Each client gets:
- Their own Supabase project (URL + keys in `Clients OS/<client>/.env`)
- Their own Vercel deployment + GitHub repo (e.g. `dudley-rgb/<client>-dashboard`)
- Their own subdomain
- Their own role-based user list (admins, managers, sales leadership, closers, setters, viewers)

Client A's data never touches Client B's project.

---

## Data Model

### Lead

The atomic record. Identified by **email or phone** (search-by-either before creating new — no duplicates). Two matching-tolerant patterns worth building in from day one:
- Phone matching normalizes to the national significant number (last 10 digits) rather than exact string match, so formatting differences (spaces, country code, leading zero) don't create a duplicate.
- If a lead update collides on a unique constraint with a *different* existing lead (e.g. an email now matches lead A, but the phone on the same update matches lead B), retry the update dropping whichever field caused the collision rather than failing the whole write.

A lead can come from:
- Webinar registration
- Form partial submission (after the form platform's built-in partial-submit delay)
- Form full submission (updates the same lead, doesn't create a new one)
- Direct DM booking (no form first)

When a partial becomes a full submission, the SAME lead record updates — no duplicate created.

**Related-lead linkage:** a lead can optionally point at another lead as its "associated lead" (e.g. a co-buyer or business partner attending together). On creation, an associated lead inherits UTM/budget/qualification fields from the lead it's linked to, so a partner-of-an-existing-lead doesn't need to independently re-establish attribution.

**Manual ads-attribution override:** a boolean flag a human can set on a lead to count it toward ads attribution (blended ROAS, ads-deals list, per-closer ROAS) without claiming a specific campaign. Use this when you're confident a lead really did come from an ad (e.g. they mention it, or the timing/context makes it obvious) but the actual UTM/campaign data is missing or looks organic (an IG bio-link click, a DM). This flag must **never** appear in a per-ad/per-campaign breakdown — there's no real ad to credit, only the aggregate signal that "yes, this was an ad lead."

**Stable platform ID capture, alongside UTMs:** where the ad platform can hand you a stable numeric/opaque ID for a campaign (Meta's `campaign.id` is the reference case), capture it as its own field, separate from `utm_campaign`/`utm_content`. Campaign and ad *names* get reused and renamed constantly; a stable ID doesn't. Use it as a hard filter to disambiguate a name-based match when the same creative name is reused across parallel or sequential campaigns — this is common enough (more than half of ad creative names getting reused isn't unusual) that skipping it will misattribute real spend.

### Append-only touchpoint ledger

In addition to the "current state" `leads` row (which gets overwritten on every new touch), log every real-world touch — form fill, booking, webinar registration — as its own permanent row in a touchpoint ledger table (`source`, `external_id`, `occurred_at`, UTM snapshot, raw answers). This exists specifically so a bug in the current-state overwrite logic can never destroy attribution history — you can always reconstruct "what did this lead actually do, and when" from the ledger even if the `leads` row itself gets corrupted.

### Booked Call

A lead can have **MANY booked calls over time** (one lead → many bookings). Each booked call has its own:
- Source attribution (UTMs at booking time — possibly different from lead UTMs)
- Event type (Standard / IG DM / Phone Setter outbound / — see Booking Classification below)
- State + state-transition timestamps

### Booked Call State Machine

After the booking time passes, each call resolves to ONE state:

| State | How determined |
|---|---|
| **Cancelled** | Cancellation event from the booking platform |
| **No Show** | No-show flag from the booking platform |
| **Deal** | Deal Form submitted matching this lead's email/phone |
| **Live** | Call took place (scheduled time has passed, not cancelled/no-show) |
| **Upcoming** | Scheduled time hasn't passed yet |

**Important:** a Deal IS a Live Call (mutually overlapping). For dashboard math:
- "Live Calls" in metrics = ALL calls that took place (Deals + non-deal-shows combined)
- Show rate = Live ÷ (Live + No Shows) — **not** ÷ (Booked − Cancelled). The booked-minus-cancelled denominator wrongly drags the rate down by counting calls that haven't happened yet as failures.
- Close rate = Deals ÷ Live

**Rollups must include anyone who *acted* as a role in the period, not just whoever currently holds it.** Union bookings ∪ deals ∪ payments to determine "who acted as closer/setter" for a given period, rather than filtering by the team member's *current* role. Otherwise a closer promoted to manager mid-month has their historical numbers silently vanish from the rollup and artificially inflate the team's aggregate rates.

### Booking Classification — event-type matching

Each booking-platform event type (e.g. a Calendly event type) maps to a funnel-role slug (standard / IG DM / phone-setter outbound / webinar, etc.). Use a two-tier match:

1. **Primary:** match by the event type's own stable ID (from config).
2. **Fallback:** match by a naming convention embedded in the event type's own display name (e.g. a suffix like `(IG)` / `(PS)` / `(WB)`).

The fallback isn't optional polish — build it in from day one. Booking platforms often mint a **brand-new stable ID** every time a personal booking link is regenerated, even when the display name is untouched (this has silently dropped real bookings in production, more than once, in the same week). Name-matching survives that and scales to new team members without a code change every time someone's link gets recreated.

**Don't force every funnel through a dedicated event type at the analytics layer.** In practice, a funnel's self-booked calls sometimes land on a pre-existing/shared event type rather than a dedicated one that was planned but never actually wired up end-to-end. If that happens, scope that funnel's bookings by the **lead's own funnel-entry field** (e.g. `source_form`) instead of insisting on an event-type filter that doesn't match reality. Use the event type for what it reliably signals instead — e.g. whether a call was booked by a setter calling out versus booked directly by the lead (a *direction* signal), which is a different question than *which funnel* the lead came from.

### Two UTMs per lead lifecycle

| UTM set | Captured when | Why |
|---|---|---|
| **Lead UTM** | Lead first created (form fill / DM book / webinar register) | Original source attribution |
| **Booking UTM** | Each booking | Can differ — e.g. lead came from an ad, but a setter rang and booked → booking UTM = setter |

Both stored on the relevant records. The **Booking UTM drives last-click attribution** for the close — with one carve-out:

**A setter's own dedicated booking link doesn't override real attribution.** A setter's tracking tag on a booking describes *who booked the call*, not the lead's true marketing source. When resolving attribution, a booking made through a setter's own link should inherit the lead's already-known attribution rather than overwrite it with the setter's tag — otherwise a lead's real ad/webinar/organic source silently gets replaced by "phone setter" every time a setter calls them out. This has caused real, hard-to-spot attribution loss in production; build the carve-out in from the start.

**A touch with no UTM data must never blank out attribution a prior touch already set.** Last-click means the newest touch's UTM wins *when it has one* — not that a UTM-less touch resets attribution to nothing.

### Attribution = Last Click

Example: lead books from a paid ad in Jan, no-shows. Same lead books organically in Feb, shows + closes. The Feb close attributes to the Feb source.

Click into any lead to see the full journey across all touchpoints (the touchpoint ledger above is what powers this).

### UTM Channel Matrix

| Source | utm_source | utm_medium | utm_campaign |
|---|---|---|---|
| Organic video (e.g. YouTube) | `youtube` | `organic` | video ID/title |
| Social bio link | platform name | `bio` | handle |
| DM setter | `IG` (or platform) | `DMs` | setter name |
| Phone setter | `CRM` | `phone_set` | setter name |
| Meta ad | `meta` | `paid` | campaign name (utm_content = ad set/ad, or the ad's stable platform ID once your URL template supports it) |
| Google ad | `google` | `paid` | campaign name (utm_content = ad set/ad) |

**Ads-vs-organic classification should be an allowlist of known-organic tags, not a pattern list of known-ad tags.** Anything that isn't a recognized organic `utm_medium` (bio / DMs / direct / phone_set / outbound / blank) should default to **paid**, not organic — a new ad-targeting-type naming convention should never silently fall through to "organic" just because nobody added a pattern for it yet. This has real precedent: dozens of leads from a legitimately-paid lookalike-audience campaign were mis-classified as organic before this rule was tightened to an allowlist.

---

## Universal Definitions + Thresholds

### Lead definitions

- **Lead** = anyone in DB (partial form / full form / DM booker / webinar registrant)
- **Form fill-outs** metric = ONLY full submissions (reached the end)
- **Qualified lead** = budget ≥ a configurable threshold (universal default £1K, override per client)
- **Premium lead** = budget ≥ a configurable threshold (universal default £2K — pixel fires only on premium leads to train ad platforms on highest-quality)

### Sales rules (universal)

- **Speed to lead:** 15 min
- **Dial cadence Day 1:** 6 attempts (3 sessions × double dial)
- **24-hour cancel rule:** if lead doesn't reply to closer pre-call text/call within 24h, setter or closer cancels manually

### Booking platform

- **Duration:** 45 min (universal across all event types and all clients, unless a client's offer needs otherwise)

### Lead capture form

- **Partial-submit delay:** 5 min (form platform's own built-in delay — partial fires only if no completion within 5 min)

### Commissions (universal defaults)

| Role | Rate | Notes |
|---|---|---|
| Closer | 10% | of commission base |
| Phone Setter — booked the call themselves | 5% | `setter_role = 'setter'` |
| Phone Setter — triage only (lead self-booked; setter just qualified/confirmed) | 3% | `setter_role = 'triage_setter'` |
| DM Setter | 5% | DM setters are never triage-rate eligible — the triage concept only applies where a setter is confirming a call they didn't originate |
| Manager override (optional, see Commissions tab) | configurable % (e.g. 3%) | a cut of *other people's* collective cash, not the manager's own sales |

Commission base depends on processor + region + the paid-in-full flag (see Commissions tab below).

### Paid-in-full override

A manual flag on a payment. When set: commission base = the FULL gross amount (minus refunds), converted to the client's base currency — no VAT division, no processor-fee netting, because there's no instalment plan to net against. When not set: the normal per-processor base rules apply.

### VAT / regional tax

- **UK rule:** VAT is paid on the NET (after processor fees), not gross. Order of ops = Gross → minus fees → ÷1.2 = true revenue.
- Store a per-client `is_uk` (or more generally, a tax-region) flag in client settings and gate every VAT division on it.

### Scaling Offers profit share

- **25% of Gross Profit** (Dudley's cut on top of the engagement), configurable per client if the deal terms differ.

---

## Tab-by-Tab Spec

### 0. Sidebar Navigation

```
DASHBOARDS
├── My Dashboard         (personal pacing + habits, closers; team roster view for admin/manager)
├── Overview
├── Calendar
├── Closers
├── DM Setters
├── Phone Setters        (Overview + Performance sub-tabs)
├── VSL Funnel
├── Webinar Funnel
├── Ads Tracking
├── Split Tests
├── YouTube Tracking
├── Client CRM
├── Onboarding           (optional — only if the engagement includes a separate onboarding portal)
├── Commissions          (Management sub-tab, privileged-only)
├── Financials Hub
└── Trends

MANAGEMENT
├── EOD Reports
├── Payments
├── Failed Payments      (often the last tab actually built out — see §Failed Payments)
├── Team Members
└── Settings
```

Every item is gated by the current user's `tab_permissions`, except admins, who see everything regardless of the stored grants.

---

### 1. My Dashboard (Goals)

Personal pacing + habit-tracking home for closers; a team-wide roster view for admins/managers. This is a real, fully-built feature (goal setting, pacing math, habit tracking, working-day schedules) — not a placeholder.

**Individual view — every closer sees their own:**
- **Pacing hero:** gauges for Cash Collected, Close Rate, Show Rate against their own self-set monthly goals, plus Today's Target, Base Pace/day, an Ahead/Behind/On-Pace badge, and "Day X of Y scheduled days."
- **Sales stats:** Cash Collected, Deals Closed, Commission Earned, Close Rate, Show Rate, Cancellation Rate.
- **Habit tracker:** up to 3 personal habits, freely labeled by the closer (e.g. "read 10 pages a day"). Day-by-day tick history + an on-track % for the month. **Private** — never shown to anyone else, including managers/admins, even through the team roster view or "view as."
- **Personal calendar:** month/week view of the closer's own booked calls, with a day-detail panel.
- **Working-days schedule:** which weekdays count toward the closer's pacing target, so someone who only works 4 days a week isn't paced against a 7-day month.
- **Monthly goal form:** Cash Goal / Close Rate Goal / Show Rate Goal, set by the closer themselves.

**Team view (admin/manager, "Team Goals"):** team-wide aggregate pacing + a per-closer roster with progress bars and pace badges against each closer's *own* goal. Never surfaces personal habits.

**Pacing formula:**
```
base_daily_target = cash_goal / total_scheduled_working_days_in_month
live_daily_target  = max(
  base_daily_target,
  (cash_goal - actual_cash_to_date) / scheduled_working_days_remaining
)
```
A missed day smooths the shortfall evenly across the remaining scheduled days. A strong day pays down the deficit — but the daily target never drops below the base pace.

**Impersonation-safe access pattern:** the underlying query must take an explicit "whose goal state" parameter rather than resolving the caller purely from the server-side session. An admin viewing a closer's dashboard through "View As" (see Cross-Cutting Features) needs to see *that closer's* goal state — a query that self-resolves identity from the session alone will always return the real admin's own (empty) state underneath an impersonated view. Authorize server-side ("is this caller allowed to view this target's state") rather than trusting a client-supplied target blindly.

---

### 2. Overview

Company-wide headline KPI dashboard for the selected date range.

**Top KPIs:**
- Cash Collected (gross/net toggle; net = after processor fees, VAT-divided for tax regions that require it)
- Revenue Generated (contracted; gross/net toggle)
- Deals Closed
- Average Order Value = Cash Collected ÷ Deals Closed
- Leads, Form fill-outs (full only), Qualified Leads, Premium Leads
- Booked Calls, Upcoming, Cancelled, No Shows, Live Calls
- Show Rate = Live ÷ (Live + No Shows)
- Close Rate = Deals ÷ Live
- Cash / Shown Call, Cash / Booked Call, Cash / Qualified Lead, Cash / Lead

**Daily/Monthly tracking:**
- Daily Run Rate = Cash Collected ÷ days elapsed
- Monthly Pacing = Daily Run Rate × days in month

**Period-over-period delta:** every KPI compares against the same day-of-month range one period earlier, capped so a young period isn't compared against a full prior one. Memoize this comparison window — recomputing it on every render is a real perf trap once enough KPI cards depend on it.

**Traffic breakdown:** calls-by-channel and cash-by-channel, broken out by UTM medium (top few plus an "Other" bucket).

**Recent activity:**
- Recent Payments scroll box
- Booked Calls table, sortable soonest/latest, with an outcome badge and UTM breakdown per row

**Filters (multi-stack):** Closer, Setter, Lead Source, Traffic (Ads/Organic), Funnel, Budget. Every KPI + list re-scopes to the active filter stack.

---

### 3. Calendar

Company-wide week-view booking calendar with a lead-profile drill-down — not just a list view of bookings.

- Hour-grid week view, with a lane-assignment layout so overlapping bookings render side-by-side instead of stacking illegibly.
- Outcome color-coding (closed / no-show / cancelled / upcoming / live), derived from the same state machine as everywhere else.
- **Lead Profile side panel** (opens on click): contact info; dialing stats (speed-to-lead, color-coded good/warn/bad) if the client uses a CRM dialer; an embedded call-recording link + AI-generated call summary + "why it didn't close" note, if the client uses a call-recording/note-taking platform; and a full cross-source **Journey Timeline** — every touch merged and sorted chronologically: lead created, every form submission, every booking/cancellation/no-show, deal closed, every dial log, every pre-call page view. This is the single best "what actually happened with this person" view in the whole dashboard, and it's only possible because of the touchpoint ledger described in the Data Model.

---

### 4. Closers

**Closer Scoreboard** — company-wide, ranked, with medal styling (🏆🥈🥉) for the top 3. Toggle between two ranking metrics:
- **Cash Collected** (absolute)
- **Profitability** = Cash Collected ÷ (Live Calls + No Shows) — "cash per call on calendar." Deliberately excludes calls the team cancelled (since unresponsive cancellations get deleted to keep this fair), so it captures real productivity per slot held.

Same underlying KPI set as Overview, sliced per closer. Cash-collected-over-time chart.

---

### 5. DM Setters / 6. Phone Setters

**Shared component, not two hand-rolled tabs.** Both tabs render the same setter-dashboard component, parameterized by role (`dm_setter` / `phone_setter`). Standardize the KPI set, the medal scoreboard, and the daily chart once; let only the role filter and copy differ per tab. This is the reusable pattern to build the first time, not something to duplicate.

**Shared KPIs:** Cash Collected, Bookings, Deals Closed, Close Rate, Deposits, Deposit Rate, Booked/Live/No-show/Cancelled, Show Rate. Medal scoreboard toggle: Cash Collected vs. Profitability (cash per booked call — a different denominator than the closer version's cash-per-call-on-calendar).

**Phone Setters gets a second sub-tab, "Performance"** — CRM-dialer-fed metrics that don't exist for DM setters (there's no reliable API for "DMs sent" on most social platforms, so DM-setter activity stays EOD-report-only; call activity from a CRM dialer, by contrast, can be synced automatically):

| Metric | Formula | Data needed |
|---|---|---|
| Avg Speed to Lead | mean(first outbound call attempt − lead creation) | For non-booked leads, from CRM call-activity data |
| Avg Speed to Lead (business hours) | same, restricted to a defined working-hours window | Same |
| Triages | count of unique leads with ≥1 connected phone-setter call | |
| Cash / Triage | cash collected ÷ unique triaged leads | |
| Pick-up rate | pick-ups ÷ total dials | |

Per-rep breakdown table (dials, pick-ups, pick-up %, avg talk time, avg speed). Booked-call-profile list, filterable by outcome, with color-coded speed-to-lead per booking (good / warn / bad thresholds). A manual "sync now" button that runs the exact same code path as the daily CRM sync cron, for "I need this right now" moments.

**Why DM/EOD-only for some metrics:** most social platforms have no API for "DMs sent today by this person" — the setter typing it into an EOD form IS the source of truth. Don't try to fake this with a sync job that can't exist.

---

### 7. VSL Funnel

A video-sales-letter landing-page funnel, tracked as its own acquisition channel alongside the webinar funnel.

**Hero KPIs:** Page Views, Views→CTA Click rate, Views→Booked Call rate, Cash Collected.

**Funnel KPIs:** Opt-Ins, Form Fillouts, Completion %, Calls Booked (self-booked vs. via-setter split), Qualified Booked (booked − cancelled), Show Rate, Close Rate, Deals.

**Booked Calls Per Day** stacked bar chart (Live / No-show / Cancelled / Upcoming / Deals). Traffic toggle: All / Ads / Organic.

**Missing-tracking warning:** if no page-view events have been logged for the funnel yet (the tracking beacon isn't installed on the page), show an explicit warning banner rather than silently rendering zeros that look like a real (terrible) conversion rate.

---

### 8. Webinar Funnel

The full webinar acquisition channel: registration → attendance → booked calls → cash, plus an optional low-ticket order-bump offer.

**Session-mode vs. aggregate-mode:** a dropdown of individual webinar sessions (each showing its date + registrant count) vs. "All webinars (date range)." Selecting a specific session overrides the date-range picker entirely — every metric attributes to leads whose most recent registration was that session (last-click), and the date-range controls hide while a session is selected.

**Attribution gating for session mode is strict:** a deal or booking can only be credited to a specific webinar session if BOTH (a) the session has actually happened (its date is on or before the date being evaluated) and (b) the lead registered before that reference date. This stops a sale from ever being credited to a webinar that hadn't aired yet. The one deliberate exception: a low-ticket order-bump offer routinely sells *before* the live event (people buy it off the registration confirmation), so its attribution check drops the "session has aired" requirement and only checks registration time.

**Attendance funnel:** Registrations → Showed Up → Reached [milestone 1] → Reached [milestone 2] (e.g. 30-min / 45-min marks), each shown as a rate against registrations.

**Booking funnel:** Calls Booked (self-booked / setter-booked split), Cancelled, Show Rate, "Low-Ticket Before Booking" rate.

**Cost metrics** (all against ad spend, if the client runs paid traffic to the webinar):
- Cost / Registration, Cost / Booked Call, Cost / Shown Call, Cost / Acquisition (= ad spend ÷ deals)
- **CAC** = cash collected ÷ deals closed — deliberately distinct from Cost/Acquisition (ad-spend based); show both side by side, they answer different questions ("what did a customer cost to acquire in ad dollars" vs. "what's our cash-based blended customer acquisition figure")
- ROAS / ROAS Gross = cash collected (incl. any low-ticket sales) ÷ ad spend

**Show-up-rate math — two distinct rates, don't conflate them:**
- Webinar Show-Up Rate = Showed Up ÷ Registrants (registration-side)
- Booking-funnel Show Rate = Live ÷ (Live + No Shows) (same formula as everywhere else in the dashboard — booking-side)

**Low-ticket order-bump tracking (optional, if the client runs one):** Low-Ticket Purchases + cash, Registrations→Low-Ticket rate, Low-Ticket→Booked-Call rate, count of deals who also bought the order bump.

**Webinar attendance data shape:**

| Column | Notes |
|---|---|
| `lead_id`, `email` | |
| `webinar_id` | identifies the recurring webinar template, not one specific date |
| `webinar_date` | disambiguates which actual scheduled occurrence this row belongs to |
| `registered_at` | |
| `joined_at` | first attendance timestamp |
| `reached_[milestone]_at` | one column per attendance-duration milestone you track (e.g. `reached_30min_at`, `reached_45min_at`) |

Unique on `(webinar_id, email)`, upserted as each milestone event arrives.

**Ingestion:** populated by a webhook, typically relayed through an automation layer (most webinar platforms don't expose per-milestone webhooks natively) firing one event per milestone (registered / joined / reached each duration mark). **This is currently the only supported path** — there is no built-in CSV-upload UI for backfilling a past webinar's attendance from an exported report. If a client onboarding needs that, write a one-off backfill script following the same shape as the other per-source backfill scripts (see BUILD_SOP §Scripts) rather than assuming a dashboard-level import feature exists.

**Ad-spend matching should tolerate naming typos.** If webinar sessions are matched to ad campaigns by parsing a date out of the campaign name (e.g. "23rd August"), use a typo-tolerant match (loose ordinal-suffix handling) — a single mistyped campaign name (e.g. "23th" instead of "23rd") should not silently zero out that session's entire ad-spend figure.

**Funnel visualization:** a custom funnel graphic tapering by *step position*, not by real value ratio — real registration→close ratios crash too fast for a value-accurate taper to render anything but a sliver. Cash Collected / AOV shown side-by-side at the base, with Net ROAS below.

**Coverage guard:** if page-view tracking wasn't live for the entire selected window, hide the opt-in-rate metric entirely (with an explanatory note) rather than show a number computed against incomplete data.

---

### 9. Ads Tracking

**Funnel toggle:** All / Booked Call / Webinar — inferred from which leads an ad's UTM actually produced.

**Campaign → Ad Set → Ad expandable tree**, sortable by Spend/Cash/ROAS/Leads/Cost-per-Lead at every level, aggregated bottom-up. Per-node metrics: Spend, Impressions, Booked (+ cost/booked), Qualified Booked (+ cost), Shown (+ cost), Leads, Qualified, Cost/Lead, Cash Gross, Cash Net, ROAS Gross, ROAS Net.

**Attribution priority (highest to lowest confidence):**
1. Exact match on the ad platform's stable ad ID, where your URL template actually captures one
2. Name match (ad name = lead's UTM campaign, ad set name = lead's UTM medium), hard-filtered by the stable campaign ID when present, to disambiguate reused creative names across campaigns
3. Nearest-flight-window tie-break when a name match is still ambiguous across overlapping campaigns

**Two distinct ROAS concepts — don't collapse them into one number:**
- **Blended ROAS** (headline KPI) = total spend ÷ total ads-attributed cash in the period. Loose on purpose — any lead whose campaign UTM matches *any* ad the client has ever run, plus manually-ads-attributed leads, counted against total period spend. This is the number that answers "are ads working overall."
- **Attributed ROAS** (per-ad, in the table) = narrower — requires the lead's UTM to match *that specific ad* and to have signed up within the selected period. This is the number that answers "which specific ad is working."

**By-Closer breakdown:** ad spend allocated to each closer proportional to their share of booked ads calls in the period (`allocated_spend = cost_per_booked_call × their_booked`), giving a per-closer ROAS — use it to decide whose calendar to feed more ad-sourced calls to.

**Ads Deals table:** every closed deal whose lead came from an ad (including manually-ads-attributed leads), with full UTM breakdown.

**Manual refresh button:** triggers the same sync code path as the daily ad-spend polling job, on demand.

---

### 10. Split Tests

A/B testing of landing-page variants for a funnel, with full-funnel attribution measured per variant — not just click-through, all the way to cash collected and ROAS per variant.

**Create a test:** name, tracking slug, target funnel (webinar / VSL / other), optional webinar date, and two (or more) destination URLs. Generates one shareable tracking link that splits traffic across variants server-side.

**Variant assignment shouldn't be naive 50/50 random.** Assign each visitor to whichever variant is currently furthest behind its weighted target share, with a random tiebreak when variants are tied — a single-statement, race-safe assignment so concurrent clicks can't double-pick the same slot. Pure independent-random assignment drifts noticeably off the target split at low volume; weighted-deficit assignment self-corrects.

**Results per variant:**

| Metric | Notes |
|---|---|
| Clicks sent (assignments) | |
| Page views, Unique visitors | |
| Registrations | |
| Opt-in rate | = registrations ÷ **unique visitors**, not raw page-view rows |
| Showed up, Show rate | |
| Booked calls, Shown calls, Closes, Close rate | |
| Ad spend | apportioned by each variant's share of **clicks** (assignments), not page views — spend is incurred per click, and a slower-loading variant that loses visitors before its own beacon fires shouldn't be penalized with less spend than it actually cost |
| Cost / booked call, Cost / shown call | |
| Cash collected, ROAS | |

Scope spend to only the ads whose stable ID/UTM actually appears in that test's assignments, within the test's real click window — don't sum a flat whole-account spend figure across variants, that produces a meaningless number.

**Winner highlighting:** whichever variant leads on each rate metric (higher-is-better for opt-in/show/close rate/ROAS, lower-is-better for cost-per-X) gets visually called out.

---

### 11. YouTube Tracking

Per-video views joined with lead/booking/cash attribution for organic video content driving the funnel.

**KPIs:** Videos, Total Views (lifetime), New Views (in selected range), Leads, Booked Calls, Cash Collected.

**Sortable video table:** Views, New Views, Leads, Booked, Cash — sort toggle by any column.

**Tracking Link Generator** (client-facing tool inside the dashboard, standard on every client build):

```
┌─ Generate Tracking Link ─────────────────────────────┐
│  Video:  [ dropdown of synced videos ▾ ]              │
│  [ Generate Link ]                                    │
│  Generated URL:                                       │
│  ┌───────────────────────────────────────────────┐    │
│  │ https://<funnel-url>?utm_source=youtube&       │    │
│  │ utm_medium=organic&utm_campaign=<video-id>     │    │
│  └───────────────────────────────────────────────┘    │
│  [ Copy to clipboard ]                                 │
└──────────────────────────────────────────────────────┘
```

Pick a synced video from a dropdown (not a free-text title field — this guarantees the generated link's campaign value exactly matches what the daily video-stats sync will report against) → generate → copy into the video description.

**Manual refresh button:** triggers the same on-demand sync as the daily video-stats polling job.

---

### 12. Client CRM

The client's own end customers, populated from Deal Form submissions and tracked through their payment plan.

**Top KPI cards:** Total Clients, On Track, Behind, Completed, Outstanding Balance, **Expected This Month** (clickable → opens a modal listing every instalment due this calendar month, net of what's already been paid, credited chronologically against the payment plan).

**Per-customer card** (collapsible): header (name, status badge, email, closer), paid/remaining/progress bar, expand → full instalment schedule with per-instalment status. "No instalments scheduled — paid in full upfront" rendered explicitly rather than an empty table when applicable.

**Status derivation (computed, never manually stored):**

| Status | Rule |
|---|---|
| **Completed** | paid ≥ contracted amount, within a small rounding tolerance (a few pounds/dollars, to absorb processor-fee/FX rounding noise — don't make this exact-match) |
| **Behind** | paid + tolerance < amount due by today per the instalment schedule |
| **On Track** | neither of the above |

**Logic to get right:**
1. Lead matching — Deal Form attaches to an existing lead by email/phone (no duplicates); if truly no match, **create** the lead rather than dropping the deal (a closer submitting this form is definitive proof this is a real, paying client — don't lose the deal over a matching miss)
2. Failed → Paid retry — when a retried failed payment later succeeds, instalment status flips Failed → Paid, not stuck
3. Outstanding Balance = sum of all customers' Remaining (not just the "behind" ones)
4. Monthly instalment drill-down — click into a month to see everyone with an instalment due that month, who's on track, who's behind

Admin actions: Add/Edit deal (lead picker, closer/setter pickers, payment-method multi-select, instalment-plan builder with a live total-vs-contract-value match indicator, free-text fields for client expectations / closing angle / lead source), Delete deal (confirm-gated). Search by customer name/email/program; filter tabs All/On Track/Behind/Completed.

---

### 13. Onboarding (optional)

**Only build this if the engagement includes a separate, dedicated post-purchase onboarding portal application.** Not every client needs one — this is a conditional feature, not a default tab.

Where it applies: a read-only mirror surfacing progress from that separate onboarding portal (never writes to it — the portal owns its own data). Stats: on the page / started / gone quiet (no activity in N hours) / finished. Expandable per-person row showing every intake/blueprint answer and a permanent shareable link if the portal generates one.

**Status derivation pattern (generalizable beyond this tab):** never trust a person's self-reported "I'm done" over what they've actually completed. Compute status from the underlying completed steps. If a self-claim disagrees with the derived state, surface that disagreement as its own distinct status (e.g. "says done, but steps incomplete") rather than silently trusting either side.

Access-gated to admin/manager only where the portal holds personal profile data rather than sales numbers.

---

### 14. Commissions

**Top KPIs:** Total Commissions, Closers (rate), Phone Setters (rate), DM Setters (rate) — each with a "from £X cash" sub-stat.

**Non-privileged users see only their own row**, self-filtered.

**Per-person rows (collapsible):** name + role badge, total cash collected, commission earned. Expand → table: date, customer, processor, amount, commission, with badges for "triage" rate and "paid in full."

**Filter:** date range.

**Commission calculation matrix:**

| Processor / flag | Region | Commission base |
|---|---|---|
| Card processor (e.g. Stripe/Whop), normal | Tax region applies | `(Gross − refunds) ÷ 1.2` (tax removed) |
| Card processor, normal | No tax adjustment needed | `Gross − refunds` |
| Financing/instalment processor, normal | Tax region applies | `(actual net reported by the processor) ÷ 1.2` — use the processor's own reported net, not a calculated percentage; their fee schedule can vary transaction to transaction |
| Financing/instalment processor, normal | No tax adjustment | actual net reported by the processor |
| **Any processor, `paid_in_full = true`** | — | Full `Gross − refunds`, **no netting or tax division at all** |

Then:
- **Closer commission** = base × 10%
- **Setter commission (booked it themselves)** = base × 5%
- **Setter commission (triage — phone setters only)** = base × 3%
- **DM setter commission** = base × 5% (never triage-eligible)

**Attribution fallback:** if a payment record itself has no closer/setter assigned, fall back to the most-recently-closed deal's closer/setter for that lead. A manual override directly on the payment always wins over the fallback.

**For commission to apply**, the matched lead must have a closer/setter assigned via UTM/lead-match or manual attach. Unattributed payments don't pay commissions until manually assigned (see Payments tab).

**Management sub-tab (manager-override commissions):**

Purpose: pay a designated senior/manager-tier person a cut of *other people's* collective cash collected — a pool override, not an individual attribution:
- e.g. a **Setter Manager** earning a percentage of all cash collected attributed to phone + DM setters combined
- e.g. a **Closer Manager** earning a percentage of total company cash collected

**Always net of processor fees AND tax, every time, regardless of `paid_in_full`.** The paid-in-full full-gross exception that applies to individual commissions does **not** apply to manager overrides — managers are overridden on what the business actually nets.

**Access is a hardcoded allow-list, not a role check.** Gate this sub-tab on an explicit list of specific privileged people, not simply `role IN (admin, manager)` — a plain role check wouldn't stop other admins/managers from also seeing sensitive override numbers that aren't meant for them. Enforce this in **two places**: hide the sub-tab client-side for anyone not on the list, and — critically — check the same allow-list **inside the underlying query itself**, returning an empty result for anyone else. A tab-permissions row alone is not enough, because the underlying data endpoint is reachable directly by any authenticated caller, not just through the UI that hides the tab.

---

### 15. Financials Hub

The GROSS financial view (incl. tax) + full P&L for the engagement.

**Top KPIs:**

| # | Metric | Calculation |
|---|---|---|
| 1 | Total Deals Closed | Count from Deal Form |
| 2 | Cash Collected (Gross) | Gross from processors |
| 3 | Cash Collected (Net of fees) | after processor fees, actually deposited |
| 4 | **Cash Collected (Net of fees + tax)** | the **"true revenue" line** |
| 5 | Net Profit | Net revenue − ad spend − commissions − expenses |
| 6 | Profit Margin | Net Profit ÷ Net Revenue |
| 7 | CAC | Ad spend ÷ **Deals Closed** (not ÷ leads, not ÷ paying-but-not-yet-closed — a deposit isn't a customer until they sign) |

**Cash-by-processor breakdown** (stacked bar), and a full P&L table: Cash gross → less refunds → less processor fees → less tax → Net revenue → Variable costs (ad spend, closer commissions, setter commissions) → Fixed costs (software, contractors/staff, misc) → Net profit.

**Manual ad-spend adjustment mechanism — deliberately isolated.** Give Financials Hub its own small adjustments table (date, amount, reason) for one-off manual reclassifications of ad spend (e.g. smoothing a spend figure that landed on the wrong side of a month boundary for display purposes). **Never write these adjustments back into the real ad-spend feed.** The raw ad-metrics table is read by Ads Tracking, the Webinar Funnel, per-closer ROAS, and CAC everywhere else — editing it to reclassify spend for one report would silently shift every one of those. Keep the adjustment additive-only and scoped to Financials Hub's own query.

**Expenses:** two sections — Fixed (recurring monthly, expanded across every month from their start date forward until disabled) and Variable (one-off, added per month). Admin can add/delete.

**Profit calculations:**

| Metric | Formula |
|---|---|
| **Net Profit** | Net Revenue (after tax) − all expenses |
| **Scaling Offers profit share** | configurable % × Net Profit (Dudley's cut) |
| **Client Net Profit** | Net Profit − Scaling Offers share |
| Gross margin % | Net Profit ÷ Net Revenue (before paying Dudley) |
| Net margin % | Client Net Profit ÷ Net Revenue (after paying Dudley) |

**Currency:** follows client (£ for UK, $ for US, etc.) — store the client's base currency and, separately, per-currency conversion rates in client settings so a payment in a different currency converts to the base currency consistently everywhere.

---

### 16. Trends

Cross-tabs a booked call's outcome (deal / show / no-show / cancelled) against a lead's application-form answers, to surface qualification signal — "which answers actually predict who closes."

**Breakdown by each qualification field** (in the order the form actually asks them, so the report reads the way a human would fill the form): a table of Answer × Booked / Closed / Showed / No-Show / Cancelled / Close Rate, per field.

**Noise-filtering heuristic — apply this carefully, not as a blanket threshold.** Hide answers with very few responses (e.g. under 5) from a field's table, **unless** that field has a genuinely small fixed set of possible answers (e.g. ≤12 distinct values total) — in which case show every answer even if thin on volume so far. The point is to distinguish a noisy legacy free-text field (which needs filtering) from a real small fixed-choice set that just doesn't have much data yet (which shouldn't be hidden just because it's early).

Free-text motivational/qualitative answers can't be bucketed like the fixed-choice fields — show them raw, tagged with their outcome badge, as a separate qualitative section.

Access-gated to admin/manager (this is qualification/sales-diagnostic data, not a metric closers need day to day).

---

### 17. EOD Reports

Historical browsable view of every EOD report submitted, filterable by role + person + date range.

**Per-role forms, rendered dynamically.** Each role's exact form fields are owned by sales leadership, not hardcoded into the dashboard — store the submission as a flexible payload and render whatever keys are present, with a documented convention for hiding internal/meta fields from the rendered view (e.g. a field-name prefix). Don't build a fixed-column table per role; roles' forms change over time and a flexible payload avoids a migration every time a field gets added.

**Non-privileged users see only their own reports.**

**Data flow:** EOD form → webhook → `eod_reports` table (idempotent per team member + date — resubmission updates in place, doesn't duplicate) → this view reads from there. Same flow feeds the per-role tabs.

---

### 18. Payments

Ledger of every payment from every processor.

**Views:** All / Attributed (has a matched lead) / Unassigned (no lead match, but has customer contact info).

**Processor filter:** every configured processor + Manual.

**Columns:** Paid At, Customer, Processor badge (+ "paid in full" badge when set), Gross/Net amounts, Lead attribution (click to attach if unassigned), UTM source/campaign, an "Ads (manual)" badge when the lead's manual ads-attribution-override is set, Closer, Setter (+ "triage" badge for triage-rate phone setters).

**Attach/edit workflow (one modal, several modes):**
1. **Search mode** — attach an existing unassigned payment to a searched lead
2. **Create mode** — create a brand-new lead and attach the payment to it, with an optional "associated with" lookup to inherit UTM/budget/qualification from a related lead
3. **Edit-attribution mode** — reassign closer/setter/setter-role and correct amount/date/currency on an already-attached payment, without re-attaching

The same modal exposes: the setter-role toggle (booked-it-themselves vs. triage-only, which drives the commission rate), the paid-in-full checkbox, the manual ads-attribution-override checkbox, and editable paid-date/amount/currency for manual corrections (with a flag set on edit so future syncs don't silently overwrite the correction).

**Admin-only delete:** hard-deletes the row and inserts into the exclusion table (see Architectural Decisions §3) so automated syncs don't recreate it.

**"+ Add payment"** for manual entry when an automated webhook/sync is missed — same fields as the attach modal.

**Important:** Net Amount here = net of processor fees ONLY, not tax. Tax splits happen at presentation time on Overview / Financials Hub, not baked into the stored payment row.

---

### 19. Failed Payments

Recovery queue for missed instalment payments. **This is commonly the last tab actually built out for a new client** — many builds ship with this as a documented-but-not-yet-implemented placeholder until payment-recovery volume on that account justifies the build. Don't assume it needs to ship day one; do make sure the intended shape below is what gets built when it's prioritized, so it slots into the existing patterns cleanly.

**Columns:** Date, Customer, Amount, Failure Reason, Attempt #, Closer, Setter, Status (Outstanding / Resolved / Written Off), Days Behind.

**Sources:** card processors that expose a "failed charge" event (Stripe/Whop-style). Financing/instalment processors that handle their own collections directly (the customer pays them, not you) are typically excluded here — worth a separate signal later if that partner exposes one.

**Triggers:** processor webhook → write to Failed Payments table; CRM lead status flips to a "Behind" state.

**Recovery actions (manual):** mark Resolved when they pay, or Write Off if uncollectable.

---

## Cross-Cutting Features

### Team Members + Permissions

**Page shows:** active counts per role, tabs (All Users / Sales Team / Pending Invites), per-user row (name, email, role, joined, avatar, actions).

**Role hierarchy:**

| Role | Notes |
|---|---|
| `admin` | All tabs, all actions, bypasses tab_permissions entirely |
| `manager` | Broad access, cannot edit admin/manager rows, cannot self-promote |
| `sales_team` / `closer` / `phone_setter` / `dm_setter` | Role-relevant tabs, own EOD form, own profile |

**Role-assignment rules to enforce (client- and server-side):**
- A manager can assign roles below manager, but never to someone who's currently an admin or manager (no lateral/upward reassignment by a non-admin)
- Nobody can edit their own row's role (no self-demotion or self-promotion)
- New members are added by email first, then **auto-linked to their auth account on first sign-in** (magic-link, no password) — handle both orderings (auth account created before or after the team-member row) with a self-heal step at login
- On a unique-email collision when adding someone, surface which existing (possibly inactive) team member already owns that email, rather than silently failing or inviting an accidental duplicate — a reused email on an inactive record is a real, recurring gotcha

**Granular per-tab permissions:**
- Every user has a toggle for every gated tab (default ON per role — grant sensible defaults per role atomically, in the same transaction as the team-member insert, via a database trigger rather than a separate client-side call that can fail and leave someone with zero tab access)
- Admin toggles are visual-only — admins bypass gates regardless of stored grants; say so explicitly in the UI so nobody's confused about why toggling an admin's row does nothing
- Use a long/infinite stale-time on the permissions query while the modal is open, so an in-progress edit can't be silently overwritten by a background refetch

**Self-service profile:** users can update their own avatar and timezone, nothing else on their own row — enforce this with a database-level guard (a trigger rejecting any other self-update), not just an RLS policy, since RLS alone can still let a crafted request through if the column-level restriction isn't separately enforced.

### "View As" impersonation

Lets an admin/manager see the dashboard exactly as a specific team member would see it, for support/QA and for reviewing someone's personal dashboard with them.

- Store the impersonation target client-side (tab-scoped — survives a refresh, doesn't leak across browser tabs or persist indefinitely).
- Keep the *real* authenticated identity always resolvable separately from the *effective* (possibly impersonated) identity. The effective identity should be what nearly every component reads (nav visibility, self-filtering, tab access) — that way every existing role-based branch in the app automatically reflects the impersonated person's view with no extra code at each call site. The real identity powers the impersonation banner/exit control and the "who can impersonate whom" check.
- **Access rule:** admins can impersonate anyone; managers can only impersonate roles below manager.
- **Documented limitation to design around:** this only works for identity resolved *client-side*. Any server-side query that resolves "who's asking" from the session token directly (rather than an explicit parameter) will still see the real admin's session underneath an impersonated view. Any such query needs to take an explicit target-person parameter instead (see My Dashboard §Impersonation-safe access pattern above) — and must still authorize that parameter server-side against the real caller, not trust it blindly.
- Keep the impersonation banner (and its exit control) gated on the *real* identity, so it stays visible and reachable no matter what the impersonated person's own permissions would otherwise hide.

### Display preferences (per-browser, not per-account)

- **Theme** (light/dark), **sidebar expanded/collapsed** — remembered locally.
- **Currency display toggle** — a fixed conversion rate for display only (not live FX), separate from the client's authoritative base currency and stored conversion rates used for actually converting non-base-currency payments.
- **Privacy Mode** (admin-only toggle) — masks customer names and branding dashboard-wide, for screen-sharing in a public setting.
- **Show Gross toggle** (admin-only) — show pre-tax/pre-fee figures instead of the net figures that are the default everywhere. Apply this consistently — a tab that's added later and forgets to respect this toggle is a real, recurring bug class; audit for it whenever a new money-showing tab ships.

### AI Weekly/Daily Update

A scheduled digest, generated by an LLM API call, summarizing the period's sales + marketing performance and posted to a team channel (e.g. Slack).

- Pulls the period's data from Supabase via the same RPCs/views the dashboard itself uses (don't build a parallel query path).
- Can cross-reference a call-recording platform (if the client uses one) to flag shown calls with no recording, and generate a short coaching-style note on why a specific call didn't close, from that call's summary/transcript.
- Structure: sales overview block + marketing overview block. See [`../../playbook/06-ongoing-ops/ai-weekly-update.md`](../../playbook/06-ongoing-ops/ai-weekly-update.md).
- Downstream delivery (which channel, what format) is an automation-layer concern, not core dashboard logic — the dashboard's job is to produce the digest content and, if useful, store it for reference.

### YouTube Tracking Link Generator

Client-facing tool inside the dashboard. Per [§11 YouTube Tracking](#11-youtube-tracking).

---

## Build Order (suggested)

1. **Auth + Team Members + permissions** (foundation — every other tab depends on access control), including the default-tab-grant trigger and the self-heal auth-link step
2. **Data ingestion layer** — Supabase schema + webhook endpoints for every source system with a usable webhook; scheduled polling only for the sources that genuinely need it
3. **Overview tab** (uses most of the data sources, sets the pattern every other tab reuses)
4. **Calendar** (reuses the same booking/lead data, cheap to build once Overview's queries exist)
5. **Per-role tabs** — Closers, then the shared setter-dashboard component powering both DM Setters and Phone Setters (build the shared component once, don't duplicate)
6. **Per-channel tabs** — Ads Tracking, YouTube Tracking, VSL Funnel, Webinar Funnel (build whichever funnels the client actually runs)
7. **Operational tabs** — EOD Reports, Payments, Client CRM
8. **Financial tabs** — Commissions (core rates first, Management override sub-tab once a manager-override arrangement actually exists), Financials Hub
9. **My Dashboard / goal pacing** (closer-facing; build once the underlying rollups from step 5 exist)
10. **Split Tests, Trends** (analysis layer — depends on enough live funnel data to be useful)
11. **Failed Payments** — build when payment-recovery volume on the account justifies it, not necessarily day one
12. **Onboarding** — only if the engagement includes a separate onboarding portal
13. **AI Weekly/Daily Update** — after the core dashboard is stable and there's enough data flowing through it to summarize meaningfully

---

## Open Items

- **Dashboard subdomain pattern** — decide once, reuse for every client.
- **Webhook signing/verification** for security across all incoming webhooks — confirm what each provider actually supports (HMAC vs. shared-secret) rather than assuming HMAC everywhere.
- **Auth provider** — Supabase Auth direct (magic link, no password) has worked well; revisit only if a client needs SSO.
- **Currency handling** — client settings currently store fixed conversion rates (not live FX) for converting non-base-currency payments into the base currency. Fine for now; revisit if a client does significant multi-currency volume.
- **Per-client variables override** — qualified/premium thresholds default £1K/£2K but can be overridden per client via client settings.
- **Webinar attendance backfill** — no dashboard-level CSV import exists yet; only the live webhook path is built. Build a backfill script if/when a client onboarding needs historical webinar data.
- **Failed Payments** — real shape agreed, but treat it as build-when-needed rather than a day-one tab.
- **Manager-override commissions** — the allow-list-of-specific-people gating pattern works, but hasn't been generalized into a reusable config yet (it's currently closer to a one-off wiring than a client-settings-driven list). Worth revisiting if a second client needs the same feature.
- **Mobile UX** — which tabs need to work on mobile (sales team in field) vs. desktop-only?

---

## What This Replaces

This version supersedes the 2026-05-05 original spec. Major changes, reflecting months of live iteration on the first production build:
- Corrected the data-flow architecture from "webhook-for-actions + poll-for-data everywhere" to "webhook-first, poll only where webhooks genuinely can't do the job"
- Added tabs that didn't exist in the original spec: My Dashboard (goal pacing + habits), Calendar, VSL Funnel, Webinar Funnel (both previously marked "removed" — they're now core), Split Tests, Trends, and the optional Onboarding tab
- Added the shared setter-dashboard component pattern (DM Setters + Phone Setters render the same component)
- Added Phone Setters' Performance sub-tab (CRM-dialer-fed triage/speed-to-lead metrics)
- Added the Commissions "Management" sub-tab for manager-override commissions, and the allow-list-gating pattern it requires
- Added `setter_role` (setter vs. triage) as a third commission rate, and `paid_in_full` as a commission-base override
- Added the manual ads-attribution-override pattern, and stable-platform-ID capture alongside UTMs, for ads attribution
- Added the append-only touchpoint ledger as a companion to the mutable "current state" lead record
- Added the event-type name-matching fallback for booking classification, and the "don't force a dedicated event type where reality doesn't support one" analytics-layer guidance
- Added the "View As" impersonation pattern and its impersonation-safe RPC-parameter requirement
- Corrected show-rate/CAC formulas and the ads-vs-organic classification rule (allowlist of organic tags, not a pattern list of ad tags) based on real production bugs and their fixes
- Documented the financials-adjustments isolation pattern (never let a manual reclassification touch the real ad-spend feed)
- Documented that Failed Payments and (optionally) Onboarding are commonly not day-one builds
