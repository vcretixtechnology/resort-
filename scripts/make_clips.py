"""Makes the looping clips of the rooms and the looping film of each villa from the originals in ui/.

python scripts/make_clips.py [white-villa ...]     (needs opencv-python, numpy and FFMPEG_PATH with vid.stab)

media-sources.json lists the shots. Every shot is steadied; quick turns of the camera are slowed down (`slow`) with
newly drawn pictures in between, so they still run with 60 pictures a second. Each clip melts into its own beginning
and goes round without a jump. Existing files are kept: delete one to have it made again.
"""

import json, math, os, subprocess, sys, tempfile
import cv2
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FFMPEG = os.environ.get("FFMPEG_PATH", "ffmpeg")
FPS = 60
W, H = 1080, 1920
MELT = 30  # pictures
MEDIA = os.path.join(ROOT, "public/media")
RGB = "in_color_matrix=bt709:in_range=tv:flags=lanczos+accurate_rnd+full_chroma_int"


class Photo:
    """A photo as a camera at the same spot would see it when it turns (a pure rotation, so lines stay true)."""

    def __init__(self, path, width, height, zoom):
        image = cv2.cvtColor(cv2.imdecode(np.fromfile(path, np.uint8), cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB)
        fit = max(width / image.shape[1], height / image.shape[0]) * zoom * 1.25
        if fit < 1:
            image = cv2.resize(image, None, fx=fit, fy=fit, interpolation=cv2.INTER_AREA)
        else:  # too small: enlarge once, carefully, and give the edges back
            image = cv2.resize(image, None, fx=fit, fy=fit, interpolation=cv2.INTER_LANCZOS4)
            image = cv2.addWeighted(image, 1.55, cv2.GaussianBlur(image, (0, 0), 1.6 * fit), -0.55, 0)
        self.image, self.size = image, (width, height)
        self.fit = max(width / image.shape[1], height / image.shape[0])

    def look(self, yaw, pitch, zoom):
        (w, h), (H, W) = self.size, self.image.shape[:2]
        f = 0.75 * max(H, W)
        out = f * self.fit * zoom
        a, b = math.radians(yaw), math.radians(pitch)
        turn = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]]) @ np.array(
            [[1, 0, 0], [0, math.cos(b), -math.sin(b)], [0, math.sin(b), math.cos(b)]]
        )
        to = np.array([[f, 0, W / 2], [0, f, H / 2], [0, 0, 1]])
        back = np.array([[1 / out, 0, -w / 2 / out], [0, 1 / out, -h / 2 / out], [0, 0, 1]])
        m = to @ turn @ back
        corners = m @ np.array([[0, w, 0, w], [0, 0, h, h], [1, 1, 1, 1]], float)
        x, y = corners[0] / corners[2], corners[1] / corners[2]
        # Never look past the edge of the photo
        dx = max(0, 1 - x.min()) - max(0, x.max() - W + 2)
        dy = max(0, 1 - y.min()) - max(0, y.max() - H + 2)
        m = np.array([[1, 0, dx], [0, 1, dy], [0, 0, 1]]) @ m
        return cv2.warpPerspective(
            self.image, m, (w, h), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE
        )


def probe(path):
    v = cv2.VideoCapture(path)
    size = int(v.get(3)), int(v.get(4)), round(v.get(5))
    v.release()
    return size


def frames(args, w, h, cwd=None):
    pipe = subprocess.Popen([FFMPEG, "-nostdin", "-v", "error", *args, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                            stdout=subprocess.PIPE, cwd=cwd)
    try:
        while len(data := pipe.stdout.read(w * h * 3)) == w * h * 3:
            yield np.frombuffer(data, np.uint8).reshape(h, w, 3)
    finally:  # also when only the first pictures were wanted
        pipe.kill()
        pipe.wait()


def encoder(path, crf, speed, scale=None, rate=None, size=(W, H)):
    to = f"{scale[0]}:{scale[1]}:" if scale else ""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    return subprocess.Popen(
        [FFMPEG, "-nostdin", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{size[0]}x{size[1]}", "-r", str(FPS),
         "-i", "-", "-vf", f"scale={to}out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,"
         "format=yuv420p", "-c:v", "libx264", "-threads", "8", "-preset", speed, "-crf", str(crf),
         *(["-maxrate", rate, "-bufsize", rate] if rate else []), "-g", "120", "-colorspace", "bt709", "-color_primaries",
         "bt709", "-color_trc", "bt709", "-color_range", "tv", "-movflags", "+faststart", path], stdin=subprocess.PIPE)


def between(a, b, flows, x):
    """The picture between two neighbours, `x` of the way from the first to the second."""
    if x < 0.02 or a is b:
        return a
    if x > 0.98:
        return b
    if not flows:
        h, w = a.shape[:2]
        small = [cv2.cvtColor(cv2.resize(i, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA), cv2.COLOR_RGB2GRAY) for i in (a, b)]
        dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
        for p, q in (small, small[::-1]):
            flows.append(cv2.resize(dis.calc(p, q, None), (w, h), interpolation=cv2.INTER_LINEAR) * 2)
        flows.append(np.stack(np.meshgrid(np.arange(w), np.arange(h)), -1).astype(np.float32))
    there, back, grid = flows
    ahead = cv2.remap(a, grid - x * there, None, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    behind = cv2.remap(b, grid - (1 - x) * back, None, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    return cv2.addWeighted(ahead, 1 - x, behind, x, 0)


def shoot(name, shot, folder):
    """One steady shot with 60 pictures a second, as a temporary file."""
    dest = os.path.join(folder, name.replace("/", "-") + ".mp4")
    if os.path.exists(dest):
        return dest
    out = encoder(dest + ".part.mp4", 11, "veryfast")
    if "photo" in shot:
        start, end = shot["camera"]
        cleaned = os.path.join(ROOT, "cleaned", shot["photo"])  # by clean_photos.py
        photo = Photo(cleaned if os.path.exists(cleaned) else os.path.join(ROOT, "ui", shot["photo"]), W, H, start[2])
        total = round(shot["seconds"] * FPS)
        for n in range(total):
            out.stdin.write(photo.look(*[a + (b - a) * n / (total - 1) for a, b in zip(start, end)]).tobytes())
    else:
        path = os.path.join(ROOT, "ui", shot["from"])
        w, _, rate = probe(path)
        # A little more than needed on both sides, so the steadying knows where the camera comes from and goes to
        lead = min(0.4, shot["start"])
        cut = ["-ss", str(shot["start"] - lead), "-t", str(shot["seconds"] + lead + 0.4), "-i", path, "-an"]
        size = "scale=1440:2560:flags=lanczos," if w > W else ""
        trf = name.replace("/", "-") + ".trf"
        subprocess.run([FFMPEG, "-nostdin", "-v", "error", *cut, "-vf",
                        f"{size}vidstabdetect=result={trf}:shakiness=10:accuracy=15:stepsize=6", "-f", "null", "-"],
                       cwd=folder, check=True)
        steady = frames([*cut, "-vf", f"{size}vidstabtransform=input={trf}:smoothing={round(rate * 0.75)}:optzoom=1:"
                         f"interpol=bicubic,unsharp=5:5:0.35:3:3:0,scale={W}:{H}:{RGB}"], W, H, folder)
        first = round(lead * rate)
        step = rate / shot["slow"] / FPS
        total = round(shot["seconds"] * shot["slow"] * FPS)
        a = b = next(steady)
        at, flows = 0, []
        for n in range(total):
            want = first + n * step
            while at < math.floor(want):
                at, a, flows = at + 1, b, []
                b = next(steady, b)
                if at == 1 and a is b:
                    b = next(steady, b)
            if at == 0 and a is b:
                b = next(steady, b)
            out.stdin.write(between(a, b, flows, want - at).tobytes())
    out.stdin.close()
    assert out.wait() == 0
    os.replace(dest + ".part.mp4", dest)
    return dest


def loop(name, parts, scale, crf, rate, size=(W, H), melting=MELT):
    """Joins shots (files, or their pictures); each one melts into the next, and the last one into the first."""
    dest = os.path.join(MEDIA, name)
    if os.path.exists(dest + ".mp4") and os.path.exists(dest + ".webp"):
        return
    out = encoder(dest + ".part.mp4", crf, "slow", scale, rate, size)
    read = lambda p: frames(["-i", p, "-vf", f"scale={W}:{H}:{RGB}"], W, H) if isinstance(p, str) else p
    count = 0

    def melt(tail, head):
        for k, (x, y) in enumerate(zip(tail, head)):
            s = (k + 0.5) / melting
            s = s * s * (3 - 2 * s)
            out.stdin.write(cv2.addWeighted(x, 1 - s, y, s, 0).tobytes())

    opening, tail = None, None
    for part in parts:
        ahead = []  # the last melting pictures are kept back for the melting
        for n, picture in enumerate(read(part)):
            if n < melting:
                ahead.append(picture)
                if n == melting - 1:
                    if tail is None:
                        opening = ahead
                    else:
                        melt(tail, ahead)
                    ahead = []
                continue
            if count == 0:
                still = cv2.resize(picture, scale, interpolation=cv2.INTER_AREA) if scale else picture
                cv2.imencode(".webp", cv2.cvtColor(still, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_WEBP_QUALITY, 88])[1].tofile(dest + ".webp")
            count += 1
            ahead.append(picture)
            if len(ahead) > melting:
                out.stdin.write(ahead.pop(0).tobytes())
        tail = ahead
    melt(tail, opening)
    out.stdin.close()
    assert out.wait() == 0
    os.replace(dest + ".part.mp4", dest + ".mp4")
    print(name, round(os.path.getsize(dest + ".mp4") / 1e6, 1), "MB", flush=True)


def main():
    plan = json.load(open(os.path.join(ROOT, "scripts/media-sources.json"), encoding="utf8"))
    wanted = sys.argv[1:] or [*plan["films"], "vnct"]
    folder = os.environ.get("SHOTS") or tempfile.mkdtemp()
    os.makedirs(folder, exist_ok=True)
    for villa in wanted:
        for name, shot in plan["shots"].items():
            if name.split("/")[0] == villa and not shot.get("filmOnly"):
                if not os.path.exists(os.path.join(MEDIA, name + ".mp4")):
                    loop(name, [shoot(name, shot, folder)], (720, 1280), 19, "12M")
        if villa in plan["films"]:
            if not os.path.exists(os.path.join(MEDIA, villa, "film.mp4")):
                loop(villa + "/film", [shoot(x, plan["shots"][x], folder) for x in plan["films"][villa]], None, 19, "18M")
        # The large temporary files go as soon as no later film needs them
        later = {x.replace("/", "-") for v in wanted[wanted.index(villa) + 1 :] for x in plan["films"].get(v, [])}
        for file in os.listdir(folder):
            if file.startswith(villa) and file.rsplit(".", 1)[0] not in later:
                os.remove(os.path.join(folder, file))


if __name__ == "__main__":
    main()
