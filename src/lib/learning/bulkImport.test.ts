import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildTemplate, planImport, TEMPLATE_COLUMNS, type ImportRow } from "./bulkImport";
import { course, learning, lesson, mod } from "./fixtures";

const base = () =>
  learning([
    course(
      "ai-native-sfa",
      [mod("plan-your-day", [lesson("l1", { title: "Beat Plan" })], { title: "Plan Your Day" })],
      {
        title: "SFA",
      },
    ),
    course("ai-native-dms", [], { title: "DMS" }),
  ]);

const row = (over: Partial<Record<(typeof TEMPLATE_COLUMNS)[number], string>> = {}): ImportRow => ({
  Product: "SFA",
  Module: "Plan Your Day",
  "Feature Title": "Route Optimisation",
  ...over,
});

describe("planImport", () => {
  it("adds features to an existing module, matched by product title and module title", () => {
    const r = planImport(base(), [
      row({
        Description: "Shortest route",
        Duration: "1:30",
        "Video URL": "https://youtu.be/abc",
        "Thumbnail URL": "https://cdn/x.png",
        "Built for Coke": "Y",
        "Hide Info": "no",
      }),
    ]);
    expect(r.errors).toEqual([]);
    expect(r.added).toBe(1);
    const lessons = r.draft!.courses[0].modules[0].lessons;
    expect(lessons.map((l) => l.title)).toEqual(["Beat Plan", "Route Optimisation"]);
    expect(lessons[1]).toMatchObject({
      description: "Shortest route",
      duration: "1:30",
      videoUrl: "https://youtu.be/abc",
      thumbnail: "https://cdn/x.png",
      builtForCoke: true,
      hideInfo: false,
      order: 1,
    });
    expect(lessons[1].id).toMatch(/^lesson-/);
  });

  it("matches product and module by id too, ignoring case and stray whitespace", () => {
    const r = planImport(base(), [row({ Product: " AI-NATIVE-SFA ", Module: "\tplan-your-day" })]);
    expect(r.errors).toEqual([]);
    expect(r.draft!.courses[0].modules).toHaveLength(1);
    expect(r.draft!.courses[0].modules[0].lessons).toHaveLength(2);
  });

  it("creates a missing module once, under the named product, for features across products", () => {
    const r = planImport(base(), [
      row({ Product: "DMS", Module: "Claims", "Feature Title": "Raise claim" }),
      row({ Product: "DMS", Module: "claims", "Feature Title": "Approve claim" }),
      row({ "Feature Title": "Van Sales" }),
    ]);
    expect(r.errors).toEqual([]);
    expect(r.added).toBe(3);
    expect(r.createdModules).toEqual(['"DMS" › "Claims"']);
    const dms = r.draft!.courses[1];
    expect(dms.modules).toHaveLength(1);
    expect(dms.modules[0]).toMatchObject({ moduleId: "claims", title: "Claims" });
    expect(dms.modules[0].lessons.map((l) => [l.title, l.order])).toEqual([
      ["Raise claim", 0],
      ["Approve claim", 1],
    ]);
    expect(r.draft!.courses[0].modules[0].lessons).toHaveLength(2);
  });

  it("gives a new module an id no course or module already uses", () => {
    const d = base();
    d.courses[0].modules.push(mod("claims", []));
    const r = planImport(d, [row({ Product: "DMS", Module: "Claims" })]);
    expect(r.draft!.courses[1].modules[0].moduleId).toBe("claims-2");
  });

  it("skips and reports features that already exist, without touching them", () => {
    const d = base();
    const r = planImport(d, [
      row({ "Feature Title": " beat plan ", Description: "would overwrite" }),
      row(),
    ]);
    expect(r.errors).toEqual([]);
    expect(r.skipped).toEqual([
      { row: 2, message: 'Feature "beat plan" already exists in "SFA" › "Plan Your Day".' },
    ]);
    expect(r.added).toBe(1);
    expect(r.draft!.courses[0].modules[0].lessons[0]).toEqual(d.courses[0].modules[0].lessons[0]);
  });

  it("rejects the whole file and lists every bad row with its spreadsheet row number", () => {
    const r = planImport(base(), [
      row(),
      row({ Product: "" }),
      row({ Product: "Nope" }),
      row({ Module: "", "Feature Title": "" }),
      row({ "Video URL": "youtube.com/x", "Built for Coke": "maybe" }),
      row({ Duration: "90 sec" }),
      row(),
    ]);
    expect(r.draft).toBeNull();
    expect(r.added).toBe(0);
    expect(r.errors).toEqual([
      { row: 3, message: "Product is required." },
      {
        row: 4,
        message: 'Product "Nope" not found. Use a course title or ID from the Learning Portal.',
      },
      { row: 5, message: "Module is required." },
      { row: 5, message: "Feature Title is required." },
      { row: 6, message: "Video URL must start with http:// or https://." },
      { row: 6, message: 'Built for Coke must be Y or N (got "maybe").' },
      { row: 7, message: 'Duration must look like 1:30 or 1:02:30 (got "90 sec").' },
      { row: 8, message: 'Duplicate of row 2: "SFA" › "Plan Your Day" › "Route Optimisation".' },
    ]);
  });

  it("rejects a product title that two courses share", () => {
    const d = base();
    d.courses[1].title = "sfa";
    const r = planImport(d, [row()]);
    expect(r.errors).toEqual([
      { row: 2, message: 'Product "SFA" matches more than one course; use the course ID instead.' },
    ]);
  });

  it("ignores blank rows and reports an empty file", () => {
    expect(planImport(base(), [{ Product: " ", Module: "", "Feature Title": "" }]).errors).toEqual([
      { row: 0, message: "The file has no feature rows." },
    ]);
  });

  it("reports missing template columns instead of row errors", () => {
    const r = planImport(base(), [{ Product: "SFA", Feature: "x" }]);
    expect(r.errors).toEqual([
      { row: 1, message: "Missing column(s): Module, Feature Title. Download the template." },
    ]);
  });

  it("imports thousands of features across products in one go", () => {
    const rows: ImportRow[] = [];
    for (let i = 0; i < 5000; i++)
      rows.push(
        row({
          Product: i % 2 ? "SFA" : "DMS",
          Module: `Module ${i % 50}`,
          "Feature Title": `Feature ${i}`,
          Description: "Lorem ipsum dolor sit amet, consectetur adipiscing elit.",
          "Video URL": `https://youtu.be/${i}`,
        }),
      );
    const t = performance.now();
    const r = planImport(base(), rows);
    expect(performance.now() - t).toBeLessThan(2000);
    expect(r.errors).toEqual([]);
    expect(r.added).toBe(5000);
    const total = r.draft!.courses.reduce(
      (n, c) => n + c.modules.reduce((k, m) => k + m.lessons.length, 0),
      0,
    );
    expect(total).toBe(5001);
  });
});

describe("buildTemplate", () => {
  const sheet = (wb: XLSX.WorkBook, name: string) =>
    XLSX.utils.sheet_to_json<ImportRow>(wb.Sheets[name], { defval: "", raw: false });

  // The importer reads the Features sheet: an example row there would be
  // imported as a real feature when the admin types below it.
  it("leaves the Features sheet empty under the headers and keeps the example apart", () => {
    const wb = buildTemplate(base());
    expect(wb.SheetNames).toEqual(["Features", "Example", "Products & Modules"]);
    expect(XLSX.utils.sheet_to_json(wb.Sheets.Features, { header: 1 })).toEqual([
      [...TEMPLATE_COLUMNS],
    ]);
    expect(sheet(wb, "Example")).toHaveLength(1);
    expect(planImport(base(), sheet(wb, "Example")).errors).toEqual([]);
  });

  it("lists every product and module, including products without modules", () => {
    expect(sheet(buildTemplate(base()), "Products & Modules")).toEqual([
      {
        Product: "SFA",
        "Product ID": "ai-native-sfa",
        Module: "Plan Your Day",
        "Module ID": "plan-your-day",
        Features: "1",
      },
      { Product: "DMS", "Product ID": "ai-native-dms", Module: "", "Module ID": "", Features: "0" },
    ]);
  });
});
