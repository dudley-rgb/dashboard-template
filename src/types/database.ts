// Generated-style Supabase Database type. Hand-maintained until we wire
// `supabase gen types typescript` into the build. Mirror migrations/0001_initial_schema.sql.

export type Role =
  | "admin"
  | "manager"
  | "sales_team"
  | "closer"
  | "phone_setter"
  | "dm_setter";

export type TabKey =
  | "overview"
  | "closers"
  | "dm_setters"
  | "phone_setters"
  | "ads_tracking"
  | "youtube_tracking"
  | "client_crm"
  | "commissions"
  | "financials_hub"
  | "eod_reports"
  | "payments"
  | "failed_payments"
  | "team_members"
  | "settings";

export interface Database {
  public: {
    Tables: {
      leads: { Row: Lead; Insert: Partial<Lead>; Update: Partial<Lead> };
      bookings: { Row: Booking; Insert: Partial<Booking>; Update: Partial<Booking> };
      payments: { Row: Payment; Insert: Partial<Payment>; Update: Partial<Payment> };
      deals: { Row: Deal; Insert: Partial<Deal>; Update: Partial<Deal> };
      failed_payments: {
        Row: FailedPayment;
        Insert: Partial<FailedPayment>;
        Update: Partial<FailedPayment>;
      };
      team_members: {
        Row: TeamMember;
        Insert: Partial<TeamMember>;
        Update: Partial<TeamMember>;
      };
      tab_permissions: {
        Row: TabPermission;
        Insert: Partial<TabPermission>;
        Update: Partial<TabPermission>;
      };
      eod_reports: { Row: EodReport; Insert: Partial<EodReport>; Update: Partial<EodReport> };
      ad_metrics: { Row: AdMetric; Insert: Partial<AdMetric>; Update: Partial<AdMetric> };
      youtube_metrics: {
        Row: YoutubeMetric;
        Insert: Partial<YoutubeMetric>;
        Update: Partial<YoutubeMetric>;
      };
      expenses: { Row: Expense; Insert: Partial<Expense>; Update: Partial<Expense> };
      client_settings: {
        Row: ClientSetting;
        Insert: Partial<ClientSetting>;
        Update: Partial<ClientSetting>;
      };
      webhook_logs: {
        Row: WebhookLog;
        Insert: Partial<WebhookLog>;
        Update: Partial<WebhookLog>;
      };
      sync_state: { Row: SyncState; Insert: Partial<SyncState>; Update: Partial<SyncState> };
    };
  };
}

export interface Lead {
  id: string;
  email: string | null;
  phone: string | null;
  first_name: string | null;
  last_name: string | null;
  lead_utm_source: string | null;
  lead_utm_medium: string | null;
  lead_utm_campaign: string | null;
  lead_utm_content: string | null;
  lead_utm_term: string | null;
  source_form: string | null;
  budget_band: string | null;
  qualified: boolean;
  premium: boolean;
  close_lead_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Booking {
  id: string;
  lead_id: string;
  calendly_event_id: string | null;
  event_type: string | null;
  booked_at: string;
  scheduled_for: string;
  cancelled_at: string | null;
  no_show_at: string | null;
  closer_id: string | null;
  setter_id: string | null;
  booking_utm_source: string | null;
  booking_utm_medium: string | null;
  booking_utm_campaign: string | null;
  booking_utm_content: string | null;
}

export interface Payment {
  id: string;
  lead_id: string | null;
  processor: "stripe" | "whop" | "pim" | "manual";
  processor_payment_id: string | null;
  total_amount: number;
  net_amount: number;
  currency: string;
  paid_at: string;
  closer_id: string | null;
  setter_id: string | null;
  created_at: string;
}

export interface Deal {
  id: string;
  lead_id: string;
  booking_id: string | null;
  program: string | null;
  total_contract_value: number;
  currency: string;
  payment_plan: PaymentPlanItem[];
  status: "on_track" | "behind" | "completed" | "written_off";
  closed_at: string;
  closer_id: string;
  setter_id: string | null;
}

export interface PaymentPlanItem {
  due_date: string;
  amount: number;
  status: "pending" | "paid" | "failed";
}

export interface FailedPayment {
  id: string;
  deal_id: string | null;
  lead_id: string;
  processor: "stripe" | "whop";
  attempted_amount: number;
  failure_reason: string | null;
  attempt_number: number;
  failed_at: string;
  status: "outstanding" | "resolved" | "written_off";
  resolved_at: string | null;
}

export interface TeamMember {
  id: string;
  auth_user_id: string;
  name: string;
  email: string;
  role: Role;
  status: "active" | "inactive";
  joined_at: string;
  commission_rate: number | null;
  calendly_utm_link: string | null;
}

export interface TabPermission {
  team_member_id: string;
  tab_key: TabKey;
  granted: boolean;
}

export interface EodReport {
  id: string;
  team_member_id: string;
  role: Role;
  report_date: string;
  payload: Record<string, unknown>;
  submitted_at: string;
}

export interface AdMetric {
  id: string;
  platform: "meta" | "google";
  campaign_id: string | null;
  campaign_name: string | null;
  ad_set_id: string | null;
  ad_set_name: string | null;
  ad_id: string | null;
  ad_name: string | null;
  date: string;
  spend: number;
  impressions: number;
  reach: number;
  results: number;
  cost_per_result: number | null;
}

export interface YoutubeMetric {
  id: string;
  video_id: string;
  video_title: string | null;
  date: string;
  views: number;
  published_at: string | null;
}

export interface Expense {
  id: string;
  category: "software" | "staff" | "variable";
  description: string;
  amount: number;
  currency: string;
  month: string;
  is_recurring: boolean;
}

export interface ClientSetting {
  key: string;
  value: unknown;
}

export interface WebhookLog {
  id: string;
  source: string;
  event_type: string | null;
  payload: Record<string, unknown>;
  processed_at: string;
  success: boolean;
  error: string | null;
}

export interface SyncState {
  source: string;
  last_run_at: string;
  last_success_at: string | null;
  last_error: string | null;
}
