import { describe, expect, it } from "vitest";
import {
  addCourse,
  addLesson,
  addModule,
  fromServer,
  removeCourse,
  removeLesson,
  removeModule,
  reorderCourses,
  reorderLessons,
  reorderModules,
  setHideFeatureInfo,
  updateCourse,
  updateLesson,
  updateModule,
  withBuiltFor,
} from "./draft";
import { course, learning, lesson, mod } from "./fixtures";
import type { LearningLesson } from "./types";

const base = () =>
  learning([
    course("a", [mod("m1", [lesson("l1"), lesson("l2")]), mod("m2", [lesson("l3")])]),
    course("b", []),
    course("c", []),
  ]);

describe("fromServer", () => {
  it("deep-clones, defaults modules and sets order from index", () => {
    const src = base();
    (src.courses[1] as { modules?: unknown }).modules = undefined;
    const d = fromServer(src);
    expect(d).not.toBe(src);
    expect(d.courses[1].modules).toEqual([]);
    expect(d.courses.map((c) => c.order)).toEqual([0, 1, 2]);
    expect(d.courses[0].modules[0].lessons.map((l) => l.order)).toEqual([0, 1]);
    expect(d.courses[0].modules[0]).not.toBe(src.courses[0].modules[0]);
    expect(d.revision).toBe(3);
  });
});

describe("fromServer lesson order", () => {
  it("sorts lessons by order (stable) before renumbering to index", () => {
    const src = learning([
      course("a", [
        mod("m1", [
          lesson("x", { order: 2 }),
          lesson("y", { order: 0 }),
          lesson("z", { order: 1 }),
          lesson("t1", { order: 5 }),
          lesson("t2", { order: 5 }),
        ]),
      ]),
    ]);
    const lessons = fromServer(src).courses[0].modules[0].lessons;
    expect(lessons.map((l) => l.id)).toEqual(["y", "z", "x", "t1", "t2"]);
    expect(lessons.map((l) => l.order)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe("course ops", () => {
  it("addCourse appends with order, immutably", () => {
    const d = base();
    const n = addCourse(d, course("z", []));
    expect(n.courses.map((c) => c.courseId)).toEqual(["a", "b", "c", "z"]);
    expect(n.courses[3].order).toBe(3);
    expect(d.courses).toHaveLength(3);
  });
  it("updateCourse patches only that course", () => {
    const d = base();
    const n = updateCourse(d, "b", { title: "New" });
    expect(n.courses[1].title).toBe("New");
    expect(n.courses[0]).toBe(d.courses[0]);
    expect(d.courses[1].title).toBe("Course b");
  });
  it("removeCourse drops and renumbers", () => {
    const n = removeCourse(base(), "a");
    expect(n.courses.map((c) => [c.courseId, c.order])).toEqual([
      ["b", 0],
      ["c", 1],
    ]);
  });
  it("reorderCourses moves from->to and renumbers", () => {
    const n = reorderCourses(base(), 0, 2);
    expect(n.courses.map((c) => c.courseId)).toEqual(["b", "c", "a"]);
    expect(n.courses.map((c) => c.order)).toEqual([0, 1, 2]);
  });
  it("unknown id is a no-op", () => {
    const d = base();
    expect(updateCourse(d, "nope", { title: "x" }).courses).toEqual(d.courses);
  });
});

describe("module ops", () => {
  it("addModule appends", () => {
    const n = addModule(base(), "b", mod("m9", []));
    expect(n.courses[1].modules.map((m) => m.moduleId)).toEqual(["m9"]);
  });
  it("updateModule patches", () => {
    const n = updateModule(base(), "a", "m2", { title: "T" });
    expect(n.courses[0].modules[1].title).toBe("T");
    expect(n.courses[0].modules[0].title).toBe("Module m1");
  });
  it("removeModule drops", () => {
    const n = removeModule(base(), "a", "m1");
    expect(n.courses[0].modules.map((m) => m.moduleId)).toEqual(["m2"]);
  });
  it("reorderModules moves", () => {
    const n = reorderModules(base(), "a", 0, 1);
    expect(n.courses[0].modules.map((m) => m.moduleId)).toEqual(["m2", "m1"]);
  });
});

describe("lesson ops", () => {
  it("addLesson appends with order", () => {
    const n = addLesson(base(), "a", "m2", lesson("l9"));
    const ls = n.courses[0].modules[1].lessons;
    expect(ls.map((l) => [l.id, l.order])).toEqual([
      ["l3", 0],
      ["l9", 1],
    ]);
  });
  it("updateLesson patches", () => {
    const n = updateLesson(base(), "a", "m1", "l2", { title: "X", builtFor: "cokeworld" });
    expect(n.courses[0].modules[0].lessons[1]).toMatchObject({ title: "X", builtFor: "cokeworld" });
  });
  it("updateLesson carries workflowImage and hideInfo", () => {
    const n = updateLesson(base(), "a", "m1", "l2", { workflowImage: "https://i/w.png", hideInfo: true });
    expect(n.courses[0].modules[0].lessons[1]).toMatchObject({
      workflowImage: "https://i/w.png",
      hideInfo: true,
    });
  });
  it("fromServer keeps the new lesson and root fields", () => {
    const b = base();
    b.hideFeatureInfo = true;
    b.courses[0].modules[0].lessons[0].workflowImage = "u";
    const d = fromServer(b);
    expect(d.hideFeatureInfo).toBe(true);
    expect(d.courses[0].modules[0].lessons[0].workflowImage).toBe("u");
  });
  it("fromServer sets builtFor, falling back to cokeworld for legacy builtForCoke", () => {
    const b = base();
    const ls = b.courses[0].modules[0].lessons as (LearningLesson & { builtForCoke?: boolean })[];
    Object.assign(ls[0], { builtFor: "britanniaworld", builtForCoke: false });
    Object.assign(ls[1], { builtForCoke: true });
    const [l1, l2] = fromServer(b).courses[0].modules[0].lessons;
    expect(l1).toMatchObject({ builtFor: "britanniaworld" });
    expect(l2).toMatchObject({ builtFor: "cokeworld" });
    expect("builtForCoke" in l1 || "builtForCoke" in l2).toBe(false);
  });
  it("withBuiltFor leaves a lesson for all portals without builtFor", () => {
    const l = withBuiltFor({ ...lesson("x"), builtForCoke: false } as LearningLesson);
    expect("builtFor" in l || "builtForCoke" in l).toBe(false);
    expect(withBuiltFor({ ...lesson("y"), builtFor: "nope" } as unknown as LearningLesson)).toEqual(
      lesson("y"),
    );
  });
  it("setHideFeatureInfo sets the root flag", () => {
    expect(setHideFeatureInfo(base(), true).hideFeatureInfo).toBe(true);
  });
  it("removeLesson drops and renumbers", () => {
    const n = removeLesson(base(), "a", "m1", "l1");
    expect(n.courses[0].modules[0].lessons.map((l) => [l.id, l.order])).toEqual([["l2", 0]]);
  });
  it("reorderLessons moves and renumbers", () => {
    const n = reorderLessons(base(), "a", "m1", 1, 0);
    expect(n.courses[0].modules[0].lessons.map((l) => [l.id, l.order])).toEqual([
      ["l2", 0],
      ["l1", 1],
    ]);
  });
  it("does not mutate input", () => {
    const d = base();
    const snap = JSON.stringify(d);
    removeLesson(d, "a", "m1", "l1");
    reorderLessons(d, "a", "m1", 1, 0);
    expect(JSON.stringify(d)).toBe(snap);
  });
});
