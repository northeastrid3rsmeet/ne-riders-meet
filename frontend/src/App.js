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
            <Route path="/admin" element={<Private staff><AdminLayout /></Private>}>
              <Route index element={<AdminDashboard />} />
              <Route path="/admin/verification" element={<AdminRegistrations queue />} />
              <Route path="/admin/registrations" element={<AdminRegistrations />} />
              <Route path="/admin/payments" element={<AdminPayments />} />
              <Route path="/admin/gate" element={<GateScanner />} />
              <Route path="/admin/events" element={<AdminEvents />} />
              <Route path="/admin/clubs" element={<AdminClubs />} />
              <Route path="/admin/members" element={<AdminMembers />} />
              <Route path="/admin/content" element={<AdminContent />} />
              <Route path="/admin/templates" element={<AdminTemplates />} />
              <Route path="/admin/store" element={<AdminStore />} />
              <Route path="/admin/transfers" element={<AdminTransfers />} />
              <Route path="/admin/emails" element={<AdminEmails />} />
              <Route path="/admin/club-logins" element={<AdminClubLogins />} />
              <Route path="/admin/support" element={<AdminSupport />} />
              <Route path="/admin/reports" element={<AdminReports />} />
              <Route path="/admin/downloads" element={<AdminDownloads />} />
              <Route path="/admin/audit" element={<AdminAudit />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
        <Toaster richColors position="top-center" />
      </BrowserRouter>
    </AuthProvider>
  );
}
