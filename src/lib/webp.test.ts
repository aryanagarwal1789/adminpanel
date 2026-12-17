import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeWebp, formatBytes, placeImage, webpName } from "./webp";

/** Stub the browser canvas pipeline; `out` is what canvas.toBlob yields. */
function stubCanvas(out: Blob | null, src = { width: 4, height: 3 }) {
  const close = vi.fn();
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ ...src, close })),
  );
  const drawImage = vi.fn();
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage }),
    toBlob: (cb: (b: Blob | null) => void, type: string, q: number) => {
      canvas.lastArgs = { type, q };
      cb(out);
    },
    lastArgs: null as { type: string; q: number } | null,
  };
  vi.stubGlobal("document", { createElement: () => canvas });
  return { canvas, close, drawImage };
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
    expect(out?.file.type).toBe("image/webp");
    expect(out?.file.name).toBe("logo.webp");
    expect(out?.file.size).toBe(40);
    expect(out).toMatchObject({
      width: 4,
      height: 3,
      sourceWidth: 4,
      sourceHeight: 3,
      enlarged: false,
    });
    expect(canvas.width).toBe(4);
    expect(canvas.lastArgs).toEqual({ type: "image/webp", q: 0.85 });
    expect(close).toHaveBeenCalled();
  });

  it("encodes a JPEG as WebP", async () => {
    stubCanvas(new Blob([new Uint8Array(40)], { type: "image/webp" }));
    const jpg = new File([new Uint8Array(100)], "photo.jpg", { type: "image/jpeg" });
    const out = await encodeWebp(jpg);
    expect(out?.file.type).toBe("image/webp");
    expect(out?.file.name).toBe("photo.webp");
  });

  it("returns the WebP even when it is bigger, for the converter to report", async () => {
    stubCanvas(new Blob([new Uint8Array(150)], { type: "image/webp" }));
    const out = await encodeWebp(png(100), 0.6);
    expect(out?.file.size).toBe(150);
    expect(out?.file.type).toBe("image/webp");
  });

  it("draws the resized region onto a canvas of the output size", async () => {
    const { canvas, drawImage } = stubCanvas(
      new Blob([new Uint8Array(40)], { type: "image/webp" }),
      {
        width: 2400,
        height: 1600,
      },
    );
    const out = await encodeWebp(png(100), 0.85, { kind: "crop", width: 1200, height: 630 });
    expect([canvas.width, canvas.height]).toEqual([1200, 630]);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 170, 2400, 1260, 0, 0, 1200, 630);
    expect(out).toMatchObject({ width: 1200, height: 630, sourceWidth: 2400, enlarged: false });
  });

  it("flags a crop that had to enlarge a small source", async () => {
    stubCanvas(new Blob([new Uint8Array(40)], { type: "image/webp" }), { width: 300, height: 300 });
    const out = await encodeWebp(png(100), 0.85, { kind: "crop", width: 512, height: 512 });
    expect(out?.enlarged).toBe(true);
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

describe("placeImage", () => {
  it("keeps the original size", () => {
    expect(placeImage(800, 600, { kind: "original" })).toEqual({
      sx: 0,
      sy: 0,
      sw: 800,
      sh: 600,
      width: 800,
      height: 600,
    });
  });

  it("shrinks to a max width, keeping the aspect ratio", () => {
    expect(placeImage(4000, 3000, { kind: "fit", maxWidth: 1920 })).toEqual({
      sx: 0,
      sy: 0,
      sw: 4000,
      sh: 3000,
      width: 1920,
      height: 1440,
    });
  });

  it("never enlarges to a max width", () => {
    expect(placeImage(800, 600, { kind: "fit", maxWidth: 1920 })).toMatchObject({
      width: 800,
      height: 600,
    });
  });

  it("crops a wide image from the centre, trimming the sides", () => {
    expect(placeImage(2000, 600, { kind: "crop", width: 512, height: 512 })).toEqual({
      sx: 700,
      sy: 0,
      sw: 600,
      sh: 600,
      width: 512,
      height: 512,
    });
  });

  it("crops a tall image from the centre, trimming top and bottom", () => {
    expect(placeImage(1200, 1200, { kind: "crop", width: 1200, height: 630 })).toEqual({
      sx: 0,
      sy: 285,
      sw: 1200,
      sh: 630,
      width: 1200,
      height: 630,
    });
  });
});

describe("formatBytes", () => {
  it("picks B, KB or MB", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("2 KB");
    expect(formatBytes(2621440)).toBe("2.5 MB");
  });
});
