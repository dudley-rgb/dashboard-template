import { PlaceholderTab } from "@/components/PlaceholderTab";

export default function YoutubeTracking() {
  return (
    <PlaceholderTab
      title="YouTube Tracking"
      description="Per-video views joined with cash collected via utm_campaign = video title."
      bullets={[
        "Top KPIs filterable by date — views, cash, deals, $/view, $/lead",
        "Stats by Video table — sort by cash or by $/view efficiency",
        "Tracking link generator: input video title → outputs UTM-tagged URL",
        "Admin sets vsl_base_url once in client_settings",
      ]}
    />
  );
}
