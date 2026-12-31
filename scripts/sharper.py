"""Rebuilds the fine detail of a soft video, picture by picture, on this computer's own graphics card.

The owner's film is stored in 4K but holds about as much detail as Full HD across the upright picture, and a wide screen
sees only a slice of it. sharper.onnx (Real-ESRGAN "general x4 v3", BSD licence, github.com/xinntao/Real-ESRGAN; 4 times
larger and averaged down to twice the size, made for 1088x608 pictures, the full width of an upright Full HD clip) draws
that detail again; up to SHARE of it is mixed with the picture itself, which is made a little crisper before. Where the
drawing lost texture that the picture has (marble, stone, leaves, the mosaic under water), the picture stays; plain walls
come from the drawing, which is free of noise. Needs onnxruntime (on Windows onnxruntime-directml); SHARPER_GPU is the number of
the graphics card, 0 if it is not set.
"""

import ctypes, os, queue, threading
import cv2
import numpy as np

SHARE = 0.75


def texture(picture):
    """How much fine texture there is around every place of a picture, on a grid of a quarter of its size."""
    grey = cv2.cvtColor(picture, cv2.COLOR_RGB2GRAY).astype(np.float32)
    fine = cv2.absdiff(grey, cv2.GaussianBlur(grey, (0, 0), 2))
    return cv2.GaussianBlur(cv2.resize(fine, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA), (0, 0), 6)


def crisp(picture):
    """A little more contrast for fine texture; what is weaker than 1.6 steps is noise and stays as it is."""
    picture = picture.astype(np.float32)
    fine = picture - cv2.GaussianBlur(picture, (0, 0), 1.5)
    return np.clip(picture + 0.75 * np.sign(fine) * np.maximum(np.abs(fine) - 1.6, 0), 0, 255).astype(np.uint8)


def mix(drawn, picture):
    drawn, picture = cv2.resize(drawn, picture.shape[1::-1], interpolation=cv2.INTER_AREA), crisp(picture)
    share = np.clip((texture(drawn) + 0.9) / (texture(picture) + 0.9), 0, 1) ** 3 * SHARE
    share = cv2.resize(share, picture.shape[1::-1], interpolation=cv2.INTER_LINEAR)
    return cv2.blendLinear(drawn, picture, share, 1 - share)


def ahead(pictures, many=6):
    """Reads the next pictures while the graphics card works on this one."""
    line, end = queue.Queue(many), object()

    def read():
        try:
            for picture in pictures:
                line.put(picture)
            line.put(end)
        except BaseException as error:
            line.put(error)

    threading.Thread(target=read, daemon=True).start()
    while (picture := line.get()) is not end:
        if isinstance(picture, BaseException):
            raise picture
        yield picture


def sharper(pictures):
    """The same 1920x1080 pictures with their fine detail rebuilt."""
    if os.name == "nt":  # Anaconda brings one that is too old for onnxruntime
        ctypes.WinDLL("C:/Windows/System32/msvcp140.dll")
        ctypes.WinDLL("C:/Windows/System32/msvcp140_1.dll")
    import onnxruntime

    options = onnxruntime.SessionOptions()
    options.enable_mem_pattern = False  # DirectML asks for this
    options.log_severity_level = 3
    model = onnxruntime.InferenceSession(os.path.join(os.path.dirname(os.path.abspath(__file__)), "sharper.onnx"), options, providers=[
        ("DmlExecutionProvider", {"device_id": int(os.environ.get("SHARPER_GPU", 0))}), "CPUExecutionProvider"])
    for picture in ahead(pictures):
        small = cv2.resize(picture, (1088, 608), interpolation=cv2.INTER_AREA)
        yield mix(model.run(None, {"in": small[None]})[0][0], picture)
