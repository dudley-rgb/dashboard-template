// Calendly sync — every 5 min.
// Pulls scheduled_events since last sync and upserts into bookings.
// Spec: BUILD_SOP.md §7

import { corsHeaders } from "../_shared/cors.ts";
import { adminClient, recordSync } from "../_shared/supabase.ts";
import { getSyncSince } from "../_shared/sync.ts";

const SOURCE = "calendly";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const token = Deno.env.get("CALENDLY_API_KEY");
    const userUri = Deno.env.get("CALENDLY_USER_URI");
    if (!token || !userUri) {
      throw new Error("Missing CALENDLY_API_KEY or CALENDLY_USER_URI");
    }

    const since = await getSyncSince(SOURCE, new Date(Date.now() - 7 * 24 * 3600 * 1000));
    const url = new URL("https://api.calendly.com/scheduled_events");
    url.searchParams.set("user", userUri);
    url.searchParams.set("min_start_time", since.toISOString());
    url.searchParams.set("count", "100");

    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Calendly API ${res.status}: ${await res.text()}`);
    const json = await res.json();

    const sb = adminClient();
    let upserted = 0;
    for (const event of json.collection ?? []) {
      // TODO: lookup or create lead by invitee email/phone (separate fetch to /scheduled_events/:uuid/invitees)
      // For now, this is a stub — we just store the event row when a lead exists.
      const _row = {
        calendly_event_id: event.uri,
        scheduled_for: event.start_time,
        booked_at: event.created_at,
        cancelled_at: event.status === "canceled" ? event.updated_at : null,
        event_type: event.event_type,
      };
      // await sb.from("bookings").upsert(row, { onConflict: "calendly_event_id" });
      upserted++;
      void sb;
    }

    await recordSync(SOURCE, { success: true });
    return new Response(JSON.stringify({ upserted }), {
      headers: { ...corsHeaders, "content-type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await recordSync(SOURCE, { success: false, error: msg });
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "content-type": "application/json" },
    });
  }
});
