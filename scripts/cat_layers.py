# The cat in layers, for a head that turns in depth: whole head (ears stay behind), head without ears, face, microphone
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as nd
from scipy.interpolate import CubicSpline
src, out = sys.argv[1], sys.argv[2]
im = np.array(Image.open(src).convert("RGBA")).astype(float)
K = 1254 / 800
a = im[..., 3]; a[a < 12] = 0
lab, n = nd.label(a > 40); big = 1 + np.argmax(nd.sum(np.ones_like(a), lab, range(1, n + 1)))
a[~nd.binary_dilation(lab == big, iterations=4)] = 0
a[a > 249] = 255
rgb = im[..., :3]; r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
H, W = a.shape; yy, xx = np.mgrid[:H, :W]
def poly(points, feather=0):
    m = Image.new("L", (W, H)); ImageDraw.Draw(m).polygon([(x * K, y * K) for x, y in points], fill=255)
    if feather: m = m.filter(ImageFilter.GaussianBlur(feather))
    return np.array(m).astype(float) / 255
def fill(img, hole, domain):
    """Smooth colours over the hole, taken only from the domain around it."""
    todo = hole & domain
    if not todo.any(): return img
    ys, xs = np.where(todo); s_ = np.s_[max(ys.min() - 60, 0):ys.max() + 60, max(xs.min() - 60, 0):xs.max() + 60]
    x = img[s_].copy(); dom = domain[s_]; todo = todo[s_]; known = dom & ~todo
    ix = nd.distance_transform_edt(~known, return_distances=False, return_indices=True)
    x[todo] = x[ix[0][todo], ix[1][todo]]
    inside = dom.astype(float)
    for s in (20, 10, 5, 2.5):
        d = nd.gaussian_filter(inside, s, truncate=2.5) + 1e-6
        for _ in range(5):
            for c in range(3):
                x[..., c][todo] = (nd.gaussian_filter(x[..., c] * inside, s, truncate=2.5) / d)[todo]
    done = img.copy(); done[s_] = x
    return done
# --- the dark glass: its edge, also where the microphone hides it
cx, cy = 393 * K, 480 * K
dark = (rgb.max(-1) < 95) & (a > 200)
boom = [(530, 609), (560, 606), (580, 602), (600, 596), (620, 588), (640, 576), (655, 562), (668, 545), (677, 529), (684, 521), (692, 518), (702, 520), (710, 528), (712, 536), (708, 546), (700, 557), (690, 570), (675, 586), (660, 598), (640, 612), (620, 622), (600, 629), (580, 633), (560, 636), (530, 638)]
capsule = [(443, 612), (445, 600), (452, 591), (464, 587), (490, 586), (514, 587), (526, 591), (534, 601), (537, 616), (536, 632), (530, 642), (520, 648), (500, 650), (470, 650), (456, 647), (447, 638), (443, 626)]
mic = (poly(boom) > .5) | (poly(capsule) > .5)
cupR = poly([(654, 352), (649, 400), (649, 440), (652, 500), (658, 540), (664, 557), (672, 566), (690, 577), (790, 600), (790, 340), (690, 345)]) > .5
cupL = poly([(0, 398), (85, 402), (105, 398), (117, 403), (125, 420), (134, 450), (138, 500), (138, 560), (133, 600), (125, 622), (0, 640)]) > .5
hide = nd.binary_dilation(mic, iterations=9)
glass0 = nd.binary_fill_holes(nd.binary_closing(dark, iterations=10)); lab, n = nd.label(glass0); glass0 = lab == lab[int(cy), int(cx)]
ang, rad = [], []
for t in np.linspace(-np.pi, np.pi, 360, endpoint=False):
    rr = np.arange(60, 470); px = (cx + rr * np.cos(t)).astype(int); py = (cy + rr * np.sin(t)).astype(int)
    inside = glass0[py, px]; e = rr[inside][-1] if inside.any() else 0
    near = hide[py, px][max(0, e - 60 - 14): e - 60 + 14].any() or hide[py, px].any()
    if not near: ang.append(t); rad.append(e)
ang, rad = np.array(ang), nd.median_filter(np.array(rad, float), 5)
keep = np.arange(0, len(ang), 6); A = np.r_[ang[keep], ang[keep][0] + 2 * np.pi]; R = np.r_[rad[keep], rad[keep][0]]
edge = CubicSpline(A, R, bc_type="periodic")
theta = np.arctan2(yy - cy, xx - cx); theta = np.where(theta < A[0], theta + 2 * np.pi, theta)
glass = (np.hypot(xx - cx, yy - cy) < edge(theta)) & ~cupR
# --- take the microphone away: glass from glass, shell from shell; the end at the ear cup stays
hole = hide & (a > 0)
base = rgb.copy()
base = fill(base, hole, glass & (a > 200))
base = fill(base, hole, ~glass & (a > 200) & ~cupR)
base = fill(base, hole, cupR & (a > 200))
soft = nd.gaussian_filter(base, (1.6, 1.6, 0)); ring = nd.gaussian_filter((np.abs(np.hypot(xx - cx, yy - cy) - edge(theta)) < 5).astype(float), 1.5)[..., None] * hole[..., None]
base = base * (1 - ring) + soft * ring
# --- take the face away
inner = nd.binary_erosion(glass, iterations=8)
face = inner & ~hole & (((g - r > 45) & (g > 90)) | ((r > 170) & (g < 170) & (r - b > 20)))
face = nd.binary_opening(face, iterations=1)
faces = nd.binary_dilation(face, iterations=34) & inner & ~hole
base = fill(base, faces, inner & ~hole)
# what is left of the shine of the face on the dark glass
near = np.clip(nd.gaussian_filter(nd.binary_dilation(faces, iterations=26).astype(float), 8), 0, 1) * inner
calm = base.copy(); calm[..., 1] = np.minimum(calm[..., 1], .5 * (calm[..., 0] + calm[..., 2])); calm[..., 0] = np.minimum(calm[..., 0], calm[..., 2])
base = base * (1 - near[..., None]) + calm * near[..., None]
diff = rgb - base
al = np.clip((diff / np.maximum(255 - base, 1)).max(-1), 0, 1) * nd.gaussian_filter(faces.astype(float), 3) * ~hole
al[al < .03] = 0
fc = np.clip((rgb - (1 - al[..., None]) * base) / np.maximum(al[..., None], .03), 0, 255)
# --- the head without ears and headband
head = poly([(117, 401), (122, 389), (132, 368), (142, 350), (152, 333), (167, 315), (182, 301), (202, 286), (217, 276), (234, 264), (252, 255), (271, 245), (286, 235), (310, 226), (350, 214), (395, 207), (432, 207), (460, 216), (480, 226), (500, 232), (520, 242), (540, 251), (560, 262), (580, 275), (599, 290), (614, 305), (627, 317), (639, 334), (647, 351), (655, 363), (656, 354), (690, 345), (790, 400), (790, 740), (0, 740), (0, 398), (85, 402), (105, 398)], 2.5)
behind = 1 - nd.gaussian_filter(nd.binary_erosion(cupL | cupR, iterations=7).astype(float), 2)
micA = nd.gaussian_filter(mic.astype(float), 1) * a / 255
box = (30, 118, 1224, 1158)
side = max(box[2] - box[0], box[3] - box[1]) + 12; ox = (box[0] + box[2]) // 2 - side // 2; oy = (box[1] + box[3]) // 2 - side // 2
def save(name, color, alpha, size=384):
    x = np.dstack([np.clip(color, 0, 255), np.clip(alpha, 0, 1) * 255]).round().astype("uint8")
    p = Image.new("RGBA", (side, side)); p.paste(Image.fromarray(x), (-ox, -oy))
    # premultiplied, so that no dark or light seam comes in when it gets smaller
    q = np.array(p).astype(float); q[..., :3] *= q[..., 3:] / 255
    s = np.dstack([np.array(Image.fromarray(q[..., c].astype("float32")).resize((size, size), Image.LANCZOS)) for c in range(4)])
    s = np.clip(s, 0, 255); s[..., :3] = np.where(s[..., 3:] > 0, s[..., :3] * 255 / np.maximum(s[..., 3:], 1), 0)
    Image.fromarray(np.clip(s, 0, 255).round().astype("uint8")).save(f"{out}/{name}.webp", quality=90, method=6, exact=False)
A1 = a / 255
eyeL = poly([(196, 405), (372, 405), (372, 505), (196, 505)]); eyeR = poly([(425, 385), (597, 385), (597, 487), (425, 487)])
mouth = poly([(330, 508), (480, 508), (480, 580), (330, 580)])
save("back", base, A1 * behind); save("head", base, A1 * head); save("mic", rgb, micA)
save("eyes", fc, al * np.clip(eyeL + eyeR, 0, 1)); save("mouth", fc, al * mouth); save("cheeks", fc, al * (1 - np.clip(eyeL + eyeR + mouth, 0, 1)))
sheet = Image.new("RGB", (384 * 4, 768), (20, 60, 90))
L = {n: Image.open(f"{out}/{n}.webp").convert("RGBA") for n in ["back", "head", "eyes", "mouth", "cheeks", "mic"]}
for i, n in enumerate(["back", "head", "mic"]): sheet.paste(L[n], (384 * i, 0), L[n])
f = Image.new("RGBA", (384, 384)); [f.alpha_composite(L[n]) for n in ["eyes", "mouth", "cheeks"]]; sheet.paste(f, (384 * 3, 0), f)
for i, d in enumerate([-1, 0, 1]):
    t = Image.new("RGBA", (384, 384))
    for n, z in [("back", -12), ("head", 0), ("cheeks", 9), ("eyes", 11), ("mouth", 11), ("mic", 18)]:
        l = Image.new("RGBA", (384, 384)); l.paste(L[n], (int(d * z), 0)); t.alpha_composite(l)
    sheet.paste(t, (384 * i, 384), t)
sheet.save(out + "/sheet.png")
