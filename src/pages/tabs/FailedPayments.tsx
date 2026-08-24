import { PlaceholderTab } from "@/components/PlaceholderTab";

export default function FailedPayments() {
  return (
    <PlaceholderTab
      title="Failed Payments"
      description="Recovery queue for missed installments (Stripe + Whop only)."
      bullets={[
        "PIM excluded — they handle their own collections",
        "Triggered by processor webhook — flips lead status in Close to 'Behind'",
        "Recovery actions: mark Resolved (paid) or Write Off (uncollectable)",
      ]}
    />
  );
}
