import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "@/lib/api";

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [site, setSite] = useState({ settings: {}, event: null });

  const refresh = useCallback(async () => {
    if (!localStorage.getItem("nerm_token")) { setUser(null); setLoading(false); return; }
    try {
      const r = await api.get("/auth/me");
      setUser(r.data);
    } catch (e) {
      if (e?.response?.status === 401) localStorage.removeItem("nerm_token");
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSite = useCallback(async () => {
    try { setSite((await api.get("/public/site")).data); } catch { /* landing shows defaults */ }
  }, []);

  useEffect(() => { refresh(); loadSite(); }, [refresh, loadSite]);

  const signIn = (data) => {
    localStorage.setItem("nerm_token", data.token);
    setUser(data.user);
    refresh();
  };
  const signOut = () => { api.post("/auth/logout").catch(() => {}).finally(() => localStorage.removeItem("nerm_token")); setUser(null); };

  return (
    <AuthCtx.Provider value={{ user, loading, refresh, signIn, signOut, site, loadSite }}>
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);
