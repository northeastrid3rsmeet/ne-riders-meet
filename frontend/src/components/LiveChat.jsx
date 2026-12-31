import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Send, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { API, api, errMsg, publicFile } from "@/lib/api";

const HILIK_IMG = `${process.env.PUBLIC_URL || ""}/hilik-chat.png`;
const DEFAULT_CHAT = {
  title: "Chat with Hilik",
  image: HILIK_IMG,
  greeting: "Hey! I'm Hilik from the NERM team. Ask us anything about registration, clubs, rides or payments.",
};
const STAFF_ROLES = ["registration_admin", "state_spoc", "club_moderator", "coordinator", "live_chat_support"];

function computeUnread(thread, isStaff) {
  if (!thread) return 0;
  const lastSeq = Number(thread.last_seq || 0);
  if (isStaff) {
    return thread.last_sender_kind === "rider" && lastSeq > Number(thread.staff_last_read_seq || 0) ? 1 : 0;
  }
  return thread.last_sender_kind === "staff" && lastSeq > Number(thread.user_last_read_seq || 0) ? 1 : 0;
}

function mergeThread(prev, incoming, isStaff) {
  if (!incoming) return prev;
  const idx = prev.findIndex((t) => t.id === incoming.id);
  const merged = { ...(idx >= 0 ? prev[idx] : {}), ...incoming };
  merged.unread = computeUnread(merged, isStaff);
  if (idx < 0) return [merged, ...prev];
  const next = [...prev];
  next[idx] = merged;
  return next;
}

function upsertMessage(prev, incoming) {
  if (!incoming) return prev;
  const idx = prev.findIndex((m) =>
    m.id === incoming.id || (incoming.client_msg_id && m.client_msg_id === incoming.client_msg_id));
  let next;
  if (idx >= 0) {
    next = [...prev];
    next[idx] = { ...next[idx], ...incoming, pending: false, failed: false };
  } else {
    next = [...prev, { ...incoming, pending: false }];
  }
  return next.sort((a, b) => {
    const as = Number.isFinite(a.seq) ? a.seq : Number.POSITIVE_INFINITY;
    const bs = Number.isFinite(b.seq) ? b.seq : Number.POSITIVE_INFINITY;
    if (as !== bs) return as - bs;
    return String(a.created_at || "").localeCompare(String(b.created_at || ""));
  });
}

function fmtTime(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

function newClientId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `chat-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function parseSseBlock(block) {
  const dataLines = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith(":")) continue;
    if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
  }
  if (!dataLines.length) return null;
  try {
    return JSON.parse(dataLines.join("\n"));
  } catch {
    return null;
  }
}

function StatusDot({ status }) {
  const label = status === "online" ? "Online" : status === "reconnecting" ? "Reconnecting…" : status === "connecting" ? "Connecting…" : "Offline";
  const color = status === "online" ? "bg-emerald-500" : status === "reconnecting" || status === "connecting" ? "bg-amber-400" : "bg-muted-foreground";
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium opacity-90" data-testid="live-chat-status">
      <span className={`h-2 w-2 rounded-full ${color} ${status === "online" ? "" : "animate-pulse"}`} />
      {label}
    </span>
  );
}

function ChatWidget({ user, chat = DEFAULT_CHAT }) {
  const [open, setOpen] = useState(false);
  const [streamReady, setStreamReady] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [isStaff, setIsStaff] = useState(false);
  const [threads, setThreads] = useState([]);
  const [activeThreadId, setActiveThreadId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState("connecting");

  const staffRef = useRef(false);
  const activeThreadRef = useRef(null);
  const openRef = useRef(false);
  const lastSeqRef = useRef(0);
  const retryRef = useRef(0);
  const messagesEndRef = useRef(null);
  const initRequestRef = useRef(0);

  useEffect(() => {
    staffRef.current = isStaff;
  }, [isStaff]);
  useEffect(() => {
    activeThreadRef.current = activeThreadId;
  }, [activeThreadId]);
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const applyThread = useCallback((incoming) => {
    if (!incoming) return;
    setThreads((prev) => mergeThread(prev, incoming, staffRef.current));
  }, []);

  const loadThreadMessages = useCallback(async (threadId) => {
    if (!threadId) return;
    setLoadingThread(true);
    try {
      const r = await api.get(`/chat/threads/${threadId}/messages`);
      if (activeThreadRef.current === threadId) {
        setMessages(r.data.messages || []);
        applyThread(r.data.thread);
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLoadingThread(false);
    }
  }, [applyThread]);

  const reloadSnapshot = useCallback(async () => {
    try {
      const r = await api.get("/chat/me");
      const data = r.data;
      const staff = !!data.is_staff;
      setThreads(data.threads || []);
      if (!staff) {
        setActiveThreadId(data.thread?.id || null);
        activeThreadRef.current = data.thread?.id || null;
        setMessages(data.messages || []);
      } else if (activeThreadRef.current) {
        await loadThreadMessages(activeThreadRef.current);
      }
      const seqs = [...(data.messages || []).map((m) => Number(m.seq || 0)),
        ...(data.threads || []).map((t) => Number(t.last_seq || 0))];
      lastSeqRef.current = Math.max(lastSeqRef.current, ...seqs, 0);
    } catch {
      /* the live stream will reconnect and replay */
    }
  }, [loadThreadMessages]);

  useEffect(() => {
    let cancelled = false;
    const requestId = initRequestRef.current + 1;
    initRequestRef.current = requestId;
    setInitializing(true);
    setStreamReady(false);
    setOpen(false);
    openRef.current = false;
    setStatus("connecting");
    setIsStaff(false);
    staffRef.current = false;
    setThreads([]);
    setMessages([]);
    setActiveThreadId(null);
    activeThreadRef.current = null;
    lastSeqRef.current = 0;
    retryRef.current = 0;
    api.get("/chat/me").then((r) => {
      if (cancelled || initRequestRef.current !== requestId) return;
      const data = r.data;
      const staff = !!data.is_staff;
      setIsStaff(staff);
      staffRef.current = staff;
      setThreads(data.threads || []);
      if (!staff) {
        setActiveThreadId(data.thread?.id || null);
        activeThreadRef.current = data.thread?.id || null;
        setMessages(data.messages || []);
      }
      const seqs = [...(data.messages || []).map((m) => Number(m.seq || 0)),
        ...(data.threads || []).map((t) => Number(t.last_seq || 0))];
      lastSeqRef.current = Math.max(0, ...seqs);
      setInitializing(false);
      setStreamReady(true);
    }).catch((e) => {
      if (cancelled || initRequestRef.current !== requestId) return;
      setInitializing(false);
      setStreamReady(true);
      setStatus("offline");
      toast.error("Live chat could not connect");
    });
    return () => { cancelled = true; };
  }, [user.id]);

  useEffect(() => {
    if (!streamReady) return undefined;
    let alive = true;
    let controller = null;
    let reconnectTimer = null;
    let watchdog = null;

    const handleEvent = (ev) => {
      if (!ev || ev.v !== 1) return;
      const data = ev.data || {};
      if (ev.type === "ready") {
        setStatus("online");
        retryRef.current = 0;
        if (Number.isFinite(Number(data.cursor))) {
          lastSeqRef.current = Math.max(lastSeqRef.current, Number(data.cursor));
        }
        if (typeof data.is_staff === "boolean" && data.is_staff !== staffRef.current) {
          staffRef.current = data.is_staff;
          setIsStaff(data.is_staff);
        }
        return;
      }
      if (ev.type === "message.created") {
        const message = data.message;
        if (!message) return;
        if (Number.isFinite(Number(message.seq))) {
          lastSeqRef.current = Math.max(lastSeqRef.current, Number(message.seq));
        }
        if (data.thread) {
          setThreads((prev) => mergeThread(prev, data.thread, staffRef.current));
        }
        if (staffRef.current) {
          if (activeThreadRef.current === message.thread_id) {
            setMessages((prev) => upsertMessage(prev, message));
          }
        } else {
          setMessages((prev) => upsertMessage(prev, message));
        }
        return;
      }
      if (ev.type === "thread.read") {
        setThreads((prev) => prev.map((t) => {
          if (t.id !== data.thread_id) return t;
          const next = { ...t };
          if (data.reader_kind === "staff") {
            next.staff_last_read_seq = Math.max(Number(next.staff_last_read_seq || 0), Number(data.seq || 0));
          } else {
            next.user_last_read_seq = Math.max(Number(next.user_last_read_seq || 0), Number(data.seq || 0));
          }
          next.unread = computeUnread(next, staffRef.current);
          return next;
        }));
        return;
      }
      if (ev.type === "resume.truncated") {
        reloadSnapshot();
        return;
      }
      if (ev.type === "error") {
        if (data.code === "connection_limit") {
          setStatus("offline");
          toast.error(data.message || "Too many chat tabs are open.");
        }
      }
    };

    const connect = async () => {
      if (!alive) return;
      const token = localStorage.getItem("nerm_token");
      if (!token) {
        setStatus("offline");
        return;
      }
      controller = new AbortController();
      setStatus(retryRef.current > 0 ? "reconnecting" : "connecting");
      let streamFailed = false;
      const bumpWatchdog = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => controller?.abort(), 45000);
      };
      try {
        bumpWatchdog();
        const res = await fetch(`${API}/chat/stream?since=${encodeURIComponent(lastSeqRef.current)}`, {
          headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error(`chat stream ${res.status}`);
        }
        setStatus("online");
        retryRef.current = 0;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (alive) {
          const { value, done } = await reader.read();
          if (done) break;
          bumpWatchdog();
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split(/\r?\n\r?\n/);
          buffer = parts.pop() || "";
          for (const part of parts) {
            const event = parseSseBlock(part);
            if (event) handleEvent(event);
            if (!alive) return;
          }
        }
        streamFailed = true;
      } catch (err) {
        if (!alive) return;
        if (err?.name !== "AbortError" || controller?.signal.aborted) streamFailed = true;
      } finally {
        clearTimeout(watchdog);
      }
      if (streamFailed && alive) {
        const attempt = retryRef.current;
        retryRef.current = attempt + 1;
        setStatus("reconnecting");
        const delay = Math.min(30000, 1000 * (2 ** Math.min(attempt, 5))) + ((attempt % 4) * 100);
        reconnectTimer = setTimeout(connect, delay);
      }
    };

    connect();
    return () => {
      alive = false;
      clearTimeout(reconnectTimer);
      clearTimeout(watchdog);
      controller?.abort();
    };
  }, [streamReady, reloadSnapshot]);

  const readMarker = isStaff ? "staff_last_read_seq" : "user_last_read_seq";
  useEffect(() => {
    if (!open || !activeThreadId) return;
    const thread = threads.find((t) => t.id === activeThreadId);
    if (!thread) return;
    const lastSeq = Number(thread.last_seq || 0);
    const marker = Number(thread[readMarker] || 0);
    const otherSide = isStaff ? thread.last_sender_kind === "rider" : thread.last_sender_kind === "staff";
    if (!otherSide || lastSeq <= marker) return;
    setThreads((prev) => prev.map((t) => t.id === activeThreadId
      ? { ...t, [readMarker]: Math.max(Number(t[readMarker] || 0), lastSeq), unread: 0 }
      : t));
    api.post(`/chat/threads/${activeThreadId}/read`, { seq: lastSeq })
      .then((r) => applyThread(r.data.thread))
      .catch(() => {});
  }, [open, activeThreadId, threads, isStaff, readMarker, applyThread]);

  useEffect(() => {
    if (!open) return;
    const el = messagesEndRef.current;
    if (el && el.scrollIntoView) el.scrollIntoView({ block: "end" });
  }, [messages, open, activeThreadId, loadingThread]);

  const openPanel = () => {
    setOpen(true);
    openRef.current = true;
  };
  const closePanel = () => {
    setOpen(false);
    openRef.current = false;
  };

  const selectThread = (threadId) => {
    activeThreadRef.current = threadId;
    setActiveThreadId(threadId);
    setMessages([]);
    loadThreadMessages(threadId);
  };

  const backToInbox = () => {
    activeThreadRef.current = null;
    setActiveThreadId(null);
    setMessages([]);
  };

  const sendMessage = async (event) => {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || sending || !activeThreadId) return;
    const threadId = activeThreadId;
    const clientId = newClientId();
    const optimistic = {
      id: `local-${clientId}`,
      client_msg_id: clientId,
      thread_id: threadId,
      sender_id: user.id,
      sender_name: user.name || (isStaff ? "NERM team" : "Rider"),
      sender_kind: isStaff ? "staff" : "rider",
      body: text,
      seq: null,
      created_at: new Date().toISOString(),
      pending: true,
    };
    setMessages((prev) => upsertMessage(prev, optimistic));
    setDraft("");
    setSending(true);
    try {
      const r = await api.post(`/chat/threads/${threadId}/messages`, { client_msg_id: clientId, body: text });
      setMessages((prev) => upsertMessage(prev, r.data.message));
      applyThread(r.data.thread);
      lastSeqRef.current = Math.max(lastSeqRef.current, Number(r.data.message?.seq || 0));
    } catch (e) {
      setMessages((prev) => prev.map((m) => m.client_msg_id === clientId ? { ...m, pending: false, failed: true } : m));
      setDraft((current) => current || text);
      toast.error(errMsg(e));
    } finally {
      setSending(false);
    }
  };

  const onInputKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  };

  const activeThread = threads.find((t) => t.id === activeThreadId) || null;
  const unreadCount = threads.reduce((total, t) => total + (t.id === activeThreadId && open ? 0 : Number(t.unread || 0)), 0);
  const headerTitle = isStaff
    ? (activeThread ? (activeThread.user_name || "Rider") : "Live chat inbox")
    : chat.title;
  const headerSubtitle = isStaff
    ? (activeThread ? (activeThread.user_rider_code || activeThread.user_email || "Rider conversation") : "Event moderator conversations")
    : "NERM event team";

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={openPanel}
          className="site-fab site-fab--chat group fixed bottom-24 left-3 z-50 w-[92px] transition-transform duration-200 hover:-translate-y-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:left-4 sm:w-[112px] lg:bottom-6 lg:left-6"
          aria-label={chat.title}
          title={chat.title}
          data-testid="live-chat-launcher"
        >
          <span className="relative block drop-shadow-[0_8px_10px_rgba(58,35,18,0.28)]">
            <img src={chat.image} alt={chat.title} className="h-auto w-full select-none" draggable="false" />
            {unreadCount > 0 && (
              <span className="absolute -right-1 top-0 flex h-6 min-w-6 items-center justify-center rounded-full bg-[#b91c1c] px-1.5 text-xs font-bold text-white ring-2 ring-background" data-testid="live-chat-unread">
                {unreadCount}
              </span>
            )}
          </span>
        </button>
      )}

      {open && (
        <section
          className="fixed inset-x-3 bottom-20 top-16 z-50 flex flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl sm:inset-x-auto sm:bottom-20 sm:left-4 sm:top-auto sm:h-[min(600px,calc(100vh-7rem))] sm:w-[390px] lg:bottom-6 lg:left-6 lg:h-[min(600px,calc(100vh-3rem))]"
          aria-label={isStaff ? "Live chat inbox" : "Live chat with NERM team"}
          data-testid="live-chat-panel"
        >
          <header className="flex items-center gap-3 bg-[var(--chocolate)] px-3 py-2.5 text-white">
            {isStaff && activeThread ? (
              <button type="button" onClick={backToInbox} className="rounded-full p-1.5 hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white" aria-label="Back to conversations" data-testid="live-chat-back">
                <ArrowLeft className="h-5 w-5" />
              </button>
            ) : (
              <img src={chat.image} alt="" className="h-10 w-14 shrink-0 object-contain" draggable="false" />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-base font-bold leading-tight">{headerTitle}</p>
              <p className="truncate text-xs opacity-80">{headerSubtitle}</p>
              <StatusDot status={status} />
            </div>
            <button type="button" onClick={closePanel} className="rounded-full p-1.5 hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white" aria-label="Close live chat" data-testid="live-chat-close">
              <X className="h-5 w-5" />
            </button>
          </header>

          {isStaff && !activeThread ? (
            <div className="flex-1 overflow-y-auto bg-background" data-testid="live-chat-inbox">
              {initializing ? (
                <p className="p-6 text-center text-sm text-muted-foreground">Loading conversations…</p>
              ) : threads.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                  <img src={chat.image} alt="Hilik, the NERM event team mascot" className="w-48 max-w-full" draggable="false" />
                  <p className="font-display text-lg font-bold text-[var(--chocolate)]">No rider conversations yet</p>
                  <p className="text-sm text-muted-foreground">New questions from logged-in riders will appear here in real time.</p>
                </div>
              ) : (
                <ul className="divide-y">
                  {threads.map((t) => (
                    <li key={t.id}>
                      <button type="button" onClick={() => selectThread(t.id)} className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-secondary/70 focus:outline-none focus-visible:bg-secondary" data-testid={`live-chat-thread-${t.user_name || t.user_id}`}>
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 font-display text-sm font-bold text-primary">
                          {(t.user_name || "R").slice(0, 1).toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-semibold">{t.user_name || "Rider"}</span>
                            <span className="shrink-0 text-[11px] text-muted-foreground">{fmtTime(t.last_message_at || t.updated_at)}</span>
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {t.user_rider_code ? `${t.user_rider_code} · ` : ""}{t.last_message || "New conversation"}
                          </span>
                        </span>
                        {t.unread > 0 && <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <>
              <div className="flex-1 space-y-3 overflow-y-auto bg-[#fbf7f1] px-3 py-4" data-testid="live-chat-messages">
                {!isStaff && messages.length === 0 && !loadingThread && (
                  <div className="mx-auto flex max-w-xs flex-col items-center gap-2 rounded-2xl border bg-white/80 p-4 text-center shadow-sm">
                    <img src={chat.image} alt={chat.title} className="w-44 max-w-full" draggable="false" />
                    <p className="text-sm text-muted-foreground">{chat.greeting}</p>
                  </div>
                )}
                {loadingThread && <p className="py-6 text-center text-sm text-muted-foreground">Loading messages…</p>}
                {messages.map((m) => {
                  const own = m.sender_id === user.id;
                  const senderLabel = isStaff ? (m.sender_kind === "staff" ? "Staff" : (m.sender_name || "Rider")) : (m.sender_kind === "staff" ? "NERM team" : "You");
                  return (
                    <div key={m.id || m.client_msg_id} className={`flex ${own ? "justify-end" : "justify-start"}`}>
                      <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-sm ${own ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md border bg-white text-foreground"}`} data-testid={`live-chat-message-${m.sender_kind || "user"}`}>
                        <p className="mb-1 text-[11px] font-semibold opacity-75">
                          {staffRef.current ? (own ? "You" : senderLabel) : (own ? "You" : "NERM team")}
                          {m.sender_kind === "staff" && !own ? " · Staff" : ""}
                        </p>
                        <p className="whitespace-pre-wrap break-words">{m.body}</p>
                        <p className={`mt-1 text-[10px] ${m.failed ? "font-semibold" : "opacity-65"}`}>
                          {m.failed ? "Not sent" : m.pending ? "Sending…" : fmtTime(m.created_at)}
                        </p>
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              <form onSubmit={sendMessage} className="border-t bg-card p-2.5">
                {status !== "online" && (
                  <p className="mb-1.5 px-1 text-[11px] text-muted-foreground">Messages still send while live updates reconnect.</p>
                )}
                <div className="flex items-end gap-2">
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={onInputKeyDown}
                    rows={1}
                    maxLength={2000}
                    placeholder={isStaff ? `Reply to ${activeThread?.user_name || "rider"}…` : "Ask the NERM team…"}
                    className="max-h-28 min-h-[42px] flex-1 resize-none rounded-xl border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
                    aria-label="Message"
                    data-testid="live-chat-input"
                  />
                  <button
                    type="submit"
                    disabled={!draft.trim() || sending || !activeThreadId}
                    className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label="Send message"
                    data-testid="live-chat-send"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      )}
    </>
  );
}

function chatConfig(settings) {
  const s = settings || {};
  const rawImage = String(s.live_chat_image || "").trim();
  const image = !rawImage ? HILIK_IMG : (/^(https?:\/\/|\/)/.test(rawImage) ? rawImage : publicFile(rawImage));
  return {
    title: String(s.live_chat_title || "").trim() || DEFAULT_CHAT.title,
    image,
    greeting: String(s.live_chat_greeting || "").trim() || DEFAULT_CHAT.greeting,
  };
}

export default function LiveChat() {
  const { user, site } = useAuth();
  if (!user) return null;
  const settings = site?.settings || {};
  if (settings.live_chat_enabled === false) return null;
  const canModerate = !!user && (user.roles?.includes("super_admin") || STAFF_ROLES.some((role) => user.roles?.includes(role)));
  return <ChatWidget key={`${user.id}:${canModerate ? "staff" : "rider"}`} user={user} chat={chatConfig(settings)} />;
}
