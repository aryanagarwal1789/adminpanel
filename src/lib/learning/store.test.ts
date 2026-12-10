import { describe, expect, it } from "vitest";
import {
  allIds,
  blankCourse,
  courseIdProblem,
  hasServerRevision,
  buildPublishPayload,
  clearStoredDraft,
  isStale,
  loadStoredDraft,
  newModuleId,
  rebaseDraft,
  resolveDraft,
  saveStoredDraft,
} from "./store";
import { fromServer, updateCourse } from "./draft";
import { summarize } from "./diff";
import { course, learning, lesson, mod } from "./fixtures";

function memoryStorage(initial: Record<string, string> = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

const base = () => learning([course("a", [mod("m1", [lesson("l1")])])]);

describe("stored draft", () => {
  it("round-trips the draft with its base revision", () => {
    const s = memoryStorage();
    const state = { draft: updateCourse(base(), "a", { title: "X" }), draftBase: 3 };
    saveStoredDraft(state, s);
    expect(loadStoredDraft(s)).toEqual({ baseRevision: 3, draft: state.draft });
    clearStoredDraft(s);
    expect(loadStoredDraft(s)).toBeNull();
  });

  it("maps legacy builtForCoke lessons of a stored draft without showing a change", () => {
    const old = learning([
      course("a", [mod("m1", [{ ...lesson("l1"), builtForCoke: true } as never, lesson("l2")])]),
    ]);
    const s = memoryStorage({
      "learning-draft:v2": JSON.stringify({ baseRevision: 3, draft: old }),
    });
    const loaded = loadStoredDraft(s)!;
    const [l1, l2] = loaded.draft.courses[0].modules[0].lessons;
    expect(l1).toEqual({ ...lesson("l1"), builtFor: "cokeworld" });
    expect(l2).toEqual(lesson("l2"));
    // The server now returns both fields for the same lesson: no diff.
    const server = fromServer(
      learning([
        course("a", [
          mod("m1", [
            { ...lesson("l1"), builtFor: "cokeworld", builtForCoke: true } as never,
            { ...lesson("l2", { order: 1 }), builtForCoke: false } as never,
          ]),
        ]),
      ]),
    );
    expect(summarize(server, loaded.draft)).toEqual([]);
  });

  it("ignores corrupt storage and survives throwing storage", () => {
    expect(loadStoredDraft(memoryStorage({ "learning-draft:v2": "{nope" }))).toBeNull();
    expect(
      loadStoredDraft(memoryStorage({ "learning-draft:v2": '{"baseRevision":"x"}' })),
    ).toBeNull();
    const boom = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadStoredDraft(boom)).toBeNull();
    expect(() => saveStoredDraft({ draft: base(), draftBase: 3 }, boom)).not.toThrow();
    expect(() => clearStoredDraft(boom)).not.toThrow();
    expect(loadStoredDraft(null)).toBeNull();
  });
});

describe("resolveDraft", () => {
  it("restores a stored draft whose revision matches the base", () => {
    const b = base();
    const edited = updateCourse(b, "a", { title: "Edited" });
    const state = resolveDraft(b, { baseRevision: 3, draft: edited });
    expect(state.draft.courses[0].title).toBe("Edited");
    expect(isStale(b, state)).toBe(false);
  });

  it("restores a draft from an older revision as stale, until rebased", () => {
    const b = base();
    const state = resolveDraft(b, { baseRevision: 2, draft: updateCourse(b, "a", { title: "E" }) });
    expect(isStale(b, state)).toBe(true);
    const rebased = rebaseDraft(b, state);
    expect(rebased.draftBase).toBe(3);
    expect(rebased.draft.courses[0].title).toBe("E");
    expect(isStale(b, rebased)).toBe(false);
  });

  it("starts from a clone of the base when nothing is stored", () => {
    const b = base();
    const state = resolveDraft(b, null);
    expect(state.draftBase).toBe(3);
    expect(state.draft).toEqual(b);
    expect(state.draft).not.toBe(b);
  });
});

describe("buildPublishPayload", () => {
  it("sends baseRevision, hideFeatureInfo and a copy of the courses", () => {
    const state = { draft: base(), draftBase: 2 };
    const payload = buildPublishPayload(state);
    expect(Object.keys(payload).sort()).toEqual(["baseRevision", "courses", "hideFeatureInfo"]);
    expect(payload.hideFeatureInfo).toBe(false);
    expect(payload.baseRevision).toBe(2);
    expect(payload.courses[0].modules[0].lessons[0]).toEqual({
      ...state.draft.courses[0].modules[0].lessons[0],
      builtForCoke: false,
    });
    expect(payload.courses).not.toBe(state.draft.courses);
  });
});

describe("buildPublishPayload builtFor", () => {
  it("sends builtFor and the legacy builtForCoke mirror; all portals omits builtFor", () => {
    const b = learning([
      course("a", [
        mod("m1", [
          lesson("l1", { builtFor: "cokeworld" }),
          lesson("l2", { builtFor: "britanniaworld" }),
          lesson("l3"),
        ]),
      ]),
    ]);
    const [l1, l2, l3] = buildPublishPayload({ draft: b, draftBase: 2 }).courses[0].modules[0]
      .lessons;
    expect([l1.builtFor, l1.builtForCoke]).toEqual(["cokeworld", true]);
    expect([l2.builtFor, l2.builtForCoke]).toEqual(["britanniaworld", false]);
    expect("builtFor" in l3).toBe(false);
    expect(l3.builtForCoke).toBe(false);
  });
});

describe("buildPublishPayload new fields", () => {
  it("carries hideFeatureInfo and lesson fields", () => {
    const b = base();
    b.hideFeatureInfo = true;
    b.courses[0].modules[0].lessons[0].workflowImage = "u";
    const p = buildPublishPayload({ draft: b, draftBase: 2 });
    expect(p.hideFeatureInfo).toBe(true);
    expect(p.courses[0].modules[0].lessons[0].workflowImage).toBe("u");
  });
});

describe("buildPublishPayload portal images", () => {
  it("keeps course.imageByPortal and lesson.thumbnailByPortal", () => {
    const b = base();
    b.courses[0].imageByPortal = { cokeworld: "c" };
    b.courses[0].modules[0].lessons[0].thumbnailByPortal = { platform: "p" };
    const p = buildPublishPayload({ draft: b, draftBase: 2 });
    expect(p.courses[0].imageByPortal).toEqual({ cokeworld: "c" });
    expect(p.courses[0].modules[0].lessons[0].thumbnailByPortal).toEqual({ platform: "p" });
  });
});

describe("ids", () => {
  it("module and course ids are unique across every course and module", () => {
    const b = learning([course("a", [mod("intro", [])]), course("b", [mod("intro-2", [])])]);
    expect(allIds(b).sort()).toEqual(["a", "b", "intro", "intro-2"]);
    expect(newModuleId(b, "Intro")).toBe("intro-3");
    expect(newModuleId(b, "A")).toBe("a-2");
    expect(newModuleId(b, "!!!")).toBe("module");
  });

  it("blankCourse derives a unique id and starts with no modules", () => {
    const b = learning([course("sfa", [mod("sfa-2", [])])]);
    const c = blankCourse(b, {
      title: " SFA ",
      category: "sales",
      description: "d",
      enabled: true,
      productId: "",
    });
    expect(c.courseId).toBe("sfa-3");
    expect(c.title).toBe("SFA");
    expect(c.modules).toEqual([]);
    expect(c.order).toBe(1);
    expect("productId" in c).toBe(false);
    expect(
      blankCourse(b, {
        title: "x",
        category: "ir",
        description: "",
        enabled: false,
        productId: "p",
      }).productId,
    ).toBe("p");
  });
});

describe("course id field", () => {
  const b = () => learning([course("sfa", [mod("intro", [])])]);
  const fields = { title: "T", category: "sales", description: "", enabled: true };

  it("blankCourse uses an admin-chosen id, re-normalised", () => {
    expect(blankCourse(b(), { ...fields, courseId: " My Course! " }).courseId).toBe("my-course");
  });
  it("blankCourse falls back to the title-derived id when none given", () => {
    expect(blankCourse(b(), { ...fields, title: "SFA" }).courseId).toBe("sfa-2");
  });
  it("courseIdProblem flags empty ids and ids taken by a course or a module", () => {
    expect(courseIdProblem(b(), "")).toMatch(/required/i);
    expect(courseIdProblem(b(), "sfa")).toMatch(/already/i);
    expect(courseIdProblem(b(), "intro")).toMatch(/already/i);
    expect(courseIdProblem(b(), "fresh")).toBeNull();
  });
});

describe("hasServerRevision", () => {
  it("true only for a numeric revision on the learning object", () => {
    expect(hasServerRevision({ learning: { revision: 0, courses: [] } })).toBe(true);
    expect(hasServerRevision({ learning: { revision: 7 } })).toBe(true);
    expect(hasServerRevision({ learning: { courses: [] } })).toBe(false);
    expect(hasServerRevision({ learning: { revision: "3" } })).toBe(false);
    expect(hasServerRevision({})).toBe(false);
    expect(hasServerRevision(null)).toBe(false);
  });
});
