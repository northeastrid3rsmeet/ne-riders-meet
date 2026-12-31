import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell as BellIcon, X } from "lucide-react";
import { API, api } from "@/lib/api";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

const MAX_ITEMS = 100;
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 15000;
const POLL_FALLBACK_MS = 30000;

function useIsMobile() {
  const [mobile, setMobile] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023px)");
    const onChange = () => setMobile(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return mobile;
}

export default function NotificationBell() {
  const nav = useNavigate();
  const isMobile = useIsMobile();
  const [items, setItems] = useState([]);
  const [actionError, setActionError] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const cursorRef = useRef({ cursor: "", cursor_id: "" });

  const merge = useCallback((incoming) => {
    setItems((prev) => {
      const known = new Set(prev.map((n) => n.id));
      const fresh = incoming.filter((n) => n && n.id && !known.has(n.id));
      if (!fresh.length) return prev;
      return [...fresh, ...prev].slice(0, MAX_ITEMS);
    });
  }, []);

  const snapshot = useCallback(() => api.get("/me/notifications").then((r) => {
    const list = Array.isArray(r.data) ? r.data : [];
    setItems(list.slice(0, MAX_ITEMS));
  }).catch(() => {}), []);

  useEffect(() => {
    let alive = true;
    let controller = null;
    let timer = null;
    let failures = 0;

    const connect = async () => {
      if (!alive) return;
      const token = localStorage.getItem("nerm_token");
      if (!token) {
        timer = setTimeout(connect, RECONNECT_MAX_MS);
        return;
      }
      controller = new AbortController();
      const { cursor, cursor_id } = cursorRef.current;
      const qs = cursor ? `?since=${encodeURIComponent(cursor)}&after_id=${encodeURIComponent(cursor_id || "")}` : "";
      try {
        const res = await fetch(`${API}/me/notifications/stream${qs}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) throw new Error(`notification stream ${res.status}`);
        failures = 0;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done || !alive) break;
          buffer += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buffer.indexOf("\n\n")) >= 0) {
            const block = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            const dataLines = [];
            for (const line of block.split("\n")) {
              if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
            }
            if (!dataLines.length) continue;
            let env;
            try { env = JSON.parse(dataLines.join("\n")); } catch { continue; }
            if (env.v !== 1) continue;
            if (env.type === "notification" && env.data) {
              cursorRef.current = { cursor: env.ts, cursor_id: env.id };
              merge([env.data]);
            } else if (env.type === "ready" && env.data) {
              cursorRef.current = { cursor: env.data.cursor, cursor_id: env.data.cursor_id || "" };
              snapshot();
            } else if (env.type === "error") {
              break;
            }
          }
        }
      } catch {
        if (!alive) return;
      }
      if (!alive) return;
      failures += 1;
      const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** Math.min(failures - 1, 4));
      timer = setTimeout(connect, delay);
    };

    snapshot();
    connect();
    const poll = setInterval(snapshot, POLL_FALLBACK_MS);
    const onWake = () => { if (!document.hidden) snapshot(); };
    window.addEventListener("focus", onWake);
    document.addEventListener("visibilitychange", onWake);
    return () => {
      alive = false;
      clearTimeout(timer);
      clearInterval(poll);
      window.removeEventListener("focus", onWake);
      document.removeEventListener("visibilitychange", onWake);
      controller?.abort();
    };
  }, [merge, snapshot]);

  useEffect(() => {
    if (!isMobile || !sheetOpen) return undefined;
    document.body.classList.add("notif-sheet-open");
    return () => document.body.classList.remove("notif-sheet-open");
  }, [isMobile, sheetOpen]);

  const markRead = useCallback(() => {
    setItems((prev) => prev.map((n) => (n.read ? n : { ...n, read: true })));
    api.post("/me/notifications/read").catch(() => {});
  }, []);

  const dismiss = useCallback(async (n) => {
    setActionError("");
    setItems((prev) => prev.filter((x) => x.id !== n.id));
    try {
      await api.delete(`/me/notifications/${encodeURIComponent(n.id)}`);
    } catch {
      setActionError("Could not dismiss that notification. Please try again.");
      snapshot();
    }
  }, [snapshot]);

  const clearAll = useCallback(async () => {
    setActionError("");
    setItems([]);
    try {
      await api.delete("/me/notifications");
    } catch {
      setActionError("Could not clear notifications. Please try again.");
      snapshot();
    }
  }, [snapshot]);

  const unread = items.filter((n) => !n.read).length;
  const sos = items.some((n) => !n.read && n.kind === "sos");
  const bell = (label, extraProps = {}) => (
    <button
      type="button"
      aria-label="Notifications"
      data-testid="notifications-bell"
      {...extraProps}
      className={`relative rounded-md p-2 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${extraProps.className || ""}`}
    >
      <BellIcon className={`h-5 w-5 ${sos ? "text-[#b91c1c]" : ""}`} aria-hidden="true" />
      {unread > 0 && (
        <span className={`absolute right-1 top-1 h-2 w-2 rounded-full ${sos ? "animate-ping bg-[#b91c1c]" : "bg-primary"}`} data-testid="notifications-unread" />
      )}
    </button>
  );

  const panel = (heading) => (
    <>
      <div className="flex items-center justify-between gap-2 pr-8">
        {heading}
        {items.length > 0 && (
          <button
            type="button"
            onClick={clearAll}
            data-testid="notifications-clear"
            className="rounded px-2 py-1 text-xs font-semibold text-primary hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Clear all
          </button>
        )}
      </div>
      {actionError && <p role="alert" className="px-2 pt-1 text-xs text-[#b91c1c]">{actionError}</p>}
      {!items.length && <p className="px-2 py-3 text-sm text-muted-foreground">Nothing yet</p>}
      {items.length > 0 && (
        <div className={`${isMobile ? "max-h-[60vh]" : "max-h-96"} overflow-y-auto`}>
          {items.map((n) => (
            <div
              key={n.id}
              className={`flex items-start gap-2 border-t px-2 py-2 text-sm ${n.kind === "sos" ? "text-[#b91c1c]" : ""}`}
              data-testid={`notification-${n.id}`}
            >
              <button
                type="button"
                onClick={() => {
                  if (n.link) {
                    setSheetOpen(false);
                    nav(n.link);
                  }
                }}
                className={`min-w-0 flex-1 text-left ${n.link ? "cursor-pointer hover:underline" : "cursor-default"} ${n.kind === "sos" ? "font-medium" : ""} focus-visible:outline-none focus-visible:underline`}
              >
                {n.text}
              </button>
              <button
                type="button"
                onClick={() => dismiss(n)}
                aria-label={`Dismiss notification: ${n.text}`}
                title="Dismiss"
                data-testid={`notification-dismiss-${n.id}`}
                className="-mr-1 shrink-0 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );

  if (isMobile) {
    return (
      <>
        {bell("Notifications", {
          onClick: () => {
            markRead();
            setSheetOpen(true);
          },
          "aria-haspopup": "dialog",
          "aria-expanded": sheetOpen,
        })}
        <Sheet open={sheetOpen} onOpenChange={(open) => { setSheetOpen(open); if (open) markRead(); }}>
          <SheetContent side="right" className="site-drawer w-[22rem] max-w-[90vw] overflow-y-auto" data-testid="notifications-sheet">
            <SheetTitle className="p-0 font-serif-editorial text-lg text-[#8c0f15]">Notifications</SheetTitle>
            {panel(null)}
          </SheetContent>
        </Sheet>
      </>
    );
  }

  return (
    <DropdownMenu onOpenChange={(open) => { if (open) markRead(); }}>
      <DropdownMenuTrigger asChild>{bell("Notifications")}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="site-dropdown w-80">
        {panel(<DropdownMenuLabel className="p-0">Notifications</DropdownMenuLabel>)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
