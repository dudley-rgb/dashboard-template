import { PlaceholderTab } from "@/components/PlaceholderTab";

export default function Payments() {
  return (
    <PlaceholderTab
      title="Payments"
      description="Ledger of every payment from every processor."
      bullets={[
        "Columns: paid at, name, email, total, net, processor, closer, setter",
        "Filters: closer, setter, date range, sort newest first, export CSV",
        "Edit modal: reassign closer/setter, edit total amount",
        "Net amount = post-fees only (NOT post-VAT)",
      ]}
    />
  );
}
