"""Takes the grain out of photos made in dim rooms: the ones listed as `clean` in media-sources.json.

python scripts/clean_photos.py     (needs opencv-python and numpy)

The room itself is not changed. The cleaned copies go to cleaned/, the originals in ui/ stay as they are.
prepare-media.mjs and make_clips.py use a cleaned copy where there is one. Existing copies are kept: delete one to
have it made again.
"""

import json, os
import cv2
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WIDTH = 2400  # the largest size on the website


def clean(image):
    """Colour specks go completely, light grain mostly; edges and patterns keep their full strength."""
    light, *colour = cv2.split(cv2.cvtColor(image, cv2.COLOR_BGR2LAB))
    calm = cv2.fastNlMeansDenoising(light, None, 9, 5, 15)
    # How much is going on around a point, measured without the grain: 0 on a wall, 1 on an edge or a pattern
    soft = cv2.GaussianBlur(calm, (0, 0), 1.2).astype(np.float32)
    edge = cv2.magnitude(cv2.Sobel(soft, cv2.CV_32F, 1, 0), cv2.Sobel(soft, cv2.CV_32F, 0, 1))
    detail = cv2.GaussianBlur(np.clip((edge - 14) / 50, 0, 1), (0, 0), 2.5)
    light = calm + (light.astype(np.float32) - calm) * detail * 0.6
    light += (light - cv2.GaussianBlur(light, (0, 0), 1.3)) * detail * 0.45
    colour = [cv2.fastNlMeansDenoising(c, None, 8, 5, 13) for c in colour]
    return cv2.cvtColor(cv2.merge([np.clip(light, 0, 255).astype(np.uint8), *colour]), cv2.COLOR_LAB2BGR)


def main():
    for file in json.load(open(os.path.join(ROOT, "scripts/media-sources.json"), encoding="utf8"))["clean"]:
        dest = os.path.join(ROOT, "cleaned", file)
        if os.path.exists(dest):
            continue
        image = cv2.imdecode(np.fromfile(os.path.join(ROOT, "ui", file), np.uint8), cv2.IMREAD_COLOR)
        if image.shape[1] > WIDTH:
            image = cv2.resize(image, (WIDTH, round(image.shape[0] * WIDTH / image.shape[1])), interpolation=cv2.INTER_AREA)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        cv2.imencode(".jpg", clean(image), [cv2.IMWRITE_JPEG_QUALITY, 96])[1].tofile(dest)
        print(file, flush=True)


if __name__ == "__main__":
    main()
