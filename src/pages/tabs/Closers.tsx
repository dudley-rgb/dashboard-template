import { PlaceholderTab } from "@/components/PlaceholderTab";

export default function Closers() {
  return (
    <PlaceholderTab
      title="Closers"
      description="Per-closer scoreboard with cash, deals, show rate, close rate, cash per call on calendar."
      bullets={[
        "Reads from bookings + payments + deals, sliced by closer_id",
        "Cash per call on calendar = Cash ÷ (Live Calls + No Shows)",
        "Daily cash bar chart (Recharts)",
      ]}
    />
  );
}
