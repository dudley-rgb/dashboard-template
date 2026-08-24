import { adminClient } from "./supabase.ts";

export async function getSyncSince(source: string, fallback: Date): Promise<Date> {
  const sb = adminClient();
  const { data } = await sb
    .from("sync_state")
    .select("last_success_at")
    .eq("source", source)
    .maybeSingle();
  if (data?.last_success_at) return new Date(data.last_success_at);
  return fallback;
}
