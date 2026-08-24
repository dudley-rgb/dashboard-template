// EOD form webhook — closer / phone setter / DM setter end-of-day reports.
// Spec: BUILD_SOP.md §8

import { corsHeaders } from "../_shared/cors.ts";
import { adminClient, logWebhook } from "../_shared/supabase.ts";

const SOURCE = "eod_form";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const body = await req.text();
  const expected = Deno.env.get("EOD_FORM_SECRET");
  const provided = req.headers.get("x-eod-form-secret");
  if (expected && provided !== expected) {
    return new Response("Unauthorized", { status: 401 });
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(body);
    const sb = adminClient();
    void sb;
    // TODO: resolve team_member_id by email, insert eod_reports
    // (team_member_id, role, report_date, payload) with conflict on (team_member_id, report_date).

    await logWebhook(SOURCE, "eod_submission", payload, { success: true });
    return new Response("OK", { headers: corsHeaders });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await logWebhook(SOURCE, null, payload, { success: false, error: msg });
    return new Response(msg, { status: 500 });
  }
});
