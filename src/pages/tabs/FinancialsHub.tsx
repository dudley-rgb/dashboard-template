import { PlaceholderTab } from "@/components/PlaceholderTab";

export default function FinancialsHub() {
  return (
    <PlaceholderTab
      title="Financials Hub"
      description="Gross + net revenue, expenses, profit share. The real P&L."
      bullets={[
        "Cash collected (incl VAT) → after fees → after VAT (the true revenue line)",
        "VAT order: gross − fees ÷ 1.2 (NOT gross ÷ 1.2)",
        "Expenses: software + staff (recurring) + variable (per-month)",
        "Gross Profit, Scaling Offers 25% share, Client Net Profit",
      ]}
    />
  );
}
