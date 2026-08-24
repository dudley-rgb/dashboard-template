import { Routes, Route, Navigate } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { RequireAccess } from "@/components/RequireAccess";
import Login from "@/pages/Login";
import NoAccess from "@/pages/NoAccess";
import Overview from "@/pages/tabs/Overview";
import Closers from "@/pages/tabs/Closers";
import DMSetters from "@/pages/tabs/DMSetters";
import PhoneSetters from "@/pages/tabs/PhoneSetters";
import AdsTracking from "@/pages/tabs/AdsTracking";
import YoutubeTracking from "@/pages/tabs/YoutubeTracking";
import ClientCRM from "@/pages/tabs/ClientCRM";
import Commissions from "@/pages/tabs/Commissions";
import FinancialsHub from "@/pages/tabs/FinancialsHub";
import EodReports from "@/pages/tabs/EodReports";
import Payments from "@/pages/tabs/Payments";
import FailedPayments from "@/pages/tabs/FailedPayments";
import TeamMembers from "@/pages/tabs/TeamMembers";
import Settings from "@/pages/tabs/Settings";

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/no-access" element={<NoAccess />} />

      <Route element={<RequireAccess><Layout /></RequireAccess>}>
        <Route index element={<RequireAccess tab="overview"><Overview /></RequireAccess>} />
        <Route path="closers" element={<RequireAccess tab="closers"><Closers /></RequireAccess>} />
        <Route path="dm-setters" element={<RequireAccess tab="dm_setters"><DMSetters /></RequireAccess>} />
        <Route path="phone-setters" element={<RequireAccess tab="phone_setters"><PhoneSetters /></RequireAccess>} />
        <Route path="ads-tracking" element={<RequireAccess tab="ads_tracking"><AdsTracking /></RequireAccess>} />
        <Route path="youtube-tracking" element={<RequireAccess tab="youtube_tracking"><YoutubeTracking /></RequireAccess>} />
        <Route path="client-crm" element={<RequireAccess tab="client_crm"><ClientCRM /></RequireAccess>} />
        <Route path="commissions" element={<RequireAccess tab="commissions"><Commissions /></RequireAccess>} />
        <Route path="financials-hub" element={<RequireAccess tab="financials_hub"><FinancialsHub /></RequireAccess>} />
        <Route path="eod-reports" element={<RequireAccess tab="eod_reports"><EodReports /></RequireAccess>} />
        <Route path="payments" element={<RequireAccess tab="payments"><Payments /></RequireAccess>} />
        <Route path="failed-payments" element={<RequireAccess tab="failed_payments"><FailedPayments /></RequireAccess>} />
        <Route path="team-members" element={<RequireAccess tab="team_members"><TeamMembers /></RequireAccess>} />
        <Route path="settings" element={<RequireAccess tab="settings"><Settings /></RequireAccess>} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
