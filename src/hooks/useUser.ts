import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { TeamMember, TabPermission, TabKey } from "@/types/database";

export interface CurrentUser extends TeamMember {
  permissions: TabPermission[];
}

export function useUser() {
  return useQuery<CurrentUser | null>({
    queryKey: ["currentUser"],
    queryFn: async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return null;

      const { data: member, error } = await supabase
        .from("team_members")
        .select("*, tab_permissions(*)")
        .eq("auth_user_id", user.id)
        .maybeSingle();

      if (error) throw error;
      if (!member) return null;

      const { tab_permissions, ...rest } = member as TeamMember & {
        tab_permissions: TabPermission[];
      };
      return { ...rest, permissions: tab_permissions ?? [] };
    },
  });
}

export function hasTabAccess(user: CurrentUser | null | undefined, tab: TabKey): boolean {
  if (!user) return false;
  if (user.role === "admin") return true;
  return user.permissions.some((p) => p.tab_key === tab && p.granted);
}
