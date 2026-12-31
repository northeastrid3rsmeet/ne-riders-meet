import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { AlertCircle, CheckCircle2, Download, Github, Loader2 } from "lucide-react";
import { api, errMsg } from "@/lib/api";
import { Empty, PageHeader, Spinner } from "@/components/common";
import { Button } from "@/components/ui/button";

const sz = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
const short = (sha = "") => sha.slice(0, 7);

function GithubSaveCard() {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  const loadStatus = useCallback(async () => {
    try {
      const r = await api.get("/admin/github/status");
      setStatus(r.data);
    } catch (e) {
      setStatus({ configured: false, error: errMsg(e), repo: "", branch: "main", last_save: null });
    }
  }, []);

  useEffect(() => { loadStatus(); }, [loadStatus]);

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await api.post("/admin/github/save", {});
      const saved = r.data.result;
      setResult(saved);
      setStatus((s) => ({ ...(s || {}), last_save: saved }));
      toast.success(saved.up_to_date ? "GitHub is already up to date" : `Saved ${saved.changed_files} file${saved.changed_files === 1 ? "" : "s"} to GitHub`);
    } catch (e) {
      const msg = errMsg(e);
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const last = result || status?.last_save;
  const repoLabel = status?.repo || "";
  const branch = status?.branch || "main";
  const notReady = !status || !status.configured;

  return (
    <section className="rounded-xl border bg-card p-5" data-testid="github-save-card" aria-labelledby="github-save-title">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[rgba(179,22,29,0.25)] bg-[rgba(179,22,29,0.06)] text-[#8c0f15]">
            <Github className="h-5 w-5" />
          </span>
          <div>
            <h2 id="github-save-title" className="font-display text-lg font-bold">Save to GitHub</h2>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              Saves the latest website files (code, pages and images) to the repository as one commit, so GitHub matches what is live.
            </p>
            {repoLabel && (
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm" data-testid="github-save-repo">
                <a href={status.repo_url || `https://github.com/${repoLabel}`} target="_blank" rel="noreferrer" className="font-medium text-[#8c0f15] underline decoration-[rgba(140,15,21,0.35)] underline-offset-2 hover:text-[#b3161d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b3161d] focus-visible:ring-offset-2 rounded-sm">
                  {repoLabel}
                </a>
                <span className="rounded-full border border-border bg-secondary px-2.5 py-0.5 text-xs font-medium text-muted-foreground">branch {branch}</span>
              </p>
            )}
          </div>
        </div>
        <Button
          onClick={save}
          disabled={busy || notReady}
          data-testid="github-save-button"
          className="min-w-[170px]"
        >
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Github className="mr-2 h-4 w-4" />}
          {busy ? "Saving to GitHub…" : "Save to GitHub"}
        </Button>
      </div>

      {!status ? (
        <p className="mt-4 text-sm text-muted-foreground" data-testid="github-save-status">Checking the GitHub connection…</p>
      ) : notReady ? (
        <p className="mt-4 flex items-start gap-2 rounded-lg border border-[#f5e1a4] bg-[#fffbeb] px-3 py-2 text-sm text-[#854d0e]" role="status" data-testid="github-save-status">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{status.error || "GitHub is not connected yet."}</span>
        </p>
      ) : null}

      {error && (
        <p className="mt-4 flex items-start gap-2 rounded-lg border border-[#f6cccc] bg-[#fef2f2] px-3 py-2 text-sm text-[#991b1b]" role="alert" data-testid="github-save-error">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{error}</span>
        </p>
      )}

      {result && !error && (
        <p className="mt-4 flex items-start gap-2 rounded-lg border border-[#cfe5cf] bg-[#edf7ed] px-3 py-2 text-sm text-[#1e4620]" role="status" data-testid="github-save-success">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {result.up_to_date
              ? `Everything is already up to date on ${result.branch}.`
              : `Saved ${result.changed_files} file${result.changed_files === 1 ? "" : "s"} to ${result.branch}.`}{" "}
            <a href={result.commit_url} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-2 hover:text-[#1e4620] rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2f6b3a]">
              View commit {short(result.commit_sha)}
            </a>
          </span>
        </p>
      )}

      {!result && last && (
        <p className="mt-4 text-sm text-muted-foreground" data-testid="github-last-save">
          Last saved {new Date(last.saved_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
          {last.saved_by ? ` by ${last.saved_by}` : ""} · {last.up_to_date ? "already up to date" : `${last.changed_files} file${last.changed_files === 1 ? "" : "s"}`} ·{" "}
          <a href={last.commit_url} target="_blank" rel="noreferrer" className="font-medium text-[#8c0f15] underline decoration-[rgba(140,15,21,0.35)] underline-offset-2 hover:text-[#b3161d] rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b3161d] focus-visible:ring-offset-2">
            commit {short(last.commit_sha)}
          </a>
        </p>
      )}
    </section>
  );
}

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
      <GithubSaveCard />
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
