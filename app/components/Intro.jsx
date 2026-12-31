import { useEffect, useRef } from "react";
import { calm, upright } from "./Film";
const file = (name) => "/media/opening-" + name;
// Runs while the page is still being read, so the film does not wait for the rest of the website
const start = `if(!document.hidden&&!matchMedia("(prefers-reduced-motion: reduce)").matches){const v=document.currentScript.previousElementSibling;v.muted=true;v.play().catch(()=>{})}`;

/**
 * The film of all seven villas over the whole first screen, going round behind the logo, the menu, the headline and the
 * booking bar. These are there from the first moment; the script in layout.jsx decides who sees them come in: not
 * someone who comes back from another page of this website, or who asked for less movement.
 */
export function Intro() {
  const ref = useRef(null);
  useEffect(() => {
    const video = ref.current;
    if (calm()) return;
    let onScreen = true;
    function run() {
      if (document.hidden || !onScreen) video.pause();
      else if (video.paused) {
        video.muted = true;
        video.play().catch(() => {});
      }
    }
    document.addEventListener("visibilitychange", run);
    const watch = new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting;
      run();
    });
    watch.observe(video);
    return () => {
      delete document.documentElement.dataset.opening;
      watch.disconnect();
      document.removeEventListener("visibilitychange", run);
    };
  }, []);
  return (
    <div className="film" role="img" aria-label="Film of the seven villas">
      <picture>
        <source media={upright} srcSet={file("phone.webp")} />
        <img alt="" fetchPriority="high" src={file("wide.webp")} />
      </picture>
      <video ref={ref} muted playsInline loop preload="none">
        <source media={upright} src={file("phone.mp4")} type="video/mp4" />
        {/* A phone held sideways gets a light one */}
        <source
          media="(max-height: 520px)"
          src={file("low.mp4")}
          type="video/mp4"
        />
        <source src={file("wide.mp4")} type="video/mp4" />
      </video>
      <script dangerouslySetInnerHTML={{ __html: start }} />
    </div>
  );
}
