import { authJsonHeaders } from "@/lib/auth";

const BACKEND = import.meta.env.VITE_BACKEND_URL ?? "https://salescode-marketplace.salescode.ai";
const POLL_MS = 3000;
const GIVE_UP_MS = 15 * 60 * 1000;

export async function createMuxUpload(): Promise<{ uploadId: string; url: string }> {
  const res = await fetch(`${BACKEND}/site/mux/uploads`, {
    method: "POST",
    headers: authJsonHeaders(),
  });
  if (!res.ok) throw new Error(`Could not start the Mux upload (${res.status})`);
  return res.json();
}

/** PUTs the raw file to the Mux direct-upload URL (no auth header). */
export function putToMux(
  url: string,
  file: File,
  onProgress: (percent: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Upload to Mux failed (${xhr.status})`));
    xhr.onerror = () => reject(new Error("Upload to Mux failed"));
    xhr.send(file);
  });
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(t);
      reject(new Error("Aborted"));
    };
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });

/**
 * Polls until the upload is ready. `onPlaybackId` fires once, as soon as the id
 * exists (before the asset is ready). Rejects on `errored`, abort, or after 15 min.
 */
export async function pollMuxUpload(
  uploadId: string,
  opts: { onPlaybackId?: (id: string) => void; signal?: AbortSignal },
): Promise<{ playbackId: string; durationSec?: number }> {
  const deadline = Date.now() + GIVE_UP_MS;
  let announced = false;
  let failures = 0;
  for (;;) {
    if (opts.signal?.aborted) throw new Error("Aborted");
    let res: Response;
    try {
      res = await fetch(`${BACKEND}/site/mux/uploads/${encodeURIComponent(uploadId)}`, {
        headers: authJsonHeaders(),
        signal: opts.signal,
      });
      if (res.status >= 500) throw new Error(`Could not check the Mux upload (${res.status})`);
    } catch (e) {
      // Network blips and 5xx: retry, but give up after 3 failures in a row.
      if (opts.signal?.aborted || ++failures >= 3) throw e;
      await sleep(POLL_MS, opts.signal);
      continue;
    }
    failures = 0;
    if (!res.ok) throw new Error(`Could not check the Mux upload (${res.status})`);
    const s = (await res.json()) as {
      status: "waiting" | "processing" | "ready" | "errored";
      playbackId?: string;
      durationSec?: number;
    };
    if (s.status === "errored") throw new Error("Mux could not process the video");
    if (s.playbackId && !announced) {
      announced = true;
      opts.onPlaybackId?.(s.playbackId);
    }
    if (s.status === "ready") {
      if (!s.playbackId) throw new Error("Mux returned no playback id");
      return { playbackId: s.playbackId, durationSec: s.durationSec };
    }
    if (Date.now() + POLL_MS > deadline) throw new Error("Mux processing timed out");
    await sleep(POLL_MS, opts.signal);
  }
}

/** "m:ss" or "h:mm:ss", same style as the YouTube auto-fill. */
export function formatDuration(sec: number): string {
  const t = Math.round(sec);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
