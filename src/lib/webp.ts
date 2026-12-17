/** Default WebP encoder quality: visually lossless for photos and UI art. */
export const WEBP_QUALITY = 0.85;

const CONVERTIBLE = new Set(["image/png", "image/jpeg"]);

/** Whether `encodeWebp` will try to convert this file. */
export function canConvertToWebp(file: File): boolean {
  return CONVERTIBLE.has(file.type);
}

/** `logo.png` / `photo.jpeg` → `.webp`; a name with no such extension just gains `.webp`. */
export function webpName(name: string): string {
  return `${name.replace(/\.(png|jpe?g)$/i, "")}.webp`;
}

/** `1536` → `2 KB`, `2621440` → `2.5 MB`. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** How to size the output: as is, shrunk to a maximum width, or cropped to an exact size. */
export type Resize =
  | { kind: "original" }
  | { kind: "fit"; maxWidth: number }
  | { kind: "crop"; width: number; height: number };

export const ORIGINAL_SIZE: Resize = { kind: "original" };

/** The source rectangle to read and the output size to draw it at. */
export interface Placement {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  width: number;
  height: number;
}

/**
 * Where to read from a `srcW`×`srcH` image and how big to draw it. `fit`
 * never enlarges; `crop` fills the box exactly, scaling up if it must, and
 * trims the overflow evenly from both sides.
 */
export function placeImage(srcW: number, srcH: number, resize: Resize): Placement {
  const whole = { sx: 0, sy: 0, sw: srcW, sh: srcH };
  if (resize.kind === "original" || (resize.kind === "fit" && srcW <= resize.maxWidth)) {
    return { ...whole, width: srcW, height: srcH };
  }
  if (resize.kind === "fit") {
    const height = Math.max(1, Math.round((srcH * resize.maxWidth) / srcW));
    return { ...whole, width: resize.maxWidth, height };
  }
  const { width, height } = resize;
  const box = width / height;
  if (srcW / srcH > box) {
    const sw = Math.round(srcH * box);
    return { sx: Math.round((srcW - sw) / 2), sy: 0, sw, sh: srcH, width, height };
  }
  const sh = Math.round(srcW / box);
  return { sx: 0, sy: Math.round((srcH - sh) / 2), sw: srcW, sh, width, height };
}

export interface WebpResult {
  file: File;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
  /** The output is drawn bigger than the source pixels it came from (crop of a small image). */
  enlarged: boolean;
}

/**
 * Encode a PNG or JPEG as WebP in the browser, resized as asked, whatever the
 * resulting file size. PNG transparency is kept. Null for any other file, a
 * browser that can't encode WebP, or an image that won't decode.
 */
export async function encodeWebp(
  file: File,
  quality = WEBP_QUALITY,
  resize: Resize = ORIGINAL_SIZE,
): Promise<WebpResult | null> {
  if (!canConvertToWebp(file)) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const { width: sourceWidth, height: sourceHeight } = bitmap;
    const p = placeImage(sourceWidth, sourceHeight, resize);
    const canvas = document.createElement("canvas");
    canvas.width = p.width;
    canvas.height = p.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, p.sx, p.sy, p.sw, p.sh, 0, 0, p.width, p.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", quality),
    );
    // Browsers without a WebP encoder silently fall back to PNG.
    if (!blob || blob.type !== "image/webp") return null;
    return {
      file: new File([blob], webpName(file.name), {
        type: "image/webp",
        lastModified: file.lastModified,
      }),
      width: p.width,
      height: p.height,
      sourceWidth,
      sourceHeight,
      enlarged: p.sw < p.width || p.sh < p.height,
    };
  } catch {
    return null;
  }
}
