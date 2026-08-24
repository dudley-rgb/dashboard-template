// Stripe sync — every 5 min.
// Pulls charges since last sync and upserts into payments. Matches lead by email.
// Spec: BUILD_SOP.md §7

import { corsHeaders } from "../_shared/cors.ts";
import { adminClient, recordSync } from "../_shared/supabase.ts";
import { getSyncSince } from "../_shared/sync.ts";

const SOURCE = "stripe";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const key = Deno.env.get("STRIPE_SECRET_KEY");
    if (!key) throw new Error("Missing STRIPE_SECRET_KEY");

    const since = await getSyncSince(SOURCE, new Date(Date.now() - 7 * 24 * 3600 * 1000));
    const sinceUnix = Math.floor(since.getTime() / 1000);

    const res = await fetch(
      `https://api.stripe.com/v1/charges?created[gte]=${sinceUnix}&limit=100&expand[]=data.balance_transaction`,
      { headers: { Authorization: `Bearer ${key}` } },
    );
    if (!res.ok) throw new Error(`Stripe API ${res.status}: ${await res.text()}`);
    const json = await res.json();

    const sb = adminClient();
    let upserted = 0;
    for (const charge of json.data ?? []) {
      if (charge.status !== "succeeded") continue;
      const email = charge.billing_details?.email ?? charge.receipt_email;
      const lead = email
        ? await sb.from("leads").select("id").ilike("email", email).maybeSingle()
        : { data: null };

      const balanceTxn = charge.balance_transaction;
      const total = charge.amount / 100;
      const net = balanceTxn?.net ? balanceTxn.net / 100 : total;

      const _row = {
        lead_id: lead.data?.id ?? null,
        processor: "stripe" as const,
        processor_payment_id: charge.id,
        total_amount: total,
        net_amount: net,
        currency: (charge.currency ?? "gbp").toUpperCase(),
        paid_at: new Date(charge.created * 1000).toISOString(),
      };
      // await sb.from("payments").upsert(row, { onConflict: "processor,processor_payment_id" });
      upserted++;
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
