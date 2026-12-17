import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeWebp, formatBytes, webpName } from "./webp";

/** Stub the browser canvas pipeline; `out` is what canvas.toBlob yields. */
function stubCanvas(out: Blob | null) {
  const close = vi.fn();
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 4, height: 3, close })),
  );
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage: vi.fn() }),
    toBlob: (cb: (b: Blob | null) => void, type: string, q: number) => {
      canvas.lastArgs = { type, q };
      cb(out);
    },
    lastArgs: null as { type: string; q: number } | null,
  };
  vi.stubGlobal("document", { createElement: () => canvas });
  return { canvas, close };
}

const png = (bytes: number, name = "logo.png") =>
  new File([new Uint8Array(bytes)], name, { type: "image/png" });

afterEach(() => vi.unstubAllGlobals());

describe("webpName", () => {
  it("swaps a .png or .jpg/.jpeg extension, case-insensitively", () => {
    expect(webpName("logo.png")).toBe("logo.webp");
    expect(webpName("HERO.PNG")).toBe("HERO.webp");
    expect(webpName("photo.jpg")).toBe("photo.webp");
    expect(webpName("PHOTO.JPEG")).toBe("PHOTO.webp");
    expect(webpName("pasted")).toBe("pasted.webp");
  });
});

describe("encodeWebp", () => {
  it("encodes a PNG as WebP at the default quality", async () => {
    const { canvas, close } = stubCanvas(new Blob([new Uint8Array(40)], { type: "image/webp" }));
    const out = await encodeWebp(png(100));
    expect(out?.type).toBe("image/webp");
    expect(out?.name).toBe("logo.webp");
    expect(out?.size).toBe(40);
    expect(canvas.width).toBe(4);
    expect(canvas.lastArgs).toEqual({ type: "image/webp", q: 0.85 });
    expect(close).toHaveBeenCalled();
  });

  it("encodes a JPEG as WebP", async () => {
    stubCanvas(new Blob([new Uint8Array(40)], { type: "image/webp" }));
    const jpg = new File([new Uint8Array(100)], "photo.jpg", { type: "image/jpeg" });
    const out = await encodeWebp(jpg);
    expect(out?.type).toBe("image/webp");
    expect(out?.name).toBe("photo.webp");
  });

  it("returns the WebP even when it is bigger, for the converter to report", async () => {
    stubCanvas(new Blob([new Uint8Array(150)], { type: "image/webp" }));
    const out = await encodeWebp(png(100), 0.6);
    expect(out?.size).toBe(150);
    expect(out?.type).toBe("image/webp");
  });

  it("returns null for other file types", async () => {
    const svg = new File(["<svg/>"], "a.svg", { type: "image/svg+xml" });
    const video = new File([new Uint8Array(10)], "a.mp4", { type: "video/mp4" });
    expect(await encodeWebp(svg)).toBeNull();
    expect(await encodeWebp(video)).toBeNull();
  });

  it("returns null when the browser can't encode WebP", async () => {
    stubCanvas(new Blob([new Uint8Array(10)], { type: "image/png" }));
    expect(await encodeWebp(png(100))).toBeNull();
  });

  it("returns null when decoding fails", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => {
        throw new Error("bad image");
      }),
    );
    expect(await encodeWebp(png(100))).toBeNull();
  });
});

describe("formatBytes", () => {
  it("picks B, KB or MB", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("2 KB");
    expect(formatBytes(2621440)).toBe("2.5 MB");
  });
});
