import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Images, Play, X } from "lucide-react";
import { api, errMsg } from "@/lib/api";

const CONTAINER = "mx-auto w-full px-4 sm:px-6 lg:px-10 xl:px-16";

export default function Gallery() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [active, setActive] = useState(-1);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const r = await api.get("/gallery");
      setItems(Array.isArray(r.data) ? r.data : []);
    } catch (e) {
      setError(errMsg(e) || "Gallery could not be loaded");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const images = items.filter((it) => it.media_type !== "video");
  const step = useCallback((dir) => {
    setActive((i) => (i < 0 ? i : (i + dir + images.length) % images.length));
  }, [images.length]);

  useEffect(() => {
    if (active < 0) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setActive(-1);
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, step]);

  const current = active >= 0 ? images[active] : null;

  return (
    <div data-testid="gallery-page">
      <section className="relative overflow-hidden bg-[#2b1a0e] py-16 text-[#f8eddc] lg:py-24">
        <div className={`${CONTAINER} relative`}>
          <span className="inline-flex items-center gap-2 rounded-full border border-[var(--mustard)]/35 bg-[var(--mustard)]/10 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[0.28em] text-[var(--mustard)]">
            <Images className="h-3.5 w-3.5" /> NERM Gallery
          </span>
          <h1 className="font-display mt-5 max-w-4xl text-4xl font-bold leading-tight sm:text-5xl">
            Relive every ride, every memory, every moment.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#f8eddc]/80 sm:text-lg">
            Moments from the road — past editions, meets, awards, and the riders who make the North East Riders Meet what it is.
          </p>
        </div>
      </section>

      <section className={`${CONTAINER} bg-background py-12 lg:py-16`}>
        {loading && <p className="text-sm text-muted-foreground" data-testid="gallery-loading">Loading gallery…</p>}
        {error && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive" data-testid="gallery-error">
            {error}
          </div>
        )}
        {!loading && !error && !items.length && (
          <div className="rounded-2xl border bg-card p-10 text-center text-muted-foreground" data-testid="gallery-empty">
            No gallery items yet.
          </div>
        )}
        {!loading && !error && items.length > 0 && (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((it) => {
              const isVideo = it.media_type === "video";
              const imgIndex = isVideo ? -1 : images.findIndex((x) => x.id === it.id);
              return (
                <article key={it.id} className="tribal-frame flex flex-col overflow-hidden rounded-2xl border bg-card shadow-sm" data-testid="gallery-item">
                  {isVideo ? (
                    <video src={it.media_path} controls playsInline preload="none" className="aspect-[4/3] w-full bg-black object-cover" data-testid="gallery-video" />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActive(imgIndex)}
                      className="group relative block aspect-[4/3] w-full overflow-hidden bg-secondary text-left"
                      aria-label={`Open ${it.title || "gallery photo"}`}
                    >
                      <img src={it.media_path} alt={it.title || "NERM gallery photo"} loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
                      <span className="pointer-events-none absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white opacity-0 transition-opacity group-hover:opacity-100">
                        <Play className="h-3 w-3" /> View
                      </span>
                    </button>
                  )}
                  <div className="flex flex-1 flex-col p-5 pt-6">
                    {it.date && <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-primary">{it.date}</p>}
                    <h2 className="font-display mt-1 text-xl font-bold text-[var(--chocolate)]">{it.title}</h2>
                    {it.caption && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{it.caption}</p>}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {current && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4 sm:p-8"
          role="dialog"
          aria-modal="true"
          aria-label={current.title || "Gallery photo"}
          data-testid="gallery-lightbox"
          onClick={() => setActive(-1)}
        >
          <button type="button" onClick={() => setActive(-1)} aria-label="Close gallery" className="absolute right-4 top-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold text-white hover:bg-white/25">
            <X className="h-4 w-4" /> Close gallery
          </button>
          {images.length > 1 && (
            <button type="button" onClick={(e) => { e.stopPropagation(); step(-1); }} aria-label="Previous photo" className="absolute left-2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20 sm:left-6">
              <ChevronLeft className="h-6 w-6" />
            </button>
          )}
          <figure className="max-h-full max-w-5xl" onClick={(e) => e.stopPropagation()}>
            <img src={current.media_path} alt={current.title || "NERM gallery photo"} className="mx-auto max-h-[75vh] w-auto rounded-lg object-contain" />
            <figcaption className="mt-4 text-center text-white">
              <p className="font-display text-xl font-bold">{current.title}</p>
              {current.caption && <p className="mt-1 text-sm text-white/75">{current.caption}</p>}
              {current.date && <p className="mt-1 text-xs uppercase tracking-[0.2em] text-[var(--mustard)]">{current.date}</p>}
            </figcaption>
          </figure>
          {images.length > 1 && (
            <button type="button" onClick={(e) => { e.stopPropagation(); step(1); }} aria-label="Next photo" className="absolute right-2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20 sm:right-6">
              <ChevronRight className="h-6 w-6" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
