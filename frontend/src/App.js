import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import SiteLayout from "@/components/SiteLayout";
import { Spinner } from "@/components/common";
import Landing from "@/pages/Landing";
import { ForgotPassword, Login, Signup } from "@/pages/Auth";
import Profile from "@/pages/Profile";
import DigitalId from "@/pages/DigitalId";
import Register from "@/pages/Register";
import { BookingDetail, Bookings } from "@/pages/Bookings";
import { Help, HelpArticle } from "@/pages/Public";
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
import GateScanner from "@/pages/admin/GateScanner";
import Rides from "@/pages/Rides";
import RideDetail from "@/pages/RideDetail";
import { ClubApprovals, RegisterClub } from "@/pages/ClubRegistration";
import SosMonitor from "@/pages/SosMonitor";

function Private({ children, staff = false }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (staff && !user.roles?.length) return <Navigate to="/profile" replace />;
  return children;
}

function Guest({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  return user ? <Navigate to="/profile" replace /> : children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<SiteLayout />}>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Guest><Login /></Guest>} />
            <Route path="/forgot-password" element={<Guest><ForgotPassword /></Guest>} />
            <Route path="/signup" element={<Guest><Signup /></Guest>} />
            <Route path="/help" element={<Help />} />
            <Route path="/help/:slug" element={<HelpArticle />} />
            <Route path="/clubs" element={<Clubs />} />
            <Route path="/clubs/:id" element={<ClubDetail />} />
            <Route path="/profile" element={<Private><Profile /></Private>} />
            <Route path="/id-card" element={<Private><DigitalId /></Private>} />
            <Route path="/register" element={<Private><Register /></Private>} />
            <Route path="/bookings" element={<Private><Bookings /></Private>} />
            <Route path="/bookings/:id" element={<Private><BookingDetail /></Private>} />
            <Route path="/rides" element={<Rides />} />
            <Route path="/rides/:id" element={<RideDetail />} />
            <Route path="/register-club" element={<RegisterClub />} />
            <Route path="/club-approvals" element={<Private><ClubApprovals /></Private>} />
            <Route path="/sos-monitor" element={<Private staff><SosMonitor /></Private>} />
            <Route path="/gate" element={<Private staff><div className="px-4 py-6"><GateScanner /></div></Private>} />
            <Route path="/admin" element={<Private staff><AdminLayout /></Private>}>
              <Route index element={<AdminDashboard />} />
              <Route path="verification" element={<AdminRegistrations queue />} />
              <Route path="registrations" element={<AdminRegistrations />} />
              <Route path="payments" element={<AdminPayments />} />
              <Route path="gate" element={<GateScanner />} />
              <Route path="events" element={<AdminEvents />} />
              <Route path="clubs" element={<AdminClubs />} />
              <Route path="members" element={<AdminMembers />} />
              <Route path="content" element={<AdminContent />} />
              <Route path="transfers" element={<AdminTransfers />} />
              <Route path="emails" element={<AdminEmails />} />
              <Route path="club-logins" element={<AdminClubLogins />} />
              <Route path="support" element={<AdminSupport />} />
              <Route path="reports" element={<AdminReports />} />
              <Route path="audit" element={<AdminAudit />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
        <Toaster richColors position="top-center" />
      </BrowserRouter>
    </AuthProvider>
  );
}
