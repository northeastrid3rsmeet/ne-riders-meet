import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/context/AuthContext";
import SiteLayout from "@/components/SiteLayout";
import { Guest, Private } from "@/components/RouteGuards";
import Landing from "@/pages/Landing";
import { ForgotPassword, Login } from "@/pages/Auth";
import SignupPage from "@/pages/Signup";
import Profile from "@/pages/Profile";
import DigitalId from "@/pages/DigitalId";
import Register from "@/pages/Register";
import { BookingDetail, Bookings, RegistrationConfirmed } from "@/pages/Bookings";
import Help, { HelpArticle } from "@/pages/Help";
import { ClubDetail, Clubs } from "@/pages/ClubsPages";
import AdminSupport, { AdminTransfers } from "@/pages/admin/AdminCommunity";
import AdminEmails from "@/pages/admin/AdminEmails";
import AdminClubLogins from "@/pages/admin/AdminClubLogins";
import AdminLayout from "@/pages/admin/AdminLayout";
import AdminDashboard from "@/pages/admin/AdminDashboard";
import AdminRegistrations from "@/pages/admin/AdminRegistrations";
import AdminPayments from "@/pages/admin/AdminPayments";
import AdminEvents from "@/pages/admin/AdminEvents";
import AdminClubs from "@/pages/admin/AdminClubs";
import AdminMembers from "@/pages/admin/AdminMembers";
import AdminContent, { AdminAudit, AdminReports } from "@/pages/admin/AdminContent";
import AdminTemplates from "@/pages/admin/AdminTemplates";
import AdminLiveChat from "@/pages/admin/AdminLiveChat";
import AdminStore from "@/pages/admin/AdminStore";
import AdminDownloads from "@/pages/admin/AdminDownloads";
import Store from "@/pages/Store";
import GateScanner from "@/pages/admin/GateScanner";
import Gallery from "@/pages/Gallery";
import Sponsors from "@/pages/Sponsors";
import Rides from "@/pages/Rides";
import RideDetail from "@/pages/RideDetail";
import { ClubApprovals, RegisterClub } from "@/pages/ClubRegistration";
import SosMonitor from "@/pages/SosMonitor";

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<SiteLayout />}>
            <Route index element={<Landing />} />
            <Route path="/login" element={<Guest><Login /></Guest>} />
            <Route path="/forgot-password" element={<Guest><ForgotPassword /></Guest>} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/help" element={<Help />} />
            <Route path="/help/:slug" element={<HelpArticle />} />
            <Route path="/gallery" element={<Gallery />} />
            <Route path="/sponsors" element={<Sponsors />} />
            <Route path="/clubs" element={<Clubs />} />
            <Route path="/clubs/:id" element={<ClubDetail />} />
            <Route path="/profile" element={<Private><Profile /></Private>} />
            <Route path="/id-card" element={<Private><DigitalId /></Private>} />
            <Route path="/register" element={<Private><Register /></Private>} />
            <Route path="/store" element={<Store />} />
            <Route path="/bookings" element={<Private><Bookings /></Private>} />
            <Route path="/bookings/:id/confirmed" element={<Private><RegistrationConfirmed /></Private>} />
            <Route path="/bookings/:id" element={<Private><BookingDetail /></Private>} />
            <Route path="/rides" element={<Rides />} />
            <Route path="/rides/:id" element={<RideDetail />} />
            <Route path="/register-club" element={<RegisterClub />} />
            <Route path="/club-approvals" element={<Private><ClubApprovals /></Private>} />
            <Route path="/sos-monitor" element={<Private staff><SosMonitor /></Private>} />
            <Route path="/gate" element={<Private staff><div className="px-4 py-6"><GateScanner /></div></Private>} />
            <Route path="/admin" element={<Private staff><AdminLayout><AdminDashboard /></AdminLayout></Private>} />
            <Route path="/admin/verification" element={<Private staff><AdminLayout><AdminRegistrations queue /></AdminLayout></Private>} />
            <Route path="/admin/registrations" element={<Private staff><AdminLayout><AdminRegistrations /></AdminLayout></Private>} />
            <Route path="/admin/payments" element={<Private staff><AdminLayout><AdminPayments /></AdminLayout></Private>} />
            <Route path="/admin/gate" element={<Private staff><AdminLayout><GateScanner /></AdminLayout></Private>} />
            <Route path="/admin/events" element={<Private staff><AdminLayout><AdminEvents /></AdminLayout></Private>} />
            <Route path="/admin/clubs" element={<Private staff><AdminLayout><AdminClubs /></AdminLayout></Private>} />
            <Route path="/admin/members" element={<Private staff><AdminLayout><AdminMembers /></AdminLayout></Private>} />
            <Route path="/admin/content" element={<Private staff><AdminLayout><AdminContent /></AdminLayout></Private>} />
            <Route path="/admin/templates" element={<Private staff><AdminLayout><AdminTemplates /></AdminLayout></Private>} />
            <Route path="/admin/live-chat" element={<Private staff><AdminLayout><AdminLiveChat /></AdminLayout></Private>} />
            <Route path="/admin/store" element={<Private staff><AdminLayout><AdminStore /></AdminLayout></Private>} />
            <Route path="/admin/transfers" element={<Private staff><AdminLayout><AdminTransfers /></AdminLayout></Private>} />
            <Route path="/admin/emails" element={<Private staff><AdminLayout><AdminEmails /></AdminLayout></Private>} />
            <Route path="/admin/club-logins" element={<Private staff><AdminLayout><AdminClubLogins /></AdminLayout></Private>} />
            <Route path="/admin/support" element={<Private staff><AdminLayout><AdminSupport /></AdminLayout></Private>} />
            <Route path="/admin/reports" element={<Private staff><AdminLayout><AdminReports /></AdminLayout></Private>} />
            <Route path="/admin/downloads" element={<Private staff><AdminLayout><AdminDownloads /></AdminLayout></Private>} />
            <Route path="/admin/audit" element={<Private staff><AdminLayout><AdminAudit /></AdminLayout></Private>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
        <Toaster richColors position="top-center" />
      </BrowserRouter>
    </AuthProvider>
  );
}
