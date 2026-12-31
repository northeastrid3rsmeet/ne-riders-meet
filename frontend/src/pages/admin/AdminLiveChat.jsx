import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { MessageCircle, RotateCcw, Save } from "lucide-react";
import { api, errMsg, publicFile, uploadFile } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Field, PageHeader, Spinner } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

const DEFAULT_IMAGE = `${process.env.PUBLIC_URL || ""}/hilik-chat.png`;
const DEFAULT_TITLE = "Chat with Hilik";
const DEFAULT_GREETING = "Hey! I'm Hilik from the NERM team. Ask us anything about registration, clubs, rides or payments.";

const imageSrc = (v) => {
  const s = String(v || "").trim();
  if (!s) return DEFAULT_IMAGE;
  return /^(https?:\/\/|\/)/.test(s) ? s : publicFile(s);
};

export default function AdminLiveChat() {
  const { loadSite } = useAuth();
  const [f, setF] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    api.get("/admin/settings").then((r) => {
      const d = r.data || {};
      setF({
        live_chat_enabled: d.live_chat_enabled !== false,
        live_chat_title: d.live_chat_title || "",
        live_chat_image: d.live_chat_image || "",
        live_chat_greeting: d.live_chat_greeting || "",
      });
    }).catch((e) => { toast.error(errMsg(e)); setF({ live_chat_enabled: true, live_chat_title: "", live_chat_image: "", live_chat_greeting: "" }); });
  }, []);

  useEffect(() => { load(); }, [load]);

  if (!f) return <Spinner />;
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  const upload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const rec = await uploadFile(file, "site_asset");
      set("live_chat_image", publicFile(rec.storage_path));
      toast.success("Image uploaded – remember to save");
    } catch (err) { toast.error(errMsg(err)); }
  };

  const save = async () => {
    setSaving(true);
    try {
      const payload = {
        live_chat_enabled: !!f.live_chat_enabled,
        live_chat_title: (f.live_chat_title || "").trim(),
        live_chat_image: f.live_chat_image || "",
        live_chat_greeting: (f.live_chat_greeting || "").trim(),
      };
      await api.put("/admin/settings", payload);
      loadSite();
      toast.success(f.live_chat_enabled ? "Live chat saved and turned on" : "Live chat saved and turned off");
      load();
    } catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };

  const title = (f.live_chat_title || "").trim() || DEFAULT_TITLE;
  const greeting = (f.live_chat_greeting || "").trim() || DEFAULT_GREETING;

  return (
    <div className="space-y-6" data-testid="admin-live-chat">
      <PageHeader title="Live chat" subtitle="Edit the live chat button riders see on the website and turn live chat on or off. Changes apply as soon as riders reload the site." />

      <div className="rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-4" data-testid="live-chat-toggle-box">
          <div>
            <p className="font-medium">Live chat button</p>
            <p className="text-sm text-muted-foreground">
              {f.live_chat_enabled
                ? "On — signed-in riders see the Hilik live chat button on the left side of the site."
                : "Off — the button is hidden from the site and rider chat requests are refused by the server."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">{f.live_chat_enabled ? "On" : "Off"}</span>
            <Switch checked={!!f.live_chat_enabled} onCheckedChange={(v) => set("live_chat_enabled", v)} data-testid="live-chat-enabled-switch" />
          </div>
        </div>
      </div>

      <div className="grid gap-5 rounded-xl border bg-card p-5 lg:grid-cols-[1fr_280px]">
        <div className="space-y-4">
          <Field label="Button label / header title" hint="Shown as the button tooltip and at the top of the chat window.">
            <Input value={f.live_chat_title} placeholder={DEFAULT_TITLE} onChange={(e) => set("live_chat_title", e.target.value)} maxLength={60} data-testid="live-chat-title-input" />
          </Field>
          <Field label="Welcome message" hint="Shown when a rider opens chat and has no messages yet.">
            <Textarea rows={3} value={f.live_chat_greeting} placeholder={DEFAULT_GREETING} onChange={(e) => set("live_chat_greeting", e.target.value)} maxLength={300} data-testid="live-chat-greeting-input" />
          </Field>
          <Field label="Button image" hint="Upload a new sticker image for the chat button (PNG with transparent background works best).">
            <div className="flex flex-wrap items-center gap-3">
              <label className="cursor-pointer rounded-md border border-dashed px-3 py-2 text-sm hover:bg-secondary" data-testid="live-chat-image-upload">
                Upload image
                <input type="file" accept="image/*" className="hidden" onChange={upload} />
              </label>
              {f.live_chat_image && (
                <Button type="button" variant="outline" size="sm" onClick={() => set("live_chat_image", "")} data-testid="live-chat-image-reset">
                  <RotateCcw className="mr-1.5 h-4 w-4" />Use default image
                </Button>
              )}
            </div>
          </Field>
        </div>

        <div className="rounded-lg border bg-secondary/40 p-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">Preview</p>
          <div className={`relative mx-auto flex h-64 w-full max-w-[220px] items-center justify-center rounded-xl bg-[#f6efdf] ${f.live_chat_enabled ? "" : "opacity-40 grayscale"}`}>
            <div className="text-center">
              <img src={imageSrc(f.live_chat_image)} alt={title} className="mx-auto h-36 w-auto object-contain drop-shadow-[0_8px_10px_rgba(58,35,18,0.28)]" data-testid="live-chat-image-preview" />
              <p className="mt-2 flex items-center justify-center gap-1.5 text-xs font-semibold text-[#5b3a1e]"><MessageCircle className="h-3.5 w-3.5" />{title}</p>
            </div>
          </div>
          <p className="mt-3 line-clamp-3 text-xs text-muted-foreground">{greeting}</p>
          {!f.live_chat_enabled && <p className="mt-2 text-xs font-semibold text-destructive" data-testid="live-chat-off-note">Button is turned off</p>}
        </div>
      </div>

      <div className="flex justify-end">
        <Button onClick={save} disabled={saving} data-testid="live-chat-save">
          <Save className="mr-2 h-4 w-4" />{saving ? "Saving…" : "Save live chat settings"}
        </Button>
      </div>
    </div>
  );
}
