import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { PageHeader } from "@/components/PageHeader";
import type { ClientSetting } from "@/types/database";

export default function Settings() {
  const { data, isLoading, error } = useQuery({
    queryKey: ["client-settings"],
    queryFn: async (): Promise<ClientSetting[]> => {
      const { data, error } = await supabase
        .from("client_settings")
        .select("*")
        .order("key");
      if (error) throw error;
      return data ?? [];
    },
  });

  return (
    <>
      <PageHeader
        title="Settings"
        description="Per-client configuration. Edit via Supabase Studio for now."
      />

      {error && (
        <div className="mb-4 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          {(error as Error).message}
        </div>
      )}

      <div className="rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-2">Key</th>
              <th className="px-4 py-2">Value</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={2} className="px-4 py-6 text-center text-muted-foreground">
                  Loading…
                </td>
              </tr>
            )}
            {data?.map((s) => (
              <tr key={s.key} className="border-t">
                <td className="px-4 py-2 font-mono text-xs">{s.key}</td>
                <td className="px-4 py-2 font-mono text-xs">
                  {JSON.stringify(s.value)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
