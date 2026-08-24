import { PlaceholderTab } from "@/components/PlaceholderTab";

export default function AdsTracking() {
  return (
    <PlaceholderTab
      title="Ads Tracking"
      description="Meta + Google ad spend joined with cash collected via UTM attribution."
      bullets={[
        "Top KPIs: spend, impressions, reach, results, cost per result",
        "Funnel: leads, booked calls, show rate, close rate, cancellation rate",
        "Drill: by campaign → ad set → ad. Sort by cash collected (Meta can't show this)",
        "ROAS column: cash collected ÷ spend",
      ]}
    />
  );
}
