import { PlaceholderTab } from "@/components/PlaceholderTab";

export default function DMSetters() {
  return (
    <PlaceholderTab
      title="DM Setters"
      description="Per-DM-setter performance. Mix of live data (bookings, attribution) + EOD-reported metrics."
      bullets={[
        "Live: cash collected, revenue, booked calls, no shows, cancelled (UTM-attributed)",
        "EOD: DMs sent, conversations started, links sent, hours worked",
        "No Instagram API for activity — EOD form is the source of truth",
      ]}
    />
  );
}
