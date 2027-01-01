"""The small files that other programs show for this website: the pictures of a shared link (WhatsApp, Google, Facebook) in
public/share/ and the icon of the browser tab, app/favicon.ico. Run again after a new front photo or a new logo:
python scripts/make_share.py"""
from pathlib import Path
from PIL import Image

root = Path(__file__).parent.parent
# name: (photo, which part of its height to show, 0 is the top and 1 the bottom)
shares = {
    "home": ("anu-garden/palms", 0.55),
    "white-villa": ("white-villa/pool", 0.62),
    "anu-garden": ("anu-garden/pool", 0.55),
    "chess-villa": ("chess-villa/pool", 0.55),
    "sky-heaven": ("sky-heaven/pool", 0.62),
    "vnct-28": ("vnct-28/front", 0.3),
    "vnct-35": ("vnct-35/front", 0.3),
    "moon-view-resorts": ("moon-view-resorts/pool", 0.75),
}
size = (1200, 630)
(root / "public/share").mkdir(exist_ok=True)
for name, (photo, at) in shares.items():
    picture = Image.open(root / f"public/media/{photo}-1600.webp").convert("RGB")
    height = round(picture.width * size[1] / size[0])
    top = round((picture.height - height) * at)
    picture = picture.crop((0, top, picture.width, top + height)).resize(size, Image.LANCZOS)
    picture.save(root / f"public/share/{name}.jpg", quality=82, optimize=True, progressive=True)

# The badge fills its square, so that it stays readable in a tab
badge = Image.open(root / "app/icon.png").convert("RGBA")
badge = badge.crop(badge.getbbox())
side = max(badge.size)
icon = Image.new("RGBA", (side, side))
icon.paste(badge, ((side - badge.width) // 2, (side - badge.height) // 2))
icon.save(root / "app/favicon.ico", sizes=[(48, 48)])  # the size Google asks for; browsers make it smaller themselves
