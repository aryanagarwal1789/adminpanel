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

/**
 * Encode a PNG or JPEG as WebP in the browser, whatever the resulting size.
 * PNG transparency is kept. Null for any other file, a browser that can't
 * encode WebP, or an image that won't decode.
 */
export async function encodeWebp(file: File, quality = WEBP_QUALITY): Promise<File | null> {
  if (!canConvertToWebp(file)) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", quality),
    );
    // Browsers without a WebP encoder silently fall back to PNG.
    if (!blob || blob.type !== "image/webp") return null;
    return new File([blob], webpName(file.name), {
      type: "image/webp",
      lastModified: file.lastModified,
    });
  } catch {
    return null;
  }
}
