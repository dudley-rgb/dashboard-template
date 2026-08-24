// deno-lint-ignore-file no-explicit-any
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export function adminClient(): any {
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function recordSync(
  source: string,
  result: { success: boolean; error?: string },
) {
  const sb = adminClient();
  await sb.from("sync_state").upsert({
    source,
    last_run_at: new Date().toISOString(),
    last_success_at: result.success ? new Date().toISOString() : undefined,
    last_error: result.error ?? null,
  });
}

export async function logWebhook(
  source: string,
  eventType: string | null,
  payload: unknown,
  result: { success: boolean; error?: string },
) {
  const sb = adminClient();
  await sb.from("webhook_logs").insert({
    source,
    event_type: eventType,
    payload,
    success: result.success,
    error: result.error ?? null,
  });
}
