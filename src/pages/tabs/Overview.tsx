import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { PageHeader } from "@/components/PageHeader";
import { formatCurrency, formatNumber, formatPercent } from "@/lib/format";

interface OverviewCounts {
  calls_completed: number;
  live_calls: number;
  no_shows: number;
  cancelled: number;
  deals: number;
  booked: number;
}

export default function Overview() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["overview-counts"],
    queryFn: async (): Promise<OverviewCounts> => {
      const { data, error } = await supabase
        .from("v_overview_counts")
        .select("*")
        .maybeSingle();
      if (error) throw error;
      return (
        data ?? {
          calls_completed: 0,
          live_calls: 0,
          no_shows: 0,
          cancelled: 0,
          deals: 0,
          booked: 0,
        }
      );
    },
  });

  const showRate =
    data && data.booked - data.cancelled > 0
      ? data.live_calls / (data.booked - data.cancelled)
      : null;
  const closeRate =
    data && data.live_calls > 0 ? data.deals / data.live_calls : null;

  return (
    <>
      <PageHeader
        title="Overview"
        description="Cash collected, calls, deals — top of the funnel to close."
      />

      {error && (
        <div className="mb-4 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          {(error as Error).message}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
        <Kpi label="Cash Collected" value={formatCurrency(0)} hint="Wire payments sync" />
        <Kpi label="Deals Closed" value={isLoading ? "…" : formatNumber(data?.deals)} />
        <Kpi label="Booked Calls" value={isLoading ? "…" : formatNumber(data?.booked)} />
        <Kpi label="Live Calls" value={isLoading ? "…" : formatNumber(data?.live_calls)} />
        <Kpi label="No Shows" value={isLoading ? "…" : formatNumber(data?.no_shows)} />
        <Kpi label="Cancelled" value={isLoading ? "…" : formatNumber(data?.cancelled)} />
        <Kpi label="Show Rate" value={formatPercent(showRate)} />
        <Kpi label="Close Rate" value={formatPercent(closeRate)} />
      </div>

      <p className="mt-8 text-xs text-muted-foreground">
        Filters, ad/organic split, recent payments, and recent bookings come online once
        Calendly + Stripe sync jobs are wired. See spec §1 (Overview) for full layout.
      </p>
    </>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}
