import { useNavigate } from "react-router-dom";
import { supabase } from "@/lib/supabase";

export default function NoAccess() {
  const navigate = useNavigate();

  async function signOut() {
    await supabase.auth.signOut();
    navigate("/login", { replace: true });
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-4 text-center">
      <h1 className="text-2xl font-semibold">No access</h1>
      <p className="max-w-md text-muted-foreground">
        Your account isn't on the team list, or you don't have permission for this page. Ask
        an admin to grant access.
      </p>
      <button
        onClick={signOut}
        className="mt-4 rounded-md border px-4 py-2 text-sm font-medium hover:bg-accent"
      >
        Sign out
      </button>
    </div>
  );
}
