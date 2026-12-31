"""Makes the gallery: every photo and film of ui/, all-videos/ and home video/, each one once, sorted by villa and room.

python scripts/make_gallery.py [photos|films|list]   (nothing: all three). Files that are there already are kept.
Writes public/media/gallery/ and app/gallery.json. Needs Pillow, and FFmpeg for the films (FFMPEG_PATH).
"""

import io
import json
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
UI, OUT = ROOT / "ui", ROOT / "public/media/gallery"
FFMPEG = os.environ.get("FFMPEG_PATH", "ffmpeg")
BOTH = ["vnct-28", "vnct-35"]
WIDTHS = (800, 1600)

# Unedited copies of photos that are here edited as well, and one film saved twice
TWICE = {"IMG_6953.JPG.jpeg", "IMG_6958.JPG.jpeg", "IMG_7446.JPG.jpeg", "IMG_7448.MOV"}
# Films the owner had taken out because they shake (2026-12-29)
SHAKY = {"vnct/7571"}

# Folder: villa, and folder by folder what it shows
FOLDERS = {
    "White-Villa-Edited": ("white-villa", {"01": "outside", "02": "outside", "03": "pool", "04": "living",
        "05": "bedroom", "06": "bedroom", "07": "bedroom", "08": "bathroom", "09": "terrace"}),
    "villa1/Villa1-Edited": ("chess-villa", {"01": "outside", "02": "living pool", "03": "pool", "04": "living",
        "05": "stairs", "06": "bedroom", "07": "bathroom", "08": "terrace", "09": "terrace"}),
    "Sea24-Edited": ("sky-heaven", {"01": "outside", "02": "living", "03": "dining", "04": "bedroom", "05": "bedroom",
        "06": "bedroom", "07": "bathroom", "08": "stairs", "09": "terrace", "10": "pool"}),
    "28 and 35/38-Edited": ("vnct", {"01": "outside", "02": "stairs", "03": "kitchen", "04": "bedroom",
        "05": "bedroom", "06": "bedroom", "07": "bathroom"}),
    "Ruby-Edited/Ruby-Edited/Ruby": ("moon-view-resorts", {"01": "outside", "02": "pool", "03": "living",
        "04": "dining", "05": "bedroom", "06": "bedroom", "07": "bedroom", "08": "bathroom", "09": "terrace"}),
}
# Where one file shows something else than its folder, or more; and names that need better words
KINDS = {
    "white-villa/7381": "living kitchen", "white-villa/7418": "stairs outside",
    "chess-villa/6900": "kitchen", "chess-villa/6898": "living stairs", "chess-villa/6904": "stairs terrace",
    "chess-villa/6909": "terrace", "chess-villa/6893": "pool terrace",
    "sky-heaven/7428": "kitchen", "sky-heaven/7448": "living dining", "sky-heaven/7445": "dining living",
    "sky-heaven/7508": "stairs dining", "sky-heaven/7463": "living stairs", "sky-heaven/7488": "pool stairs",
    "vnct/7525": "terrace outside",
    "moon-view-resorts/7646": "living kitchen", "moon-view-resorts/7631": "stairs",
}
NAMES = {
    "white-villa/1798101349984263": "Entrance and courtyard", "moon-view-resorts/7530": "The sign at the road",
    "moon-view-resorts/7544": "Around the pool", "moon-view-resorts/7549": "The pool in the afternoon",
    "moon-view-resorts/7560": "Pool and terrace",
}
# Folders whose files are all named after their room, and single words that say too little
ROOMS = {
    "white-villa/05": "Blue bedroom", "white-villa/06": "Floral bedroom", "white-villa/07": "Terrace bedroom",
    "white-villa/08": "Bathroom", "chess-villa/07": "Bathroom", "sky-heaven/04": "Red bedroom",
    "sky-heaven/05": "Bedroom with wide window", "sky-heaven/06": "Brown bedroom", "sky-heaven/07": "Bathroom",
    "vnct/04": "Navy bedroom", "vnct/05": "Brown bedroom", "vnct/06": "Red bedroom", "vnct/07": "Bathroom",
    "moon-view-resorts/05": "Bedroom with blue curtains", "moon-view-resorts/06": "Bedroom with floral bedspread",
    "moon-view-resorts/07": "Bedroom with sofa", "moon-view-resorts/08": "Bathroom",
}
WORDS = {
    "Front elevation": "The front of the villa", "Villa front": "The front of the villa", "Front gate": "The front of the villa",
    "Front entrance": "The front of the villa", "Golden hour landscape": "Golden hour", "Golden hour portrait": "Golden hour",
    "Skyline landscape": "Skyline at sunset", "Terrace landscape": "Open terrace", "Gold bedroom front": "Gold bedroom",
    "Gold bedroom side": "Gold bedroom", "Red bedroom wide": "Red bedroom", "Twin beds": "Twin bedroom",
    "Twin beds front": "Twin bedroom", "Twin beds side": "Twin bedroom", "Balcony access": "Bedroom with balcony",
    "Balcony doors": "Bedroom with balcony", "Pool close up": "The pool from close by", "Panorama": "Rooftop pool",
    "Pool view": "Rooftop pool", "Pool walkthrough": "Around the rooftop pool", "Landing": "Upper landing",
    "Seating": "Living room", "Living room overview": "Living room", "Dining and living tour": "Dining and living room",
    "Living to dining": "Living and dining room", "Dining area walkthrough": "Dining area",
    "Kitchen walkthrough": "Kitchen", "Balcony walkthrough": "Balcony", "Entrance walkthrough": "Entrance and stairs",
    "Terrace walkthrough": "Roof terrace", "Water and courtyard": "Pool and courtyard", "Side view": "Side of the house",
}
# Anu Garden's files have numbers only
ANU = {
    "outside": {"The open gate": [6941], "The garden house": [6942], "Garden and palms": [6938, 6939],
        "Thatched shelter": [6953, 6954], "Cottage with carved pillars": [6955, 6956], "Veranda": [6970, 6971],
        "The garden": [6972], "Front door": [6973], "The garden at dusk": [6992], "The cottage at dusk": [6996, 6997, 6998],
        "From the gate to the garden": [6943]},
    "pool": {"Poolside pavilion": [6944, 6945], "Table beside the pool": [6946, 6947], "Pool and palms": [6948],
        "The pool at sunset": [6949], "Pool under the tiled roof": [6950, 6951], "Round pool": [6952],
        "The pool from above": [6988], "Sunset over the pool": [6991], "The pool at dusk": [6994, 6995]},
    "bedroom": {"Large bedroom": [6957, 6958, 6959, 6960, 6962, 6963, 6964, 6965, 6966, 6969], "Blue bedroom": [6974],
        "Bedroom with balcony": [6982, 6983, 6984]},
    "bedroom kitchen": {"Blue bedroom and kitchen": [6978]},
    "bedroom terrace": {"From the bedroom to the balcony": [6987]},
    "bathroom": {"Bathroom": [6961, 6967, 6977, 6981]},
    "kitchen": {"Kitchen": [6975, 6976]},
    "stairs": {"Staircase": [6979, 6980]},
    "terrace": {"Balcony": [6985]},
}
VILLAS = {"white-villa": "White Villa", "anu-garden": "Anu Garden", "chess-villa": "Chess Villa",
    "sky-heaven": "Sky Heaven", "vnct": "VNCT", "vnct-28": "VNCT Villa 28", "vnct-35": "Row Villa 35",
    "moon-view-resorts": "Moon View Resorts"}
# The page opens with these
FIRST = ["anu-garden/6949", "white-villa/7377", "sky-heaven/7495", "chess-villa/6894", "white-villa/7414",
    "moon-view-resorts/7560", "vnct/7526", "anu-garden/6991", "sky-heaven/7492", "chess-villa/6930",
    "moon-view-resorts/7545", "chess-villa/6929"]
ORDER = ["pool", "outside", "films", "bedroom", "living", "terrace", "dining", "bathroom", "kitchen", "stairs"]


def items():
    """Every photo and film once: source, id, name, villa, kinds."""
    found = []
    for path in sorted(UI.rglob("*")):
        rel = path.relative_to(UI).as_posix()
        if rel.startswith("backend/") or path.name in TWICE:
            continue
        if path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".mp4", ".mov"}:
            continue
        if rel.startswith("Anu garden/"):
            number = int(re.search(r"\d+", path.name)[0])
            kinds, name = next((k, n) for k, v in ANU.items() for n, x in v.items() if number in x)
            found.append((path, f"anu-garden/{number}", name, "anu-garden", kinds))
            continue
        folder = next(f for f in FOLDERS if rel.startswith(f + "/"))
        villa, parts = FOLDERS[folder]
        number = re.search(r"\d{4,}", path.stem)[0]
        key = f"{villa}/{number}"
        if key in SHAKY and path.suffix.lower() in {".mp4", ".mov"}:
            continue
        words = re.sub(r"IMG|Trim|\d{4,}", "", path.stem)
        words = " ".join(re.sub(r"[-_]", " ", words).split()).capitalize().replace(" tv", " TV")
        part = rel[len(folder) + 1 :][:2]
        words = ROOMS.get(f"{villa}/{part}", WORDS.get(words, words))
        kinds = KINDS.get(key, parts[part])
        if key == "vnct/7523":
            villa = "vnct-28"
        if key in ("vnct/7525", "vnct/7526"):
            villa = "vnct-35"
        found.append((path, key, NAMES.get(key, words), villa, kinds))
    films = ROOT / "all-videos"
    for villa in ("white-villa", "anu-garden", "chess-villa", "sky-heaven", "vnct", "moon-view-resorts"):
        tour = films / f"{villa}__videos__{villa}-phone.mp4"
        found.append((tour, f"{villa}/tour", "A walk through the house", villa, "films"))
    for villa in ("white-villa", "anu-garden", "chess-villa", "sky-heaven", *BOTH, "moon-view-resorts"):
        short = films / f"homepage-previews__{villa}-home-phone.mp4"
        found.append((short, f"{villa}/short", "The villa in twelve seconds", villa, "films"))
    found.append((films / "homepage-previews__pools-home-phone.mp4", "all/pools", "The five pools", "", "films pool"))
    found.append((ROOT / "public/media/opening-wide.mp4", "all/film", "All seven villas", "", "films"))
    ids = [x[1] for x in found]
    assert len(set(ids)) == len(ids), [x for x in ids if ids.count(x) > 1]
    return found


is_film = lambda path: path.suffix.lower() in {".mp4", ".mov"}


def make_photo(item):
    source, key = item[0], item[1]
    clean = ROOT / "cleaned" / source.relative_to(UI)
    files = [OUT / f"{key}-{w}.webp" for w in WIDTHS]
    if all(f.exists() for f in files):
        return
    files[0].parent.mkdir(parents=True, exist_ok=True)
    with Image.open(clean if clean.exists() else source) as opened:
        profile = opened.info.get("icc_profile")
        image = ImageOps.exif_transpose(opened).convert("RGB")
    for width, file in zip(WIDTHS, files):
        width = min(width, image.width)
        size = (width, round(width * image.height / image.width))
        image.resize(size, Image.LANCZOS).save(file, quality=80, method=4, icc_profile=profile)


def encode(source, film, look, quality, most):
    part = film.with_suffix(".part.mp4")
    subprocess.run([FFMPEG, "-v", "error", "-y", "-i", str(source), "-an", "-vf", look, "-c:v", "libx264", "-preset",
        "medium", "-crf", str(quality), "-maxrate", f"{most}M", "-bufsize", f"{2 * most}M", "-profile:v", "high",
        "-pix_fmt", "yuv420p", "-g", "60", "-movflags", "+faststart", str(part)], check=True)
    part.replace(film)


def make_film(item):
    """The film itself, and a small one for the columns on phones, where many run at once."""
    source, key = item[0], item[1]
    film, small = OUT / f"{key}.mp4", OUT / f"{key}-small.mp4"
    film.parent.mkdir(parents=True, exist_ok=True)
    if not film.exists():
        # 720 points on the short side of upright films is what a computer screen shows; wide ones keep 1080
        encode(source, film, "scale='if(gt(iw,ih),1920,720)':-2:flags=lanczos,fps=30", 23, 5)
    if not small.exists():
        encode(film, small, "scale='if(gt(iw,ih),-2,400)':'if(gt(iw,ih),400,-2)':flags=lanczos", 26, 1)
    for one in (film, small):
        still = one.with_suffix(".webp")
        if not still.exists():
            png = subprocess.run([FFMPEG, "-v", "error", "-i", str(one), "-frames:v", "1", "-f", "image2pipe", "-c:v",
                "png", "-"], check=True, capture_output=True).stdout
            Image.open(io.BytesIO(png)).convert("RGB").save(still, quality=78, method=4)


def size(item):
    source, key = item[0], item[1]
    if is_film(source):
        with Image.open(OUT / f"{key}.webp") as still:
            return still.size
    with Image.open(source) as image:
        turned = image.getexif().get(274, 1) >= 5
        return image.size[::-1] if turned else image.size


def spread(found):
    """The order on the page: villas, rooms, photos and films well mixed, pools first."""
    placed = []
    for villa in {x[3]: 0 for x in found}:
        rest = {k: [] for k in ORDER}
        for x in (x for x in found if x[3] == villa):
            rest[x[4].split()[0]].append(x)
        for k in rest:  # photos and films in turn
            films, photos = [x for x in rest[k] if is_film(x[0])], [x for x in rest[k] if not is_film(x[0])]
            every = [((i + 0.7) / len(films), x) for i, x in enumerate(films)]
            every += [((i + 0.3) / len(photos), x) for i, x in enumerate(photos)]
            rest[k] = [x for _, x in sorted(every, key=lambda p: p[0])]
        mixed = [((i + 0.5) / len(v), ORDER.index(k), x) for k, v in rest.items() for i, x in enumerate(v)]
        mixed = [x for _, _, x in sorted(mixed, key=lambda p: p[:2])]
        first = next((x for x in mixed if "pool" in x[4] and not is_film(x[0])), mixed[0])
        mixed.remove(first)
        mixed.insert(0, first)
        placed += [((i + 0.5) / len(mixed), x) for i, x in enumerate(mixed)]
    rest = [x for _, x in sorted(placed, key=lambda p: p[0]) if x[1] not in FIRST]
    return [next(x for x in found if x[1] == key) for key in FIRST] + rest


def main():
    what = sys.argv[1:] or ["photos", "films", "list"]
    found = items()
    photos, films = [x for x in found if not is_film(x[0])], [x for x in found if is_film(x[0])]
    if "photos" in what:
        with ThreadPoolExecutor(5) as pool:
            list(pool.map(make_photo, photos))
    if "films" in what:
        with ThreadPoolExecutor(3) as pool:
            list(pool.map(make_film, films))
    if "list" in what:
        rows = []
        for item in spread(found):
            _, key, name, villa, kinds = item
            w, h = size(item)
            row = {"id": key, "name": name, "villas": BOTH if villa == "vnct" else [villa] if villa else []}
            rows.append({**row, "kinds": kinds.split(), "w": w, "h": h, **({"film": True} if is_film(item[0]) else {})})
        text = ",\n".join("  " + json.dumps(r, ensure_ascii=False) for r in rows)
        (ROOT / "app/gallery.json").write_text("[\n" + text + "\n]\n", encoding="utf-8")
    print(len(photos), "photos,", len(films), "films")


main()
