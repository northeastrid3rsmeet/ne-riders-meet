import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { Empty, PageHeader, Spinner } from "@/components/common";
import { Button } from "@/components/ui/button";

const sz = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

export default function AdminDownloads() {
  const [files, setFiles] = useState(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await api.get("/admin/downloads");
      setFiles(r.data.files || []);
    } catch (e) {
      toast.error(errMsg(e));
      setFiles([]);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const download = async (name) => {
    setBusy(name);
    try {
      const r = await api.get(`/admin/downloads/${encodeURIComponent(name)}`, { responseType: "blob" });
      const url = URL.createObjectURL(r.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="space-y-6" data-testid="admin-downloads">
      <PageHeader title="Downloads" subtitle="Backups of the website, database and uploaded media files. Each button downloads a single file." />
      {files === null ? <Spinner label="Loading files…" /> : !files.length ? (
        <Empty title="No files yet" subtitle="Run backend/build_downloads.py on the server to create fresh archives." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {files.map((f) => (
            <div key={f.name} className="flex flex-col justify-between rounded-xl border bg-card p-5">
              <div>
                <p className="font-display text-lg font-bold">{f.label}</p>
                <p className="mt-1 break-all text-sm text-muted-foreground">{f.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">{sz(f.size)} · updated {new Date(f.modified).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>
              </div>
              <Button className="mt-4" onClick={() => download(f.name)} disabled={busy === f.name} data-testid={`download-${f.name}`}>
                <Download className="mr-2 h-4 w-4" />{busy === f.name ? "Preparing…" : "Download"}
              </Button>
            </div>
          ))}
        </div>
      )}
      <p className="text-sm text-muted-foreground">These files are stored on your server in <code>downloads/</code>. Only signed-in admin accounts can download them.</p>
    </div>
  );
}
