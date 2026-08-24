// Typeform lead webhook — receives organic + paid lead-form submissions.
// Spec: BUILD_SOP.md §8

import { corsHeaders } from "../_shared/cors.ts";
import { adminClient, logWebhook } from "../_shared/supabase.ts";

const SOURCE = "typeform";

async function verifySignature(body: string, signature: string | null): Promise<boolean> {
  const secret = Deno.env.get("TYPEFORM_SECRET");
  if (!secret) return true; // dev mode — set secret in production
  if (!signature) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  const expected =
    "sha256=" +
    btoa(String.fromCharCode(...new Uint8Array(sig)));
  return signature === expected;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const body = await req.text();
  const signature = req.headers.get("typeform-signature");

  if (!(await verifySignature(body, signature))) {
    return new Response("Unauthorized", { status: 401 });
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(body);
    const sb = adminClient();

    // TODO: extract email/phone/UTMs from payload.form_response.answers
    // and upsert into leads with onConflict on email.
    void sb;

    await logWebhook(SOURCE, (payload as Record<string, string>).event_type ?? null, payload, {
      success: true,
    });
    return new Response("OK", { headers: corsHeaders });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await logWebhook(SOURCE, null, payload, { success: false, error: msg });
    return new Response(msg, { status: 500 });
  }
});
