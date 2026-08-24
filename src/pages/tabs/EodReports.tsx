import { PlaceholderTab } from "@/components/PlaceholderTab";

export default function EodReports() {
  return (
    <PlaceholderTab
      title="EOD Reports"
      description="Browse EOD submissions by role + person + date."
      bullets={[
        "Three sub-tabs: Closers · Phone Setters · DM Setters",
        "Closer fields: calls on calendar, cancelled, live, offers made, deposits, closes, cash, struggles, notes",
        "Form schema is owned per-role — render `payload` JSON dynamically",
      ]}
    />
  );
}
