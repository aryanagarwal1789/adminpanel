import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { authUploadHeaders } from "@/lib/auth";
import {
  WEBP_QUALITY,
  canConvertToWebp,
  encodeWebp,
  formatBytes,
  type Resize,
  type WebpResult,
} from "@/lib/webp";
import { makeZip } from "@/lib/zip";

export const Route = createFileRoute("/admin/image-converter")({ component: ImageConverter });

const UPLOAD_URL = `${import.meta.env.VITE_BACKEND_URL ?? "https://salescode-marketplace.salescode.ai"}/site/upload`;

/** One dropped image and its WebP version, newest first in the list. */
interface Item {
  id: string;
  original: File;
  /** Undefined while converting; null when the browser couldn't convert it. */
  webp?: WebpResult | null;
  /** Object URL of the WebP, for the thumbnail and the download link. */
  previewUrl?: string;
  url?: string;
  uploading?: boolean;
  error?: string;
}

/** Size presets, shown as chips: `label` on the chip, `hint` under the row when picked. */
const SIZES: {
  id: string;
  group: "Resize" | "Crop";
  label: string;
  hint: string;
  resize: Resize;
}[] = [
  {
    id: "original",
    group: "Resize",
    label: "Original",
    hint: "Keeps the image at its original dimensions.",
    resize: { kind: "original" },
  },
  {
    id: "w1920",
    group: "Resize",
    label: "Max 1920px",
    hint: "Full-width banners. Shrinks wider images to 1920px wide; never enlarges.",
    resize: { kind: "fit", maxWidth: 1920 },
  },
  {
    id: "w1200",
    group: "Resize",
    label: "Max 1200px",
    hint: "Content images. Shrinks wider images to 1200px wide; never enlarges.",
    resize: { kind: "fit", maxWidth: 1200 },
  },
  {
    id: "w800",
    group: "Resize",
    label: "Max 800px",
    hint: "Shrinks wider images to 800px wide; never enlarges.",
    resize: { kind: "fit", maxWidth: 800 },
  },
  {
    id: "w400",
    group: "Resize",
    label: "Max 400px",
    hint: "Thumbnails. Shrinks wider images to 400px wide; never enlarges.",
    resize: { kind: "fit", maxWidth: 400 },
  },
  {
    id: "og",
    group: "Crop",
    label: "1200×630 · OG",
    hint: "OG / Twitter share image. Crops from the centre to exactly 1200×630.",
    resize: { kind: "crop", width: 1200, height: 630 },
  },
  {
    id: "sq1080",
    group: "Crop",
    label: "1080×1080 · Square",
    hint: "Crops from the centre to exactly 1080×1080.",
    resize: { kind: "crop", width: 1080, height: 1080 },
  },
  {
    id: "sq512",
    group: "Crop",
    label: "512×512 · Logo / icon",
    hint: "Crops from the centre to exactly 512×512.",
    resize: { kind: "crop", width: 512, height: 512 },
  },
];

const SIZE_GROUPS = ["Resize", "Crop"] as const;

const panel: React.CSSProperties = {
  background: "#1e293b",
  border: "1px solid #334155",
  borderRadius: 8,
};
const btn: React.CSSProperties = {
  background: "#1e40af",
  color: "#fff",
  border: "none",
  borderRadius: 6,
  padding: "7px 12px",
  fontSize: 12,
  fontWeight: 600,
  cursor: "pointer",
  textDecoration: "none",
  display: "inline-flex",
  alignItems: "center",
  whiteSpace: "nowrap",
};
const ghostBtn: React.CSSProperties = {
  ...btn,
  background: "none",
  color: "#94a3b8",
  border: "1px solid #334155",
};

function ImageConverter() {
  const [items, setItems] = useState<Item[]>([]);
  const [quality, setQuality] = useState(Math.round(WEBP_QUALITY * 100));
  const [sizeId, setSizeId] = useState(SIZES[0].id);
  const [zipping, setZipping] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [copied, setCopied] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedSize = SIZES.find((s) => s.id === sizeId) ?? SIZES[0];
  // Results from older settings are dropped when they land.
  const settings = useMemo(
    () => ({ quality, resize: selectedSize.resize }),
    [quality, selectedSize],
  );
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const patch = useCallback((id: string, p: Partial<Item>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...p } : it)));
  }, []);

  // Object URL per item, owned here rather than in state so creating and
  // revoking them stays out of state updaters.
  const urlsRef = useRef(new Map<string, string>());
  const setPreview = useCallback((id: string, webp: File | null | undefined) => {
    const old = urlsRef.current.get(id);
    if (old) URL.revokeObjectURL(old);
    urlsRef.current.delete(id);
    if (!webp) return undefined;
    const url = URL.createObjectURL(webp);
    urlsRef.current.set(id, url);
    return url;
  }, []);

  const convert = useCallback(
    async (id: string, file: File) => {
      const s = settingsRef.current;
      const webp = await encodeWebp(file, s.quality / 100, s.resize);
      if (settingsRef.current !== s) return;
      if (!itemsRef.current.some((it) => it.id === id)) return;
      // A new encode means any link uploaded for the old one is stale.
      patch(id, { webp, previewUrl: setPreview(id, webp?.file), url: undefined, error: undefined });
    },
    [patch, setPreview],
  );

  const handleFiles = useCallback(
    (files: FileList | null) => {
      if (!files?.length) return;
      const accepted = Array.from(files).filter(canConvertToWebp);
      setSkipped(
        Array.from(files)
          .filter((f) => !canConvertToWebp(f))
          .map((f) => f.name),
      );
      const added = accepted.map((original) => ({
        id: `${original.name}-${original.size}-${original.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
        original,
      }));
      setItems((prev) => [...added, ...prev]);
      added.forEach((it) => void convert(it.id, it.original));
    },
    [convert],
  );

  // Re-encode everything when the quality slider or size settles.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const t = window.setTimeout(() => {
      setItems((prev) => prev.map((it) => ({ ...it, webp: undefined })));
      itemsRef.current.forEach((it) => void convert(it.id, it.original));
    }, 300);
    return () => window.clearTimeout(t);
  }, [settings, convert]);

  // Free the object URLs when leaving the page.
  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const upload = useCallback(
    async (it: Item) => {
      const result = it.webp;
      if (!result) return;
      patch(it.id, { uploading: true, error: undefined });
      // Drop the result if the image was re-encoded meanwhile: the link
      // would point at the old version, not the one on screen.
      const settle = (p: Partial<Item>) =>
        setItems((prev) =>
          prev.map((x) =>
            x.id !== it.id
              ? x
              : x.webp === result
                ? { ...x, ...p, uploading: false }
                : { ...x, uploading: false },
          ),
        );
      try {
        const form = new FormData();
        form.append("file", result.file);
        const res = await fetch(UPLOAD_URL, {
          method: "POST",
          headers: authUploadHeaders(),
          body: form,
        });
        if (!res.ok) throw new Error(`Upload failed (${res.status})`);
        const data = (await res.json()) as { url?: string };
        if (!data.url) throw new Error("No URL returned");
        settle({ url: data.url });
      } catch (e) {
        settle({ error: (e as Error).message });
      }
    },
    [patch],
  );

  const copy = useCallback((url: string) => {
    void navigator.clipboard.writeText(url).then(() => {
      setCopied(url);
      window.setTimeout(() => setCopied((c) => (c === url ? null : c)), 1500);
    });
  }, []);

  const remove = useCallback(
    (it: Item) => {
      setPreview(it.id, null);
      setItems((prev) => prev.filter((x) => x.id !== it.id));
    },
    [setPreview],
  );

  const downloadAll = useCallback(async () => {
    const files = itemsRef.current.flatMap((it) =>
      it.webp ? [{ name: it.webp.file.name, data: it.webp.file }] : [],
    );
    if (!files.length) return;
    setZipping(true);
    try {
      const url = URL.createObjectURL(await makeZip(files));
      const a = document.createElement("a");
      a.href = url;
      a.download = "webp-images.zip";
      a.click();
      // Some browsers read the blob after click() returns; a large zip needs time.
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } finally {
      setZipping(false);
    }
  }, []);

  const done = items.filter((it) => it.webp);
  const totalBefore = done.reduce((n, it) => n + it.original.size, 0);
  const totalAfter = done.reduce((n, it) => n + (it.webp as WebpResult).file.size, 0);
  const converting = items.some((it) => it.webp === undefined);

  return (
    <div style={{ maxWidth: 760 }}>
      <h1 style={{ color: "#f1f5f9", fontSize: 22, fontWeight: 700, margin: "0 0 4px" }}>
        Image Converter
      </h1>
      <p style={{ color: "#94a3b8", fontSize: 13, margin: "0 0 20px" }}>
        Convert PNG and JPEG images to WebP to cut their size, optionally resizing or cropping them.
        Conversion happens in your browser — download the WebP, or upload it to get a hosted link.
      </p>

      {/* Quality */}
      <div
        style={{
          ...panel,
          padding: "12px 16px",
          marginBottom: 12,
          display: "flex",
          alignItems: "center",
          gap: 14,
        }}
      >
        <label
          htmlFor="webp-quality"
          style={{ color: "#e2e8f0", fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}
        >
          Quality
        </label>
        <input
          id="webp-quality"
          type="range"
          min={40}
          max={100}
          value={quality}
          onChange={(e) => setQuality(Number(e.target.value))}
          style={{ flex: 1, accentColor: "#3b82f6", colorScheme: "dark" }}
        />
        <span
          style={{
            color: "#f1f5f9",
            fontSize: 13,
            fontFamily: "monospace",
            width: 36,
            textAlign: "right",
          }}
        >
          {quality}
        </span>
      </div>
      <div
        role="radiogroup"
        aria-label="Size"
        style={{ ...panel, padding: "12px 16px", marginBottom: 12 }}
      >
        <div style={{ color: "#e2e8f0", fontSize: 13, fontWeight: 600, marginBottom: 10 }}>
          Size
        </div>
        {SIZE_GROUPS.map((group) => (
          <div
            key={group}
            style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}
          >
            <span style={{ color: "#64748b", fontSize: 12, width: 52, flexShrink: 0 }}>
              {group}
            </span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {SIZES.filter((s) => s.group === group).map((s) => {
                const on = s.id === sizeId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setSizeId(s.id)}
                    title={s.hint}
                    style={{
                      background: on ? "#1e40af" : "#0f172a",
                      color: on ? "#fff" : "#cbd5e1",
                      border: `1px solid ${on ? "#3b82f6" : "#334155"}`,
                      borderRadius: 999,
                      padding: "5px 12px",
                      fontSize: 12,
                      fontWeight: on ? 600 : 500,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <div style={{ color: "#94a3b8", fontSize: 12, marginTop: 2 }}>{selectedSize.hint}</div>
      </div>
      <div style={{ color: "#64748b", fontSize: 12, margin: "0 0 16px" }}>
        Quality {WEBP_QUALITY * 100} looks the same as the original for most images; lower is
        smaller with more visible loss.
      </div>

      {/* Drop zone */}
      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        style={{
          ...panel,
          borderStyle: "dashed",
          borderColor: dragging ? "#3b82f6" : "#334155",
          background: dragging ? "rgba(59,130,246,0.08)" : "#111827",
          padding: "36px 24px",
          textAlign: "center",
          cursor: "pointer",
          transition: "all .15s",
        }}
      >
        <div style={{ color: "#e2e8f0", fontSize: 14, fontWeight: 600, marginBottom: 4 }}>
          Drop images here or click to browse
        </div>
        <div style={{ color: "#64748b", fontSize: 12 }}>PNG and JPEG</div>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg"
          multiple
          style={{ display: "none" }}
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      {skipped.length > 0 && (
        <div style={{ color: "#f59e0b", fontSize: 12, marginTop: 8 }}>
          Skipped (not PNG or JPEG): {skipped.join(", ")}
        </div>
      )}

      {/* Totals */}
      {done.length > 1 && (
        <div
          style={{
            color: "#94a3b8",
            fontSize: 13,
            marginTop: 16,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <span>
            {done.length} images: {formatBytes(totalBefore)} → {formatBytes(totalAfter)}{" "}
            <Saving before={totalBefore} after={totalAfter} />
          </span>
          <button
            type="button"
            onClick={() => void downloadAll()}
            disabled={zipping || converting}
            title={converting ? "Wait for every image to finish converting" : undefined}
            style={{
              ...btn,
              opacity: zipping || converting ? 0.6 : 1,
              cursor: zipping || converting ? "default" : "pointer",
            }}
          >
            {zipping ? "Zipping…" : `Download all ${done.length} (.zip)`}
          </button>
        </div>
      )}

      {/* Results */}
      {items.length > 0 && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
          {items.map((it) => (
            <div
              key={it.id}
              style={{ ...panel, padding: 12, display: "flex", gap: 12, alignItems: "center" }}
            >
              {/* thumb */}
              <div
                style={{
                  width: 64,
                  height: 48,
                  flexShrink: 0,
                  borderRadius: 6,
                  overflow: "hidden",
                  // checkerboard so transparent PNGs read as transparent
                  background:
                    "repeating-conic-gradient(#1e293b 0 25%, #0f172a 0 50%) 0 0 / 12px 12px",
                  border: "1px solid #334155",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {it.previewUrl ? (
                  <img
                    src={it.previewUrl}
                    alt=""
                    style={{ width: "100%", height: "100%", objectFit: "contain" }}
                  />
                ) : (
                  <span style={{ fontSize: 18 }}>🖼️</span>
                )}
              </div>

              {/* details */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    color: "#f1f5f9",
                    fontSize: 13,
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                  title={it.original.name}
                >
                  {it.original.name}
                </div>
                <div style={{ fontSize: 12, marginTop: 3, color: "#94a3b8" }}>
                  {it.webp === undefined ? (
                    "Converting…"
                  ) : it.webp === null ? (
                    <span style={{ color: "#ef4444" }}>
                      This browser couldn’t convert the image
                    </span>
                  ) : (
                    <>
                      <Dimensions result={it.webp} /> · {formatBytes(it.original.size)} →{" "}
                      {formatBytes(it.webp.file.size)}{" "}
                      <Saving before={it.original.size} after={it.webp.file.size} />
                    </>
                  )}
                </div>
                {it.error && (
                  <div style={{ color: "#ef4444", fontSize: 12, marginTop: 3 }}>{it.error}</div>
                )}
                {it.url && (
                  <div
                    style={{
                      color: "#38bdf8",
                      fontSize: 11,
                      fontFamily: "monospace",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      marginTop: 3,
                    }}
                    title={it.url}
                  >
                    {it.url}
                  </div>
                )}
              </div>

              {/* actions */}
              <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                {it.webp && it.previewUrl && (
                  <a href={it.previewUrl} download={it.webp.file.name} style={ghostBtn}>
                    Download
                  </a>
                )}
                {it.webp &&
                  (it.url ? (
                    <button
                      type="button"
                      onClick={() => copy(it.url as string)}
                      style={{ ...btn, background: copied === it.url ? "#16a34a" : "#1e40af" }}
                    >
                      {copied === it.url ? "✓ Copied" : "Copy link"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void upload(it)}
                      disabled={it.uploading}
                      style={{
                        ...btn,
                        opacity: it.uploading ? 0.6 : 1,
                        cursor: it.uploading ? "default" : "pointer",
                      }}
                    >
                      {it.uploading ? "Uploading…" : "Get link"}
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={() => remove(it)}
                  title="Remove"
                  style={{
                    ...ghostBtn,
                    color: "#ef4444",
                    borderColor: "#ef4444",
                    padding: "7px 10px",
                  }}
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** "−62%" in green, or a warning when the WebP came out bigger. */
function Saving({ before, after }: { before: number; after: number }) {
  if (after >= before) {
    return (
      <span style={{ color: "#f59e0b" }}>
        · no smaller — the original is already well compressed
      </span>
    );
  }
  const pct = Math.round((1 - after / before) * 100);
  return <span style={{ color: "#22c55e", fontWeight: 600 }}>−{pct}%</span>;
}

/** "2400×1600 → 1200×800", or one size when unchanged; flags a crop that had to enlarge. */
function Dimensions({ result: r }: { result: WebpResult }) {
  const same = r.width === r.sourceWidth && r.height === r.sourceHeight;
  return (
    <>
      {same
        ? `${r.width}×${r.height}`
        : `${r.sourceWidth}×${r.sourceHeight} → ${r.width}×${r.height}`}
      {r.enlarged && <span style={{ color: "#f59e0b" }}> (enlarged — source is smaller)</span>}
    </>
  );
}
