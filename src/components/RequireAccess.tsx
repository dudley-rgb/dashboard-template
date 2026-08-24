import { Navigate } from "react-router-dom";
import { useUser, hasTabAccess } from "@/hooks/useUser";
import { useAuthSession } from "@/hooks/useAuthSession";
import type { TabKey } from "@/types/database";

interface Props {
  tab?: TabKey;
  children: React.ReactNode;
}

export function RequireAccess({ tab, children }: Props) {
  const { session, loading: sessionLoading } = useAuthSession();
  const { data: user, isLoading: userLoading } = useUser();

  if (sessionLoading || userLoading) {
    return (
      <div className="flex h-screen items-center justify-center text-muted-foreground">
        Loading…
      </div>
    );
  }

  if (!session) return <Navigate to="/login" replace />;
  if (!user) return <Navigate to="/no-access" replace />;
  if (tab && !hasTabAccess(user, tab)) return <Navigate to="/no-access" replace />;

  return <>{children}</>;
}
