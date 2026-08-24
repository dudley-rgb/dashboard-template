import { PlaceholderTab } from "@/components/PlaceholderTab";

export default function ClientCRM() {
  return (
    <PlaceholderTab
      title="Client CRM"
      description="The client's own customers — populated from Deal Form submissions."
      bullets={[
        "KPI cards: Total Clients, On Track, Behind/Overdue, Outstanding Balance",
        "Per-customer card with collapsible installment schedule + progress bar",
        "Status auto-derived (on_track / behind / completed) from payment_plan",
        "Lead matching by email or phone — never duplicate",
      ]}
    />
  );
}
