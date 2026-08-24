// Deal Form webhook — submitted by closer post-close.
// Spec: BUILD_SOP.md §8

import { corsHeaders } from "../_shared/cors.ts";
import { adminClient, logWebhook } from "../_shared/supabase.ts";

const SOURCE = "deal_form";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const body = await req.text();
  const expected = Deno.env.get("DEAL_FORM_SECRET");
  const provided = req.headers.get("x-deal-form-secret");
  if (expected && provided !== expected) {
    return new Response("Unauthorized", { status: 401 });
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(body);
    const sb = adminClient();
    void sb;
    // TODO: lookup lead by email/phone, insert into deals,
    // update bookings.closer_id/setter_id from payload.

    await logWebhook(SOURCE, "deal_submission", payload, { success: true });
    return new Response("OK", { headers: corsHeaders });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await logWebhook(SOURCE, null, payload, { success: false, error: msg });
    return new Response(msg, { status: 500 });
  }
});
