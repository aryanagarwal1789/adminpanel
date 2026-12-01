import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { summarize } from "./diff";
import { updateLesson } from "./draft";
import { course, learning, lesson, mod } from "./fixtures";
import { createMuxUpload, formatDuration, pollMuxUpload } from "./muxUpload";

vi.mock("@/lib/auth", () => ({
  authJsonHeaders: () => ({ "Content-Type": "application/json", Authorization: "Bearer t" }),
}));

const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });
const fetchMock = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("createMuxUpload", () => {
  it("POSTs with auth headers and returns the upload", async () => {
    fetchMock.mockResolvedValue(json({ uploadId: "u1", url: "https://mux/put" }));
    const r = await createMuxUpload();
    expect(r).toEqual({ uploadId: "u1", url: "https://mux/put" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://salescode-marketplace.salescode.ai/site/mux/uploads");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer t");
  });
  it("throws on a non-ok response", async () => {
    fetchMock.mockResolvedValue(json({}, false));
    await expect(createMuxUpload()).rejects.toThrow();
  });
});

describe("pollMuxUpload", () => {
  it("fires onPlaybackId before ready, then resolves at ready and stops", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ status: "waiting" }))
      .mockResolvedValueOnce(json({ status: "processing", playbackId: "pb" }))
      .mockResolvedValueOnce(json({ status: "processing", playbackId: "pb" }))
      .mockResolvedValueOnce(json({ status: "ready", playbackId: "pb", durationSec: 65 }));
    const onPlaybackId = vi.fn();
    const p = pollMuxUpload("u1", { onPlaybackId });
    await vi.advanceTimersByTimeAsync(3000 * 3);
    expect(onPlaybackId).toHaveBeenCalledTimes(1);
    expect(onPlaybackId).toHaveBeenCalledWith("pb");
    expect(fetchMock).toHaveBeenCalledTimes(4);
    await expect(p).resolves.toEqual({ playbackId: "pb", durationSec: 65 });
    await vi.advanceTimersByTimeAsync(30000);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://salescode-marketplace.salescode.ai/site/mux/uploads/u1",
    );
  });
  it("sends the auth header (the backend status route requires it)", async () => {
    fetchMock.mockResolvedValue(json({ status: "ready", playbackId: "pb" }));
    await pollMuxUpload("u1", {});
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer t");
  });
  it("survives a few transient network errors and 5xx responses", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(json({}, false))
      .mockResolvedValueOnce(json({ status: "ready", playbackId: "pb" }));
    const p = pollMuxUpload("u1", {});
    await vi.advanceTimersByTimeAsync(3000 * 2);
    await expect(p).resolves.toEqual({ playbackId: "pb", durationSec: undefined });
  });
  it("gives up after 3 failures in a row", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const p = pollMuxUpload("u1", {});
    const done = expect(p).rejects.toThrow(/Failed to fetch/);
    await vi.advanceTimersByTimeAsync(3000 * 3);
    await done;
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("rejects on errored", async () => {
    fetchMock.mockResolvedValue(json({ status: "errored" }));
    await expect(pollMuxUpload("u1", {})).rejects.toThrow(/mux/i);
  });
  it("stops when aborted", async () => {
    fetchMock.mockResolvedValue(json({ status: "waiting" }));
    const ac = new AbortController();
    const p = pollMuxUpload("u1", { signal: ac.signal });
    const assertion = expect(p).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(3000);
    ac.abort();
    await assertion;
    const n = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(30000);
    expect(fetchMock).toHaveBeenCalledTimes(n);
  });
  it("gives up after 15 minutes", async () => {
    fetchMock.mockResolvedValue(json({ status: "processing" }));
    const p = pollMuxUpload("u1", {});
    const assertion = expect(p).rejects.toThrow(/timed out/i);
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000 + 6000);
    await assertion;
  });
});

describe("formatDuration", () => {
  it("formats m:ss and h:mm:ss", () => {
    expect(formatDuration(45)).toBe("0:45");
    expect(formatDuration(1312)).toBe("21:52");
    expect(formatDuration(3723)).toBe("1:02:03");
    expect(formatDuration(65.6)).toBe("1:06");
  });
});

describe("muxPlaybackId in the draft diff", () => {
  it("marks a lesson edited when only muxPlaybackId changes", () => {
    const base = learning([course("a", [mod("m1", [lesson("l1")])])]);
    const draft = updateLesson(base, "a", "m1", "l1", { muxPlaybackId: "pb" });
    const r = summarize(base, draft);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ kind: "edited", entity: "lesson" });
  });
});
