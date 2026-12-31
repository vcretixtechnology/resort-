import { useEffect, useRef, useState } from "react";
import { clip } from "../data";
// Upright screens get the upright opening film, all others the wide one
export const upright = "(max-aspect-ratio: 1/1)";
export const calm = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A looping clip, [name, caption]. Its still is fetched one screen ahead. It runs by itself while it is on the
 * screen, and gives its memory back afterwards. `own` has the addresses of a film the owner added.
 */
export function Clip({ of: [name, caption], own, ...rest }) {
  const ref = useRef(null),
    [near, come] = useState(false),
    [visible, see] = useState(false);
  useEffect(() => {
    const ahead = new IntersectionObserver(
      ([e]) => e.isIntersecting && come(true),
      { rootMargin: "100% 0px" },
    );
    const watch = new IntersectionObserver(([e]) => see(e.isIntersecting));
    ahead.observe(ref.current);
    if (!calm()) watch.observe(ref.current);
    return () => {
      ahead.disconnect();
      watch.disconnect();
    };
  }, []);
  useEffect(() => {
    const video = ref.current;
    if (!visible) return;
    video.muted = true;
    const play = () => {
      if (document.hidden) video.pause();
      else if (video.paused) video.play().catch(() => {});
    };
    play();
    video.addEventListener("canplay", play);
    document.addEventListener("visibilitychange", play);
    return () => {
      video.removeEventListener("canplay", play);
      document.removeEventListener("visibilitychange", play);
      video.pause();
      setTimeout(() => video.isConnected && !video.src && video.load());
    };
  }, [visible]);
  return (
    <video
      ref={ref}
      aria-label={caption}
      muted
      playsInline
      loop
      preload="none"
      poster={near ? own?.previewUrl || clip(name, "webp") : undefined}
      src={visible ? own?.url || clip(name) : undefined}
      {...rest}
    />
  );
}
