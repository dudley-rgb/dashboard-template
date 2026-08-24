import { PlaceholderTab } from "@/components/PlaceholderTab";

export default function Commissions() {
  return (
    <PlaceholderTab
      title="Commissions"
      description="Per-person commissions with role-aware base + UK VAT handling."
      bullets={[
        "Closer = 10%, phone setter = 5%, DM setter = 5% of commission base",
        "PIM commission base = net amount PIM deposits (NOT 0.85 × gross)",
        "UK clients: divide by 1.2 to remove VAT before applying rate",
        "Filter by month + drill into per-person rows",
      ]}
    />
  );
}
