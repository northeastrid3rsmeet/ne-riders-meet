import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { isStaff } from "@/lib/api";
import { Spinner } from "@/components/common";

export function Private({ children, staff = false }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to={"/login"} state={{ from: loc.pathname }} replace />;
  if (staff && !isStaff(user)) return <Navigate to={"/profile"} replace />;
  return children;
}

export function Guest({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  return user ? <Navigate to={"/profile"} replace /> : children;
}
