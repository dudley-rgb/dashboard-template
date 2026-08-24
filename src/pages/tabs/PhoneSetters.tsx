import { PlaceholderTab } from "@/components/PlaceholderTab";

export default function PhoneSetters() {
  return (
    <PlaceholderTab
      title="Phone Setters"
      description="Per-phone-setter performance, including the two complex Close-derived metrics."
      bullets={[
        "Avg triage speed = mean(first call attempt − booking time) for IG/PS bookings",
        "Avg speed to lead = mean(first call attempt − lead creation) for non-booked leads",
        "Standard: cash, calls made, pickups, booked calls, show/close rate",
        "Validates UTM presence on bookings to prevent orphaned phone-set deals",
      ]}
    />
  );
}
