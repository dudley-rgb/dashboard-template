# Per-Client Dashboard — Full Requirements

The complete spec for the per-client dashboard that gets built once as a template and cloned per client. Spec'd 2026-05-05 in a deep walkthrough with Dudley.

> **Reference implementation:** the existing dashboard at `hyrbridtrader.salesdashboard.io` (Sales Dashboard IO SaaS, white-labeled). The rebuild keeps the visual structure but owns the underlying logic + adds custom features the SaaS can't deliver.

---

## Architectural Decisions

### 1. Build from scratch as a per-client template

The existing Sales Dashboard IO SaaS has logic gaps (per Dudley) that can't be fixed within the SaaS. Rebuild as our own template means:
- Full control of attribution + financial logic
- Per-client Supabase isolation
- Custom features (YouTube generator, AI Weekly Update, Financials Hub, etc.)
- One template, cloned per client → ongoing cost = Vercel hosting only

### 2. Stack

- **Vite + React + TypeScript + shadcn/ui + Tailwind**
- **Supabase** (per-client project — separate from Dudley's master Scaling Offers Supabase)
- **Vercel** hosting (per-client deployment under a subdomain)

### 3. Data flow — Hybrid webhooks + API polling

The architectural decision that drives every automation:

```
External system event (Calendly book, Stripe charge, Meta ad spend, etc.)
    │
    ├─► [REAL-TIME: webhook → n8n] → ACTIONS only
    │       (Slack post, trigger Kit sequence, send PandaDoc)
    │       NO Supabase write
    │
    └─► [BATCH: Supabase polls source API on schedule] → DATA WRITE
            (powers the dashboard)
            Reconciles automatically — missed events caught on next poll
```

| Source | Pattern |
|---|---|
| Calendly | Webhook → Slack action; Supabase polls API for data |
| Stripe / Whop | Webhook → Slack action; Supabase polls API for data |
| Meta Ads | Supabase polls Marketing API daily (no real-time needed) |
| Google Ads | Supabase polls API daily |
| YouTube | Supabase polls Data API daily (via the youtube-stats-sync job) |
| Close (CRM) | Supabase polls API every 5-15 min for lead + activity data |
| Kit | Supabase polls API for email send/open/click stats |
| PandaDoc | Webhook → Slack action; Supabase polls API for contract status |
| Typeform | Webhook → BOTH Slack action AND write to Supabase (it's our form, no upstream to poll) |
| Deal Form | Same as Typeform |
| EOD Reports | Webhook → Supabase write (form submission IS the data — no upstream) |

**Why this matters:** webhooks fail silently. API polling backbone catches every missed event on the next poll. Reconciliation jobs are idempotent (re-running produces same state).

### 4. Per-client isolation

Each client gets:
- Their own Supabase project (URL + keys in `Clients OS/<client>/.env`)
- Their own Vercel deployment + GitHub repo (e.g. `dudley-rgb/<client>-dashboard`)
- Their own subdomain (e.g. `<client>.scalingoffers.app` — TBD)
- Their own role-based user list (admins, sales leadership, closers, setters, viewers)

Client A's data never touches Client B's project.

---

## Data Model

### Lead

The atomic record. Identified by **email or phone** (search-by-either before creating new — no duplicates).

A lead can come from:
- Webinar registration
- Typeform partial submission (after 5-min Typeform delay)
- Typeform full submission (updates the same lead, doesn't create a new one)
- Direct DM booking (no Typeform first)

When a Typeform partial becomes a full submission, the SAME lead record updates — no duplicate created.

### Booked Call

A lead can have **MANY booked calls over time** (one lead → many bookings). Each booked call has its own:
- Source attribution (UTMs at booking time — possibly different from lead UTMs)
- Calendly event type (Standard / IG / PS)
- State + state-transition timestamps

### Booked Call State Machine

After the booking time passes, each call resolves to ONE state:

| State | How determined |
|---|---|
| **Cancelled** | Calendly cancellation event |
| **No Show** | Calendly no-show flag |
| **Deal** | Deal Form submitted matching this lead's email/phone |
| **Live Call** | Call took place (default if not Cancelled/No-Show/Deal) |

**Important:** a Deal IS a Live Call (mutually overlapping). For dashboard math:
- "Live Calls" in metrics = ALL calls that took place (Deals + non-deal-shows combined)
- Show rate = Live ÷ (Booked − Cancelled)
- Close rate = Deals ÷ Live

### Two UTMs per lead lifecycle

| UTM set | Captured when | Why |
|---|---|---|
| **Lead UTM** | Lead first created (Typeform fill / DM book / webinar register) | Original source attribution |
| **Booking UTM** | Each Calendly booking | Can differ — e.g. lead came from ad, but setter rang and booked → booking UTM = phone setter |

Both stored on the relevant records. The **Booking UTM drives last-click attribution** for the close.

### Attribution = Last Click

Example: lead books from Meta ad in Jan, no-shows. Same lead books from YouTube in Feb, shows + closes. The Feb close attributes to YouTube + February.

Click into any lead to see the full journey across all touchpoints.

### UTM Channel Matrix

| Source | utm_source | utm_medium | utm_campaign |
|---|---|---|---|
| YouTube video | `YouTube` | `video` | video title |
| YouTube bio link | `YouTube` | `bio` | channel name |
| Instagram bio | `Instagram` | `bio` | IG handle (clients may have multiple) |
| IG DM setter | `IG` | `DMs` | setter name |
| Phone setter | `CRM` | `phone setting` | setter name |
| Meta ad | `meta` | `paid` | campaign name (utm_content = ad set/ad) |
| Google ad | `google` | `paid` | campaign name (utm_content = ad set/ad) |

---

## Universal Definitions + Thresholds

### Lead definitions

- **Lead** = anyone in DB (partial Typeform / full Typeform / DM booker / webinar registrant)
- **Typeform fill-outs** metric = ONLY full submissions (reached the end)
- **Qualified lead** = budget ≥ **£1K** (universal default, can override per client)
- **Premium lead** = budget ≥ **£2K** (universal default — pixel fires only on premium leads to train Meta on highest-quality)

### Sales rules (universal)

- **Speed to lead:** 15 min
- **Dial cadence Day 1:** 6 attempts (3 sessions × double dial)
- **24-hour cancel rule:** if lead doesn't reply to closer pre-call text/call within 24h, setter or closer cancels manually

### Calendly

- **Duration:** 45 min (universal across all 3 event types and all clients)

### Typeform

- **Partial-submit delay:** 5 min (Typeform built-in — partial fires only if no completion within 5 min)

### Commissions (universal defaults)

- **Closer:** 10% of commission base
- **Phone setter:** 5% of commission base
- **DM setter:** 5% of commission base

Commission base depends on processor + UK status (see Commissions tab below).

### Scaling Offers profit share

- **25% of Gross Profit** (Dudley's cut on top of the engagement)

---

## Tab-by-Tab Spec

### 0. Sidebar Navigation

```
DASHBOARDS
├── Overview
├── Closers
├── DM Setters
├── Phone Setters
├── Ads Tracking
├── YouTube Tracking
├── Client CRM         (was Sheet tab — actually a dashboard view)
├── Commissions
└── Financials Hub

MANAGEMENT
├── EOD Reports
├── Payments
├── Failed Payments
├── Team Members       (with granular per-tab permissions)
└── Settings
```

**Removed from previous spec:** VSL Funnel · Webinar Funnel · Ads EOD (these are covered by filters or unused).

---

### 1. Overview

**Top KPIs:**
- Cash Collected (NET of VAT for UK clients — see Financials Hub for gross)
- Revenue Generated
- Deals Closed
- Average Order Value (= Cash Collected ÷ Deals Closed)
- Leads
- Typeform fill-outs (full only)
- Qualified Leads (≥ £1K)
- Booked Calls
- Cancelled Calls
- No Shows
- Live Calls (calls that took place — Deals included)
- Show Rate (Live ÷ (Booked − Cancelled))
- Close Rate (Deals ÷ Live)

**Daily/Monthly tracking:**
- Daily Run Rate (Cash Collected ÷ days into month)
- Monthly Pacing (Daily Run Rate × days in month)
- Cash per Booked Call
- Cash per Qualified Lead
- Cash per Lead

**Comparison charts:**
- Cash from Ads vs Organic
- Cash by Platform (IG / FB / YouTube)

**Recent activity:**
- Recent Payments scroll box (default 5, scrollable to all-month)
- Recent Booked Calls list (name · email · date · closer · source)

**Filters (multi-stack):**
- Closer
- Setter
- Traffic Source (Ads / Organic)
- UTM Source (Facebook / Instagram / YouTube)
- Funnel (VSL / DM / Webinar)
- Budget (from Typeform)

Click any filter or combination → ALL KPIs + Recent Payments + Recent Booked Calls re-scope. Most common stack: Funnel + Ads/Organic. Sometimes + Closer.

**VAT note:** "Cash Collected" on this tab = NET of VAT for UK clients. The Financials Hub shows GROSS. Optionally label as "Cash + VAT = £X" so gross is still visible inline.

---

### 2. Closers

**Closer Scoreboard** — per-closer ranked table with all individual metrics (cash, revenue, deals, calls, show rate, close rate). Same KPIs as Overview but ranked per closer.

**Profitability metric (NEW):**
- **Cash per call on calendar** = Cash Collected ÷ (Live Calls + No Shows)
- Excludes calls we cancelled (since you delete unresponsive cancellations to keep it fair)
- Captures real productivity per slot held

**Cash collected per day** — bar chart showing daily collection trend.

(Awaiting screenshot for exact scoreboard layout — model on existing dashboard.)

---

### 3. DM Setters

| Metric | Source |
|---|---|
| Cash collected, Revenue | Payment processors + Deal Form, attributed via UTM/tag |
| Booked calls, No shows, Cancelled | Live data — Calendly events + utm_campaign matching setter name |
| DMs sent, Conversations started, Inbound conversations, Links sent | EOD report (webhook → Supabase) |
| Unqualified leads | EOD report |
| Hours worked | EOD report |
| Reports submitted | EOD report (count of submissions) |

**Why EOD-only for some:** Instagram has no API to query "DMs sent today by Alex" — the setter typing it into a form IS the source of truth.

---

### 4. Phone Setters

**Two complex metrics** (the hardest part of the dashboard):

| Metric | Formula | Data needed |
|---|---|---|
| **Avg triage speed** (per setter) | mean(time of first call attempt in Close − time of booking) | For bookings via `Application Call (IG)` + `Application Call (PS)` event types only |
| **Avg speed to lead** (per setter) | mean(time of first call attempt in Close − time of lead creation) | For non-booked leads (Typeform partial / no-book) |

Both rely on Close API call activity (every call attempt with timestamp, matched to setter). Polled every 5-15 min.

**Standard metrics (same as DM Setters pattern):**
- Cash collected, Revenue (UTM/tag attribution)
- Calls made, Pickups (live from Close, matched to setter)
- Booked calls (Calendly + utm_campaign)
- Reschedules, No shows, Cancelled (Calendly)
- Show rate, Close rate
- Cash per booked call (Overview-style ratios sliced to this setter)
- Calls on calendar per day chart

**Known bug to fix in rebuild:** sometimes utm_campaign (setter name) doesn't attach to the booking → phone-set deals get orphaned. Rebuild needs to validate UTM presence at booking time + raise loud if missing.

---

### 5. Ads Tracking

**Top KPIs (Meta Ads Manager pull):**
- Amount spent · Impressions · Reach · Results · Cost per result

**Funnel metrics (our system, attributed to ads):**
- Leads · Booked calls · Show rate · Close rate · Cancellation rate
- Cash per lead · Cash per booked call

**Breakdowns (filterable + drill-down):**
- By Campaign · By Ad Set · By Ad
- See best-performing ad by cash collected (the value-add Meta can't show natively)

**Revenue attribution flow:**

```
Meta Ads Manager           Our System
─────────────────          ──────────────────
Ad serves      →           click w/ UTM (campaign + ad set + ad in utm fields)
Click          →           landing page → Typeform → UTMs captured to lead
Booking        →           Calendly → booking attributed to ad via UTMs
                ↓          (Meta tells us this far via pixel/CAPI)
                ↓
Deal Form      →           cash collected → matched to lead → attributed back to ad
                ↓          (Meta CAN'T tell us this — only our system can)
```

**Build needs:**
- Daily Meta API pull (campaigns, ad sets, ads + spend + impressions + reach + results + cost per result)
- Reverse lookup: each lead's `utm_content` (or wherever ad_id sits) joins to Meta's ad table
- Joined view: per ad → spend (Meta) + cash collected (us) + ROAS

---

### 6. YouTube Tracking

**Top KPIs (filterable by date — day / week / month / custom):**
- Total views
- Cash collected · Revenue · Deals · AOV
- Leads · Typeforms (full) · Qualified leads
- Booked calls · Cancelled
- Cash per booked call · Cash per qualified lead · Cash per lead
- Daily trend charts per metric

**Stats by Video table:**

| Column |
|---|
| Video title · Views · Cash collected · Revenue · Deals · Leads · Qualified leads · Booked calls · $/View · $/Call · $/Lead |

**UI features (carry forward from existing):**
- Sort toggle: by Cash · by $/View (efficiency)
- Table View / Card View toggle
- Medal icons on top performers (🥇🥈🥉)
- Date range filter (existing dashboard is all-time only — add this)

**Data sources:**
- Views per video → YouTube Data API (daily `youtube-stats-sync` job)
- Per-video attribution → UTM scheme (utm_source=YouTube, utm_medium=video, utm_campaign=video title)

**YouTube Tracking Link Generator** (client-facing tool inside dashboard):

Standard feature on every client dashboard. UI:

```
┌─ Generate YouTube Tracking Link ─────────────────────┐
│                                                       │
│  Video title:  [____________________________________] │
│                                                       │
│  [ Generate Link ]                                    │
│                                                       │
│  Generated URL:                                       │
│  ┌───────────────────────────────────────────────┐    │
│  │ https://<base>?utm_source=YouTube&            │    │
│  │ utm_medium=video&utm_campaign=<video-title>   │    │
│  └───────────────────────────────────────────────┘    │
│  [ Copy to clipboard ]                                │
│                                                       │
│  ─── Admin config (Dudley sets once per client) ───   │
│  Base VSL URL:  [____________________________________] │
│  [ Save ]                                             │
└───────────────────────────────────────────────────────┘
```

- **Top section** (client-facing): video title input + generate button + output URL + copy button
- **Bottom section** (admin only — Dudley): base VSL URL config, set once per client and saved

Client puts in their YouTube video title → presses Generate → gets the full UTM-tagged URL → pastes into YouTube video description. That's how attribution flows back: any view → click → lead → booking → cash gets traced to that exact video via the utm_campaign field.

---

### 7. Client CRM

The client's own customers (the client's clients) — populated from Deal Form submissions.

**Top KPI cards (4):**
- Total Clients
- On Track (with "X completed" sub-stat)
- Behind / Overdue
- Outstanding Balance ("Remaining to collect")

**Per-customer card** (collapsible):
- **Header row:** Name · status badge · email · closer
- **Right side:** Paid · Remaining · Progress bar with % · expand chevron
- **Expanded:** Installment Schedule (full breakdown of dates + amounts + per-installment status)
- **Footer (when expanded):** "Deal: $X · Started [date]"

**Status taxonomy:**

| Status | Meaning |
|---|---|
| **Completed** | Paid in full (no remaining balance) |
| **On Track** | On a payment plan, all payments current |
| **Behind / Overdue** | Missed installment past due date |

**Special case:** "No installments scheduled — paid in full upfront" rendered explicitly when applicable (rather than empty schedule table).

**Logic the rebuild must get right (the parts that "weren't right last time"):**
1. Lead matching — Deal Form attaches to existing lead by email/phone (no duplicates)
2. Failed → Paid retry — when Stripe retries a failed payment and it succeeds days later, installment status flips Failed → Paid (not stuck)
3. Status auto-derivation — On Track / Behind / Completed computed from installment data, not stored as a manual field
4. Outstanding Balance — sum of all customers' Remaining (not just behind ones)
5. Monthly installment view — click May → drill into all installments due that month, who's on track, who's behind

---

### 8. Commissions

**Top KPIs:**
- Total Commissions
- Closers (10%) — sum across all closers + "from $X cash" sub-stat
- Phone Setters (5%) — sum + sub-stat
- DM Setters (5%) — sum + sub-stat

**Tabs:** Closers · Phone Setters · DM Setters (with counts)

**Per-person rows (collapsible):**
- Name + role badge · Total Cash Collected · Commission earned
- Expand → table: Date · Customer · Source (Whop / Stripe / PayItMonthly) · Amount · Commission

**Filter:** Month dropdown.

**Commission calculation matrix:**

| Processor | UK client? | Commission base |
|---|---|---|
| Stripe / Whop | Yes | `Gross ÷ 1.2` (VAT removed) |
| Stripe / Whop | No | `Gross` (no VAT) |
| PayItMonthly | Yes | `(Net amount PIM deposits) ÷ 1.2` (use actual PIM-reported net, not calculated 0.85×) |
| PayItMonthly | No | Net amount PIM deposits |

Then:
- **Closer commission** = Commission base × 10%
- **Phone setter commission** = Commission base × 5%
- **DM setter commission** = Commission base × 5%

**Why PIM is special:** their 15% fee is too big to absorb; commission is on what we actually receive (net), not gross. Stripe/Whop fees (~2.9%) are small enough that we eat them.

**Worked examples (UK client):**
- £3,600 deal via Whop → £3,600 ÷ 1.2 = £3,000 base → closer £300, setter £150
- £3,000 deal via PIM → PIM deposits £2,550 net → ÷ 1.2 = £2,125 base → closer £212.50, setter £106.25

**For commission to apply,** the matched lead must have closer/setter assigned via UTM/lead-match. Unattributed payments don't pay commissions until manually assigned in the Edit Payment Attribution modal.

---

### 9. Financials Hub

The GROSS financial view (incl. VAT) + full P&L for the engagement.

**Top KPIs (in this order):**

| # | Metric | Calculation |
|---|---|---|
| 1 | Total Deals Closed | Count from Deal Form |
| 2 | Total Cash Collected (incl VAT) | Gross from processors |
| 3 | Total Revenue Generated (incl VAT) | From Deal Form |
| 4 | Total Cash Collected after fees | Net from processors (actually deposited) |
| 5 | **Cash Collected after VAT** | Net after fees ÷ 1.2 (UK) — the **"true revenue" line** |
| 6 | Total Processing Fees | Sum across processors |

**Critical VAT rule:** VAT is paid on the NET (after fees), not gross. Order of ops in monthly financials = Gross → minus fees → ÷ 1.2 = true revenue.

**Expenses breakdown:**

| Expense | Source |
|---|---|
| Ad spend | Live from Ads Tracking (Meta + Google APIs) |
| Closer commissions | From Commissions calc |
| Setter commissions (phone + DM) | From Commissions calc |
| Software costs | **Fixed monthly** (Dudley plugs in once, recurs) |
| Other staff costs | **Fixed monthly** |
| Variable expenses | Manually added per month |

**Expenses UI:** two sections — Fixed (recurring monthly) + Variable (per-month one-offs).

**Profit calculations:**

| Metric | Formula |
|---|---|
| **Gross Profit** | Cash after VAT − All expenses |
| **Scaling Offers profit share** | 25% × Gross Profit (Dudley's cut) |
| **Client Net Profit** | Gross Profit − Scaling Offers share |
| Gross profit % | Gross Profit ÷ Cash after VAT (before paying Dudley) |
| Net profit % | Net Profit ÷ Cash after VAT (after paying Dudley) |

**Currency:** follows client (£ for UK, $ for US, etc.)

---

### 10. EOD Reports

Historical browsable view of every EOD report submitted, filterable by role + person + date range.

**Three sub-tabs:** Closers · Setters (Phone) · DM Setters

**Closer EOD columns:**
Date · Closer · Calls on Calendar · Cancelled Calls · Live Calls · Offers Made · Deposits · Closes · Cash Collected · Revenue · Struggles · Notes

**Two new fields (vs my earlier spec):**
- **Offers Made** — closer made an offer (whether or not the prospect accepted)
- **Deposits** — partial payment collected (sub-state of close, mapped to `Deposit` lead status in Close)
- Plus free-text **Struggles** and **Notes** fields per day

Each role's exact form fields are owned by Shaun / Bailey — dashboard renders whatever they submit.

**Data flow:** EOD form (Typeform or in-app) → webhook → Supabase EOD reports table → this view reads from there. Same flow that feeds the per-role tabs.

---

### 11. Payments

Ledger of every payment from every processor.

**Columns:** Paid At · Name · Email · Phone · Total Amount · Net Amount · **Payment Type** (Stripe / Whop / PayItMonthly / Manual) · Closer · Setter · Actions (edit/delete)

**Filters:** Closer · Setter · Date range · Newest First sort · Export CSV · Add Manual Payment

**Edit Payment Attribution modal:** edit Total Amount, reassign Closer + Setter (Setter optional, "No Setter" allowed)

**New column for rebuild — Payment Type** — useful because PayItMonthly fees are hefty (Total → Net gap is bigger); lets you slice the ledger by processor.

**Data flow:**
- Rows from payment processor APIs (Stripe / Whop / PayItMonthly) — daily polling + webhook for live updates
- Total = gross charged
- Net = after processor fees (from processor)
- Closer / Setter pulled from matched lead (search by email or phone), not from payment record itself
- Manual Payment path for cash/wire/anything outside connected processors

**Important:** Net Amount here = net of processor fees ONLY, NOT VAT. VAT splits happen at presentation time on Overview / Financials Hub.

---

### 12. Failed Payments

Recovery queue for missed installment payments.

**Columns:** Date · Name · Email · Phone · Amount · Failure Reason · Attempt # · Closer · Setter · Status (Outstanding / Resolved / Written Off) · Days Behind

**Sources:** Stripe + Whop only. **PayItMonthly excluded** — they handle their own collections (customer pays them not us). Worth a separate signal later for PIM chargebacks.

**Triggers:**
- Stripe / Whop webhook → write to Failed Payments table
- n8n posts to `#failed-payments` Slack channel
- Lead status in Close flips Payment Plan → Behind (per missed-installment-cron + deal-flow.md)

**Recovery actions (manual):**
- Edit row → mark Resolved when they pay
- Or Write Off if uncollectable

---

## Cross-Cutting Features

### Team Members + Permissions

**Page shows:**
- Active counts per role (Closers / DM Setters / Phone Setters)
- Tabs: All Users · Sales Team · Pending Invites
- Per-user: name · email · role · joined · actions (settings, key, delete)

**Granular per-tab permissions:**
- Each user has toggles for every dashboard tab (default ON)
- Used to limit what setters/closers see vs admins
- Pattern from existing dashboard's "Tab Access for User" modal

**Roles:** Admin · Manager · Sales Team · Closer · Phone Setter · DM Setter

### AI Weekly Update

Sunday digest auto-generated by Claude API:

- Pulls week's data from Supabase via SQL queries
- Calls Claude API with structured prompt + data → markdown digest
- Posts to Slack (TBD: dedicated channel, or `#sales-leadership`)

Structure: Sales overview block + Marketing overview block. See [`../../playbook/06-ongoing-ops/ai-weekly-update.md`](../../playbook/06-ongoing-ops/ai-weekly-update.md).

Build in Phase 9.5+ (after the core dashboard is stable).

### YouTube UTM Link Generator

Client-facing tool inside the dashboard. Per [§6 YouTube Tracking](#6-youtube-tracking).

---

## Build Order (suggested)

1. **Auth + Team Members + permissions** (foundation — every other tab depends on access control)
2. **Data ingestion layer** — Supabase schema + reconciliation jobs for each external system
3. **Webhook handlers** — Stripe/Whop, Calendly, Typeform, Deal Form, EOD forms
4. **Overview tab** (uses most of the data sources)
5. **Per-role tabs** (Closers, Phone Setters, DM Setters)
6. **Per-channel tabs** (Ads Tracking, YouTube Tracking)
7. **Operational tabs** (EOD Reports, Payments, Failed Payments, Client CRM)
8. **Financial tabs** (Commissions, Financials Hub)
9. **Phase 9.5+ AI features** (Weekly Update, etc.)

---

## Open Items

- **Dashboard subdomain pattern** — `<client>.scalingoffers.app`? Decide once.
- **Webhook signing/verification** for security across all incoming webhooks.
- **Auth provider** — Supabase Auth direct, or Clerk/Auth0?
- **Closer Scoreboard exact layout** — awaiting screenshot.
- **Smart Views in Close** — Bailey + Shaun to spec per-role.
- **Currency handling** — auto-detect from Country field or manually configured per client?
- **Mobile UX** — which tabs need to work on mobile (sales team in field) vs desktop-only?
- **Per-client variables override** — qualified/premium thresholds default £1K/£2K but might need overriding per client. Where does the override live? (Client OS Sheet's Variables tab is the obvious answer.)

---

## What This Replaces

This requirements doc supersedes the earlier sketch. Major changes:
- Removed VSL Funnel, Webinar Funnel, Ads EOD tabs
- Added Client CRM as a tab (was incorrectly listed only as a view)
- Added Commissions + Financials Hub tabs (full specs)
- Locked in universal thresholds (qualified £1K, premium £2K)
- Added the two-UTM model + last-click attribution
- Added the booked-call state machine
- Added the commission calculation matrix with PIM correction
- Specified VAT handling end-to-end
- Specified the rebuild-from-scratch decision + stack
