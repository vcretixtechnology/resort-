"""Makes the film that opens the home page, and the films of the villas for wide screens.

python scripts/make_film.py [opening | opening-wide | opening-phone] [white-villa ...]
(needs opencv-python, numpy, FFMPEG_PATH and what sharper.py names)

"opening" is the owner's own film (`from` in app/film.json, 2160x3840, 120 pictures a second), whole and in its order:
upright for phones (opening-phone, 1080x1920) and, cut out of the same picture, wide for computers (opening-wide,
1920x1080), both with 60 pictures a second. The wide one shows only a slice of the picture, so it takes the same pictures
from the clips in ui/ the film was cut from, which hold more texture (film-frames.json: from which picture of the film on,
which clip, which of its pictures); four scenes have no such clip and come from the film. It gets its fine detail rebuilt
(sharper.py), and so does every shot of the owner's film in a villa's wide film. `down` says how far down the picture the wide film looks, from which second
on (0 is the top, 1 the bottom); the seconds are the owner's cuts. `seconds` is how long it is.

With the name of a villa it cuts the film at the top of that villa's page for wide screens
(public/media/<villa>/film-wide.mp4) from the shots under `villas`: a video (`from`), the second it starts (`start`),
its length, how far `down` the wide screen looks, and how much a quick turn of the camera is slowed down (`slow`), or,
where no sharp video exists, a photo seen through a moving camera (`photo`). Phones show the upright film of
make_clips.py there. A villa's film melts into its own beginning.
"""

import json, math, os, sys
import cv2
from make_clips import FPS, RGB, ROOT, Photo, between, encoder, frames, loop, probe
from sharper import sharper

WIDE = (1920, 1080)


def wide(plan):
    """The pictures of the wide opening film, scene by scene, from the clips the film was cut from where they exist."""
    source, total = os.path.join(ROOT, plan["from"] + ".mp4"), round(plan["seconds"] * FPS)
    down = lambda n: [d for second, d in plan["down"] if n / FPS >= second - 0.002][-1]
    look = lambda d: f"crop=iw:trunc(iw*9/32)*2:0:(ih-oh)*{d},scale={WIDE[0]}:{WIDE[1]}:{RGB}"
    n, clips = 0, json.load(open(os.path.join(ROOT, "scripts/film-frames.json"), encoding="utf8"))
    while n < total:
        clip = next((c for c in clips if c["first"] >= n), None)
        if clip and clip["first"] == n:
            want = clip["pictures"]
            pictures = frames(["-i", os.path.join(ROOT, clip["clip"]), "-map", "0:v:0", "-vf",
                               f"select=between(n\\,{want[0]}\\,{want[-1]}),{look(down(n + len(want) // 2))}", "-fps_mode", "passthrough"], *WIDE)
            at, picture = want[0] - 1, None
            for one in want:
                while at < one:
                    at, picture = at + 1, next(pictures)
                yield picture
            pictures.close()
            n += len(want)
            continue
        end = n + 1
        while end < (clip["first"] if clip else total) and down(end) == down(n):
            end += 1
        pictures = frames(["-ss", f"{max(0, n / FPS - 0.002):.4f}", "-i", source, "-map", "0:v:0", "-vf",
                           "framestep=2," + look(down(n)), "-fps_mode", "passthrough"], *WIDE)
        for _ in range(end - n):
            yield next(pictures)
        pictures.close()
        n = end


def opening(plan, kind):
    source, path = os.path.join(ROOT, plan["from"] + ".mp4"), os.path.join(ROOT, "public/media/opening-" + kind)
    size = WIDE if kind == "wide" else WIDE[::-1]
    pictures = wide(plan) if kind == "wide" else frames(["-hwaccel", "auto", "-i", source, "-map", "0:v:0", "-vf",
        f"framestep=2,scale={size[0]}:{size[1]}:{RGB}", "-fps_mode", "passthrough"], *size)
    out = encoder(path + ".part.mp4", *((18, "slow", None, "20M") if kind == "wide" else (27, "slow", None, "6M")), size)  # light for phones
    for n, picture in enumerate(sharper(pictures) if kind == "wide" else pictures):
        if n == 0:
            still = cv2.imencode(".webp", cv2.cvtColor(picture, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_WEBP_QUALITY, 88])[1]
        out.stdin.write(picture.tobytes())
        if n % 300 == 0:
            print(n // FPS, "s", flush=True)
    out.stdin.close()
    assert out.wait() == 0
    os.replace(path + ".part.mp4", path + ".mp4")
    still.tofile(path + ".webp")
    print("opening-" + kind, round(os.path.getsize(path + ".mp4") / 1e6, 1), "MB", flush=True)


def shot(s):
    """The pictures of one shot, 60 a second."""
    (w, h), total = WIDE, round(s["seconds"] * FPS)
    if "photo" in s:
        start, end = s["camera"]
        photo = Photo(os.path.join(ROOT, "ui", s["photo"]), w, h, start[2])
        for n in range(total):
            yield photo.look(*[a + (b - a) * n / (total - 1) for a, b in zip(start, end)])
        return
    path = os.path.join(ROOT, s["from"] + ".mp4")
    rate, slow = probe(path)[2], s.get("slow", 1)
    look = f"scale={w}:{h}:force_original_aspect_ratio=increase:{RGB},crop={w}:{h}:(iw-{w})/2:(ih-{h})*{s.get('down', 0.5)}"
    pictures = frames(["-ss", str(s["start"]), "-t", str(total / FPS / slow + 0.4), "-i", path, "-map", "0:v:0", "-vf", look,
                       "-fps_mode", "passthrough"], w, h)
    a, b, at, flows = next(pictures), next(pictures), 0, []
    for n in range(total):
        want = n * rate / slow / FPS
        while at < math.floor(want):
            at, a, b, flows = at + 1, b, next(pictures, b), []
        yield between(a, b, flows, want - at)
    pictures.close()


def main():
    plan = json.load(open(os.path.join(ROOT, "app/film.json"), encoding="utf8"))
    for name in sys.argv[1:] or ["opening", *plan["villas"]]:
        if name in ("opening", "opening-wide", "opening-phone"):
            for kind in ("wide", "phone"):
                if name in ("opening", "opening-" + kind):
                    opening(plan, kind)
            continue
        # The first picture goes, so that the film is made again; the old film stays until the new one is ready
        if os.path.exists(still := os.path.join(ROOT, "public/media", name, "film-wide.webp")):
            os.remove(still)
        shots = [sharper(shot(s)) if s.get("from") == plan["from"] else shot(s) for s in plan["villas"][name]]
        loop(name + "/film-wide", shots, None, 18, "22M", WIDE)


if __name__ == "__main__":
    main()
