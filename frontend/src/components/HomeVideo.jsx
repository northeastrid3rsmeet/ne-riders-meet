import { useState } from "react";
import { Play, X } from "lucide-react";
import { API } from "@/lib/api";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

export const youtubeId = (url = "") => {
  const m = url.match(/(?:youtu\.be\/|v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/);
  return m ? m[1] : null;
};

const ytSrc = (id, bg) => `https://www.youtube.com/embed/${id}?autoplay=1&playsinline=1&rel=0&modestbranding=1${bg ? `&mute=1&controls=0&loop=1&playlist=${id}&disablekb=1&fs=0&iv_load_policy=3` : ""}`;

function Player({ s, bg }) {
  const id = youtubeId(s.home_video_url);
  if (id) return <iframe src={ytSrc(id, bg)} title={s.home_video_title || "NERM reel"} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen
    className={bg ? "pointer-events-none absolute left-1/2 top-1/2 h-[56.25vw] min-h-full w-[177.78vh] min-w-full -translate-x-1/2 -translate-y-1/2" : "aspect-video w-full"} data-testid={bg ? "home-video-bg" : "home-video-player"} />;
  const src = `${API}/home-video?v=${encodeURIComponent(s.home_video_path)}`;
  return bg ? <video src={src} autoPlay muted loop playsInline className="h-film__media" data-testid="home-video-bg" />
    : <video src={src} autoPlay controls playsInline className="aspect-video w-full bg-black" data-testid="home-video-player" />;
}

export function HelpVideo({ url, path, title }) {
  const id = youtubeId(url || "");
  if (id) return <iframe src={`https://www.youtube.com/embed/${id}?rel=0&modestbranding=1`} title={title || "Guide video"} allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen className="aspect-video w-full rounded-lg border-0" data-testid="help-video-youtube" />;
  if (path) return <video src={`${API}/home-video?v=${encodeURIComponent(path)}`} controls playsInline preload="metadata" className="aspect-video w-full rounded-lg bg-black" data-testid="help-video-file" />;
  return null;
}

export function HomeVideo({ s }) {
  const [open, setOpen] = useState(false);
  if (!youtubeId(s.home_video_url) && !s.home_video_path) return null;
  return (
    <section className="h-film h-section" data-testid="home-video-section" aria-label="NERM film">
      <div className="h-container">
        <div className="h-film__head">
          <p className="h-eyebrow">From the road</p>
          <p className="h-film__note">Press play. Sound on, helmet off.</p>
        </div>

        <div className="h-film__frame">
          <Player s={s} bg />
          <div className="h-film__shade" aria-hidden="true" />
          <span className="h-film__grain" aria-hidden="true" />
          <button onClick={() => setOpen(true)} aria-label="Play video with sound" data-testid="home-video-play" className="h-film__play">
            <Play size={26} aria-hidden="true" />
          </button>
          {s.home_video_title ? (
            <p className="h-film__title" data-testid="home-video-title">
              <span className="h-film__title-rule" aria-hidden="true" />
              {s.home_video_title}
            </p>
          ) : null}
        </div>

        <p className="h-film__caption">
          <span>NERM film</span>
          <span aria-hidden="true">—</span>
          <span>The long way home, filmed across the North East.</span>
        </p>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-4xl border-0 bg-black p-0 [&>button]:hidden" data-testid="home-video-dialog">
          <DialogTitle className="sr-only">{s.home_video_title || "NERM video"}</DialogTitle>
          <button onClick={() => setOpen(false)} className="absolute -top-10 right-0 rounded-full bg-white/90 p-1.5 text-black" aria-label="Close video" data-testid="home-video-close"><X className="h-5 w-5" /></button>
          {open && <Player s={s} />}
        </DialogContent>
      </Dialog>
    </section>
  );
}
