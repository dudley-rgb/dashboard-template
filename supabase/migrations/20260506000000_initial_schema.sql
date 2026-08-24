-- =============================================================================
-- Per-client sales dashboard — initial schema
-- Spec: Clients OS/templates/dashboard-template/BUILD_SOP.md §5
-- =============================================================================

create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- team_members + auth glue
-- -----------------------------------------------------------------------------

create table team_members (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  name text not null,
  email text not null unique,
  role text not null check (role in (
    'admin','manager','sales_team','closer','phone_setter','dm_setter'
  )),
  status text not null default 'active' check (status in ('active','inactive')),
  joined_at timestamptz not null default now(),
  commission_rate numeric,
  calendly_utm_link text
);

create index team_members_auth_user_id_idx on team_members(auth_user_id);
create index team_members_role_idx on team_members(role) where status = 'active';

create table tab_permissions (
  team_member_id uuid not null references team_members(id) on delete cascade,
  tab_key text not null check (tab_key in (
    'overview','closers','dm_setters','phone_setters','ads_tracking',
    'youtube_tracking','client_crm','commissions','financials_hub',
    'eod_reports','payments','failed_payments','team_members','settings'
  )),
  granted boolean not null default true,
  primary key (team_member_id, tab_key)
);

-- -----------------------------------------------------------------------------
-- leads
-- -----------------------------------------------------------------------------

create table leads (
  id uuid primary key default gen_random_uuid(),
  email text,
  phone text,
  first_name text,
  last_name text,
  lead_utm_source text,
  lead_utm_medium text,
  lead_utm_campaign text,
  lead_utm_content text,
  lead_utm_term text,
  source_form text,
  budget_band text,
  qualified boolean not null default false,
  premium boolean not null default false,
  close_lead_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index leads_email_unique on leads(lower(email)) where email is not null;
create unique index leads_phone_unique on leads(phone) where phone is not null;
create index leads_close_lead_id_idx on leads(close_lead_id);
create index leads_created_at_idx on leads(created_at desc);

-- -----------------------------------------------------------------------------
-- bookings
-- -----------------------------------------------------------------------------

create table bookings (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  calendly_event_id text unique,
  event_type text,
  booked_at timestamptz not null default now(),
  scheduled_for timestamptz not null,
  cancelled_at timestamptz,
  no_show_at timestamptz,
  closer_id uuid references team_members(id) on delete set null,
  setter_id uuid references team_members(id) on delete set null,
  booking_utm_source text,
  booking_utm_medium text,
  booking_utm_campaign text,
  booking_utm_content text
);

create index bookings_lead_id_idx on bookings(lead_id);
create index bookings_scheduled_for_idx on bookings(scheduled_for);
create index bookings_closer_id_idx on bookings(closer_id);
create index bookings_setter_id_idx on bookings(setter_id);

-- -----------------------------------------------------------------------------
-- payments
-- -----------------------------------------------------------------------------

create table payments (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references leads(id) on delete set null,
  processor text not null check (processor in ('stripe','whop','pim','manual')),
  processor_payment_id text,
  total_amount numeric not null,
  net_amount numeric not null,
  currency text not null default 'GBP',
  paid_at timestamptz not null,
  closer_id uuid references team_members(id) on delete set null,
  setter_id uuid references team_members(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (processor, processor_payment_id)
);

create index payments_lead_id_idx on payments(lead_id);
create index payments_paid_at_idx on payments(paid_at desc);
create index payments_processor_idx on payments(processor);

-- -----------------------------------------------------------------------------
-- deals
-- -----------------------------------------------------------------------------

create table deals (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  booking_id uuid references bookings(id) on delete set null,
  program text,
  total_contract_value numeric not null,
  currency text not null default 'GBP',
  payment_plan jsonb not null default '[]'::jsonb,
  status text not null default 'on_track'
    check (status in ('on_track','behind','completed','written_off')),
  closed_at timestamptz not null default now(),
  closer_id uuid not null references team_members(id),
  setter_id uuid references team_members(id) on delete set null
);

create index deals_lead_id_idx on deals(lead_id);
create index deals_booking_id_idx on deals(booking_id);
create index deals_closed_at_idx on deals(closed_at desc);
create index deals_closer_id_idx on deals(closer_id);

-- -----------------------------------------------------------------------------
-- failed_payments
-- -----------------------------------------------------------------------------

create table failed_payments (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid references deals(id) on delete set null,
  lead_id uuid not null references leads(id) on delete cascade,
  processor text not null check (processor in ('stripe','whop')),
  attempted_amount numeric not null,
  failure_reason text,
  attempt_number int not null default 1,
  failed_at timestamptz not null default now(),
  status text not null default 'outstanding'
    check (status in ('outstanding','resolved','written_off')),
  resolved_at timestamptz
);

create index failed_payments_status_idx on failed_payments(status);
create index failed_payments_failed_at_idx on failed_payments(failed_at desc);

-- -----------------------------------------------------------------------------
-- eod_reports
-- -----------------------------------------------------------------------------

create table eod_reports (
  id uuid primary key default gen_random_uuid(),
  team_member_id uuid not null references team_members(id) on delete cascade,
  role text not null,
  report_date date not null,
  payload jsonb not null default '{}'::jsonb,
  submitted_at timestamptz not null default now(),
  unique (team_member_id, report_date)
);

create index eod_reports_report_date_idx on eod_reports(report_date desc);

-- -----------------------------------------------------------------------------
-- ad_metrics
-- -----------------------------------------------------------------------------

create table ad_metrics (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('meta','google')),
  campaign_id text,
  campaign_name text,
  ad_set_id text,
  ad_set_name text,
  ad_id text,
  ad_name text,
  date date not null,
  spend numeric not null default 0,
  impressions int not null default 0,
  reach int not null default 0,
  results int not null default 0,
  cost_per_result numeric
);

create unique index ad_metrics_unique on ad_metrics(platform, ad_id, date);
create index ad_metrics_date_idx on ad_metrics(date desc);

-- -----------------------------------------------------------------------------
-- youtube_metrics
-- -----------------------------------------------------------------------------

create table youtube_metrics (
  id uuid primary key default gen_random_uuid(),
  video_id text not null,
  video_title text,
  date date not null,
  views int not null default 0,
  published_at timestamptz
);

create unique index youtube_metrics_unique on youtube_metrics(video_id, date);

-- -----------------------------------------------------------------------------
-- expenses
-- -----------------------------------------------------------------------------

create table expenses (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('software','staff','variable')),
  description text not null,
  amount numeric not null,
  currency text not null default 'GBP',
  month date not null,
  is_recurring boolean not null default false
);

create index expenses_month_idx on expenses(month desc);

-- -----------------------------------------------------------------------------
-- client_settings (key/value)
-- -----------------------------------------------------------------------------

create table client_settings (
  key text primary key,
  value jsonb not null
);

-- defaults — overridden per client in onboarding
insert into client_settings (key, value) values
  ('qualified_threshold', '1000'::jsonb),
  ('premium_threshold', '2000'::jsonb),
  ('is_uk', 'true'::jsonb),
  ('currency', '"GBP"'::jsonb),
  ('vsl_base_url', '""'::jsonb),
  ('brand_primary_color', '"#0f172a"'::jsonb),
  ('brand_secondary_color', '"#3b82f6"'::jsonb)
on conflict (key) do nothing;

-- -----------------------------------------------------------------------------
-- webhook_logs (audit trail)
-- -----------------------------------------------------------------------------

create table webhook_logs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  event_type text,
  payload jsonb not null,
  processed_at timestamptz not null default now(),
  success boolean not null default true,
  error text
);

create index webhook_logs_source_idx on webhook_logs(source, processed_at desc);
create index webhook_logs_failed_idx on webhook_logs(processed_at desc) where success = false;

-- -----------------------------------------------------------------------------
-- sync_state (per-source bookkeeping for polling jobs)
-- -----------------------------------------------------------------------------

create table sync_state (
  source text primary key,
  last_run_at timestamptz not null,
  last_success_at timestamptz,
  last_error text
);

-- -----------------------------------------------------------------------------
-- Triggers — keep updated_at fresh on leads
-- -----------------------------------------------------------------------------

create or replace function set_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger leads_set_updated_at
  before update on leads
  for each row execute procedure set_updated_at();

-- -----------------------------------------------------------------------------
-- Views
-- -----------------------------------------------------------------------------

-- Booking state machine — resolved at query time.
-- Order: cancelled > no_show > deal > live (past) > booked (future)
create or replace view v_bookings_with_state as
select
  b.*,
  case
    when b.cancelled_at is not null then 'cancelled'
    when b.no_show_at is not null then 'no_show'
    when d.id is not null then 'deal'
    when b.scheduled_for < now() then 'live'
    else 'booked'
  end as state,
  d.id as deal_id
from bookings b
left join deals d on d.booking_id = b.id;

-- Overview KPIs — counts only. Filtering happens in calling query.
create or replace view v_overview_counts as
select
  count(*) filter (where state in ('live','deal','no_show')) as calls_completed,
  count(*) filter (where state in ('live','deal'))            as live_calls,
  count(*) filter (where state = 'no_show')                   as no_shows,
  count(*) filter (where state = 'cancelled')                 as cancelled,
  count(*) filter (where state = 'deal')                      as deals,
  count(*)                                                    as booked
from v_bookings_with_state;

-- =============================================================================
-- Row-level security
-- =============================================================================

alter table team_members      enable row level security;
alter table tab_permissions   enable row level security;
alter table leads             enable row level security;
alter table bookings          enable row level security;
alter table payments          enable row level security;
alter table deals             enable row level security;
alter table failed_payments   enable row level security;
alter table eod_reports       enable row level security;
alter table ad_metrics        enable row level security;
alter table youtube_metrics   enable row level security;
alter table expenses          enable row level security;
alter table client_settings   enable row level security;
alter table webhook_logs      enable row level security;
alter table sync_state        enable row level security;

-- Helper: is the calling user an active team member?
create or replace function is_active_team_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from team_members
    where auth_user_id = auth.uid()
      and status = 'active'
  );
$$;

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from team_members
    where auth_user_id = auth.uid()
      and status = 'active'
      and role = 'admin'
  );
$$;

create or replace function has_tab_access(tab text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when is_admin() then true
    else exists (
      select 1
      from team_members tm
      join tab_permissions tp on tp.team_member_id = tm.id
      where tm.auth_user_id = auth.uid()
        and tm.status = 'active'
        and tp.tab_key = tab
        and tp.granted = true
    )
  end;
$$;

-- Generic read: any active team member can SELECT data tables.
-- Tab-level gating is enforced in app code via has_tab_access().
create policy team_read_team_members on team_members
  for select to authenticated using (is_active_team_member());

create policy admin_write_team_members on team_members
  for all to authenticated using (is_admin()) with check (is_admin());

create policy team_read_tab_permissions on tab_permissions
  for select to authenticated using (is_active_team_member());

create policy admin_write_tab_permissions on tab_permissions
  for all to authenticated using (is_admin()) with check (is_admin());

create policy team_read_leads on leads
  for select to authenticated using (is_active_team_member());

create policy admin_write_leads on leads
  for all to authenticated using (is_admin()) with check (is_admin());

create policy team_read_bookings on bookings
  for select to authenticated using (is_active_team_member());

create policy admin_write_bookings on bookings
  for all to authenticated using (is_admin()) with check (is_admin());

create policy team_read_payments on payments
  for select to authenticated using (has_tab_access('payments'));

create policy admin_write_payments on payments
  for all to authenticated using (is_admin()) with check (is_admin());

create policy team_read_deals on deals
  for select to authenticated using (is_active_team_member());

create policy admin_write_deals on deals
  for all to authenticated using (is_admin()) with check (is_admin());

create policy team_read_failed_payments on failed_payments
  for select to authenticated using (has_tab_access('failed_payments'));

create policy admin_write_failed_payments on failed_payments
  for all to authenticated using (is_admin()) with check (is_admin());

create policy team_read_eod_reports on eod_reports
  for select to authenticated using (is_active_team_member());

create policy admin_write_eod_reports on eod_reports
  for all to authenticated using (is_admin()) with check (is_admin());

create policy team_read_ad_metrics on ad_metrics
  for select to authenticated using (has_tab_access('ads_tracking'));

create policy admin_write_ad_metrics on ad_metrics
  for all to authenticated using (is_admin()) with check (is_admin());

create policy team_read_youtube_metrics on youtube_metrics
  for select to authenticated using (has_tab_access('youtube_tracking'));

create policy admin_write_youtube_metrics on youtube_metrics
  for all to authenticated using (is_admin()) with check (is_admin());

create policy team_read_expenses on expenses
  for select to authenticated using (has_tab_access('financials_hub'));

create policy admin_write_expenses on expenses
  for all to authenticated using (is_admin()) with check (is_admin());

create policy team_read_client_settings on client_settings
  for select to authenticated using (is_active_team_member());

create policy admin_write_client_settings on client_settings
  for all to authenticated using (is_admin()) with check (is_admin());

create policy admin_read_webhook_logs on webhook_logs
  for select to authenticated using (is_admin());

create policy admin_read_sync_state on sync_state
  for select to authenticated using (is_admin());

-- service_role bypasses RLS entirely — used by edge functions for ingestion.
