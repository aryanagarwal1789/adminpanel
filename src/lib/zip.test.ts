import { describe, expect, it } from "vitest";
import { crc32, makeZip, uniqueNames } from "./zip";

/** Read back the stored entries of a zip by walking its central directory. */
function readZip(buf: Uint8Array): { name: string; data: Uint8Array }[] {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const end = buf.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const dec = new TextDecoder();
  const out: { name: string; data: Uint8Array }[] = [];
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(p, true)).toBe(0x02014b50);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const local = view.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    const start = local + 30 + view.getUint16(local + 26, true);
    const data = buf.subarray(start, start + size);
    expect(crc32(data)).toBe(view.getUint32(p + 16, true));
    out.push({ name, data });
    p += 46 + nameLen;
  }
  return out;
}

describe("crc32", () => {
  it("matches the standard check value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
});

describe("uniqueNames", () => {
  it("suffixes repeats before the extension", () => {
    expect(uniqueNames(["a.webp", "a.webp", "b.webp", "a.webp"])).toEqual([
      "a.webp",
      "a-2.webp",
      "b.webp",
      "a-3.webp",
    ]);
    expect(uniqueNames(["x", "x"])).toEqual(["x", "x-2"]);
  });
});

describe("makeZip", () => {
  it("stores each file so it reads back byte for byte", async () => {
    const zip = await makeZip([
      { name: "logo.webp", data: new Blob([new Uint8Array([1, 2, 3])]) },
      { name: "logo.webp", data: new Blob([new Uint8Array([4, 5])]) },
      { name: "hero.webp", data: new Blob([]) },
    ]);
    expect(zip.type).toBe("application/zip");
    const entries = readZip(new Uint8Array(await zip.arrayBuffer()));
    expect(entries.map((e) => e.name)).toEqual(["logo.webp", "logo-2.webp", "hero.webp"]);
    expect(Array.from(entries[0].data)).toEqual([1, 2, 3]);
    expect(Array.from(entries[1].data)).toEqual([4, 5]);
    expect(entries[2].data.length).toBe(0);
  });
});
