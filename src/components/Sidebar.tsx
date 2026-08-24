import { NavLink } from "react-router-dom";
import { useUser, hasTabAccess } from "@/hooks/useUser";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import type { TabKey } from "@/types/database";

interface NavItem {
  to: string;
  label: string;
  tab: TabKey;
}

const DASHBOARDS: NavItem[] = [
  { to: "/", label: "Overview", tab: "overview" },
  { to: "/closers", label: "Closers", tab: "closers" },
  { to: "/dm-setters", label: "DM Setters", tab: "dm_setters" },
  { to: "/phone-setters", label: "Phone Setters", tab: "phone_setters" },
  { to: "/ads-tracking", label: "Ads Tracking", tab: "ads_tracking" },
  { to: "/youtube-tracking", label: "YouTube Tracking", tab: "youtube_tracking" },
  { to: "/client-crm", label: "Client CRM", tab: "client_crm" },
  { to: "/commissions", label: "Commissions", tab: "commissions" },
  { to: "/financials-hub", label: "Financials Hub", tab: "financials_hub" },
];

const MANAGEMENT: NavItem[] = [
  { to: "/eod-reports", label: "EOD Reports", tab: "eod_reports" },
  { to: "/payments", label: "Payments", tab: "payments" },
  { to: "/failed-payments", label: "Failed Payments", tab: "failed_payments" },
  { to: "/team-members", label: "Team Members", tab: "team_members" },
  { to: "/settings", label: "Settings", tab: "settings" },
];

export function Sidebar() {
  const { data: user } = useUser();

  return (
    <aside className="flex h-screen w-60 flex-col border-r bg-card">
      <div className="flex h-14 items-center border-b px-4">
        <span className="text-sm font-semibold">Sales Dashboard</span>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-4">
        <Section title="Dashboards" items={DASHBOARDS} user={user} />
        <Section title="Management" items={MANAGEMENT} user={user} />
      </nav>

      <div className="border-t p-3 text-xs">
        {user && (
          <div className="mb-2">
            <div className="font-medium">{user.name}</div>
            <div className="text-muted-foreground">{user.role}</div>
          </div>
        )}
        <button
          onClick={() => supabase.auth.signOut()}
          className="w-full rounded-md border px-2 py-1 text-xs hover:bg-accent"
        >
          Sign out
        </button>
      </div>
    </aside>
  );
}

function Section({
  title,
  items,
  user,
}: {
  title: string;
  items: NavItem[];
  user: ReturnType<typeof useUser>["data"];
}) {
  const visible = items.filter((i) => hasTabAccess(user, i.tab));
  if (visible.length === 0) return null;

  return (
    <div className="mb-4">
      <div className="px-2 pb-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {title}
      </div>
      {visible.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === "/"}
          className={({ isActive }) =>
            cn(
              "block rounded-md px-2 py-1.5 text-sm",
              isActive
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground",
            )
          }
        >
          {item.label}
        </NavLink>
      ))}
    </div>
  );
}
