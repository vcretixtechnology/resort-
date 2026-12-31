// Photos and videos from the owner's phone or computer: made ready in the browser, then sent straight to the storage.
import { api } from "./api";
import { storageHeaders } from "./auth";

export const accepted =
  "image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm,video/quicktime";
const MB = 1024 * 1024;
const large = 2400,
  small = 800;

async function drawn(source, w, h, side, quality) {
  const scale = Math.min(1, side / Math.max(w, h)),
    canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const pen = canvas.getContext("2d");
  pen.imageSmoothingQuality = "high";
  pen.drawImage(source, 0, 0, canvas.width, canvas.height);
  const save = (type) =>
    new Promise((done) => canvas.toBlob(done, type, quality));
  const blob = await save("image/webp");
  // Safari cannot write WebP
  return blob?.type === "image/webp" ? blob : save("image/jpeg");
}

async function readPhoto(file) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(
      `${file.name} cannot be opened. Please use a JPG, PNG or WebP photo.`,
    );
  });
  const { width, height } = bitmap;
  const main = await drawn(bitmap, width, height, large, 0.9),
    preview = await drawn(bitmap, width, height, small, 0.82);
  bitmap.close();
  return { main, preview, width, height };
}

async function readVideo(file) {
  if (file.size > 50 * MB)
    throw new Error(
      `${file.name} is ${Math.round(file.size / MB)} MB. A video can have up to 50 MB.`,
    );
  const url = URL.createObjectURL(file),
    video = document.createElement("video");
  try {
    const comes = (event) =>
      new Promise((done, fail) => {
        video.addEventListener(event, done, { once: true });
        video.addEventListener("error", fail, { once: true });
        setTimeout(fail, 20000);
      });
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    const ready = comes("loadeddata");
    video.src = url;
    await ready;
    const there = comes("seeked");
    video.currentTime = Math.min(0.5, video.duration / 2 || 0);
    await there;
    const { videoWidth: width, videoHeight: height } = video;
    if (!width) throw new Error();
    return {
      main: file,
      preview: await drawn(video, width, height, small, 0.82),
      width,
      height,
    };
  } catch {
    throw new Error(
      `${file.name} cannot be played in a browser. Please save it as MP4 (H.264).`,
    );
  } finally {
    video.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

async function send(path, blob) {
  const target = await api(path + "/upload-url", {
    method: "POST",
    body: { contentType: blob.type, size: blob.size },
  });
  const sent = await fetch(target.url, {
    method: target.signIn ? "POST" : "PUT",
    headers: {
      "Content-Type": target.contentType,
      ...(target.signIn && {
        "Cache-Control": "max-age=31536000",
        ...(await storageHeaders()),
      }),
    },
    body: blob,
  }).catch(() => null);
  if (!sent?.ok)
    throw new Error("The upload did not finish. Please try again.");
  return target.key;
}

/** Adds one photo or video to a villa. */
export async function addToGallery(villaId, file, { name, place }) {
  const path = `/api/admin/properties/${villaId}/media`,
    ready = await (file.type.startsWith("video/") ? readVideo : readPhoto)(
      file,
    );
  await api(path, {
    method: "POST",
    body: {
      key: await send(path, ready.main),
      previewKey: await send(path, ready.preview),
      roomId: null,
      altText: name,
      category: place,
      width: ready.width,
      height: ready.height,
    },
  });
}

/** Deletes an added photo or video for good. */
export async function deleteFromGallery(id) {
  const files = await api("/api/admin/media/" + id, { method: "DELETE" });
  const headers = files.length ? await storageHeaders() : {};
  // It is out of the gallery by now; a file that stays behind is seen by nobody
  await Promise.allSettled(
    files.map((url) => fetch(url, { method: "DELETE", headers })),
  );
}
