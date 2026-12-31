import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { applyTheme } from "@/lib/theme";

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [siteLoaded, setSiteLoaded] = useState(false);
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
    try { setSite((await api.get("/public/site")).data); } catch { /* landing shows defaults */ } finally { setSiteLoaded(true); }
  }, []);

  useEffect(() => { refresh(); loadSite(); }, [refresh, loadSite]);

  useEffect(() => {
    const s = site.settings || {};
    applyTheme(s);
    if (s.seo_title || s.site_name) document.title = s.seo_title || `${s.site_name} | NERM Online`;
    const meta = (attr, key, val) => {
      if (!val) return;
      let el = document.head.querySelector(`meta[${attr}="${key}"]`);
      if (!el) { el = document.createElement("meta"); el.setAttribute(attr, key); document.head.appendChild(el); }
      el.setAttribute("content", val);
    };
    meta("name", "description", s.seo_description);
    meta("name", "keywords", s.seo_keywords);
    meta("property", "og:title", s.seo_title || s.site_name);
    meta("property", "og:description", s.seo_description);
    meta("property", "og:image", s.logo_url);
  }, [site]);

  const signIn = (data) => {
    localStorage.setItem("nerm_token", data.token);
    setUser(data.user);
    refresh();
  };
  const signOut = () => {
    const token = localStorage.getItem("nerm_token");
    localStorage.removeItem("nerm_token");
    setUser(null);
    api.post("/auth/logout", null, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
  };

  return (
    <AuthCtx.Provider value={{ user, loading, refresh, signIn, signOut, site, loadSite, siteLoaded }}>
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);
