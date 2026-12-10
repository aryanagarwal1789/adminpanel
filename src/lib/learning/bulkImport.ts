import * as XLSX from "xlsx";
import { newLessonId, toId, uniqueId } from "./ids";
import { allIds } from "./store";
import type { BuiltFor, Learning, LearningCourse, LearningLesson, LearningModule } from "./types";

// Excel bulk upload of lessons into course › module (ANSTP-646; the ticket calls them features).
// Rules agreed for the ticket: any invalid row rejects the whole file; a
// lesson that already exists is skipped and reported, never overwritten; the
// product (course) must exist, a missing module is created.

export const TEMPLATE_COLUMNS = [
  "Product",
  "Module",
  "Lesson Title",
  "Description",
  "Duration",
  "Video URL",
  "Thumbnail URL",
  "Built for",
  "Hide Info",
] as const;

// Files made from the old template carry a Y/N "Built for Coke" column; still read it.
const LEGACY_BUILT_FOR_COKE = "Built for Coke";
const READ_COLUMNS = [...TEMPLATE_COLUMNS, LEGACY_BUILT_FOR_COKE] as const;

type TemplateColumn = (typeof TEMPLATE_COLUMNS)[number];
type Column = (typeof READ_COLUMNS)[number];
const REQUIRED: Column[] = ["Product", "Module", "Lesson Title"];

/** One sheet row keyed by header, as XLSX.utils.sheet_to_json returns it. */
export type ImportRow = Record<string, unknown>;

export interface RowMessage {
  /** Spreadsheet row number (header = 1); 0 for the file as a whole. */
  row: number;
  message: string;
}

export interface ImportPlan {
  /** Draft with the lessons added; null when the file is rejected. */
  draft: Learning | null;
  errors: RowMessage[];
  skipped: RowMessage[];
  added: number;
  /** `"Course" › "Module"` labels of the modules the import creates. */
  createdModules: string[];
}

const TEMPLATE_EXAMPLE: Record<TemplateColumn, string> = {
  Product: "SFA",
  Module: "Plan Your Day",
  "Lesson Title": "Route Optimisation",
  Description: "Plans the shortest beat for the day.",
  Duration: "1:30",
  "Video URL": "https://www.youtube.com/watch?v=xxxxxxxxxxx",
  "Thumbnail URL": "",
  "Built for": "All portals",
  "Hide Info": "N",
};

/**
 * Template workbook. Lessons (read by the import) holds only the headers; the
 * example sits on its own sheet so it is never imported by accident; Products &
 * Modules lists what exists today.
 */
export function buildTemplate(draft: Learning): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const cols = TEMPLATE_COLUMNS.map((c) => ({ wch: c === "Description" ? 50 : 22 }));
  const lessonsSheet = XLSX.utils.aoa_to_sheet([[...TEMPLATE_COLUMNS]]);
  lessonsSheet["!cols"] = cols;
  XLSX.utils.book_append_sheet(wb, lessonsSheet, "Lessons");
  const example = XLSX.utils.json_to_sheet([TEMPLATE_EXAMPLE], { header: [...TEMPLATE_COLUMNS] });
  example["!cols"] = cols;
  XLSX.utils.book_append_sheet(wb, example, "Example");
  const products = draft.courses.flatMap((c) =>
    (c.modules.length ? c.modules : [null]).map((m) => ({
      Product: c.title.trim() || c.courseId,
      "Product ID": c.courseId,
      Module: m?.title ?? "",
      "Module ID": m?.moduleId ?? "",
      Lessons: m?.lessons.length ?? 0,
    })),
  );
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(products), "Products & Modules");
  return wb;
}

const clean = (v: unknown) => String(v ?? "").trim();
const key = (s: string) => s.trim().toLowerCase();
const q = (s: string) => `"${s}"`;
const DURATION = /^\d+:\d{2}(:\d{2})?$/;
const YES = new Set(["y", "yes", "true", "1"]);
const NO = new Set(["n", "no", "false", "0"]);
// "Built for" values, compared without case or spaces; "" = all portals.
const BUILT_FOR: Record<string, BuiltFor | ""> = {
  allportals: "",
  all: "",
  coke: "cokeworld",
  cokeworld: "cokeworld",
  britannia: "britanniaworld",
  britanniaworld: "britanniaworld",
};
const builtForKey = (s: string) => s.replace(/\s+/g, "").toLowerCase();

// sheet_to_json skips empty rows, so the real row comes from its hidden __rowNum__.
const rowNumber = (r: ImportRow, i: number) => {
  const n = (r as { __rowNum__?: unknown }).__rowNum__;
  return typeof n === "number" ? n + 1 : i + 2;
};

/** Values by template column, whatever the header's case or spacing. */
function byColumn(r: ImportRow): Partial<Record<Column, string>> {
  const out: Partial<Record<Column, string>> = {};
  const cols = new Map(READ_COLUMNS.map((c) => [key(c), c]));
  for (const [k, v] of Object.entries(r)) {
    const c = cols.get(key(k));
    if (c) out[c] = clean(v);
  }
  return out;
}

export function planImport(draft: Learning, rows: ImportRow[]): ImportPlan {
  const errors: RowMessage[] = [];
  const skipped: RowMessage[] = [];
  const reject = (): ImportPlan => ({ draft: null, errors, skipped, added: 0, createdModules: [] });

  const headers = new Set(rows.flatMap((r) => Object.keys(r).map(key)));
  const missing = REQUIRED.filter((c) => !headers.has(key(c)));
  if (rows.length && missing.length) {
    errors.push({
      row: 1,
      message: `Missing column(s): ${missing.join(", ")}. Download the template.`,
    });
    return reject();
  }
  // The legacy Y/N column counts only when the file has no "Built for" column.
  const legacyCoke = !headers.has(key("Built for")) && headers.has(key(LEGACY_BUILT_FOR_COKE));

  // Product = course, matched by course id or (unique) title.
  const coursesByKey = new Map<string, LearningCourse[]>();
  for (const c of draft.courses)
    for (const k of new Set([key(c.courseId), key(c.title)]))
      if (k) coursesByKey.set(k, [...(coursesByKey.get(k) ?? []), c]);

  const takenIds = new Set(allIds(draft));
  // Lessons to append, per course id › module id. New modules are created here.
  const additions = new Map<string, Map<string, LearningLesson[]>>();
  const newModules = new Map<string, LearningModule[]>();
  const createdModules: string[] = [];
  const seen = new Map<string, number>();
  let any = false;

  rows.forEach((raw, i) => {
    const n = rowNumber(raw, i);
    const v = byColumn(raw);
    if (READ_COLUMNS.every((c) => !v[c])) return;
    any = true;
    const before = errors.length;
    const err = (message: string) => errors.push({ row: n, message });

    const product = v.Product ?? "";
    const moduleName = v.Module ?? "";
    const title = v["Lesson Title"] ?? "";
    let course: LearningCourse | undefined;
    if (!product) err("Product is required.");
    else {
      const hits = coursesByKey.get(key(product)) ?? [];
      if (hits.length === 0)
        err(`Product ${q(product)} not found. Use a course title or ID from the Learning Portal.`);
      else if (hits.length > 1)
        err(`Product ${q(product)} matches more than one course; use the course ID instead.`);
      else course = hits[0];
    }
    if (!moduleName) err("Module is required.");
    if (!title) err("Lesson Title is required.");
    for (const c of ["Video URL", "Thumbnail URL"] as const)
      if (v[c] && !/^https?:\/\//i.test(v[c]!)) err(`${c} must start with http:// or https://.`);
    const yesNo: Column[] = legacyCoke ? [LEGACY_BUILT_FOR_COKE, "Hide Info"] : ["Hide Info"];
    for (const c of yesNo)
      if (v[c] && !YES.has(key(v[c]!)) && !NO.has(key(v[c]!)))
        err(`${c} must be Y or N (got ${q(v[c]!)}).`);
    let builtFor: BuiltFor | "" = "";
    if (legacyCoke)
      builtFor =
        v[LEGACY_BUILT_FOR_COKE] && YES.has(key(v[LEGACY_BUILT_FOR_COKE]!)) ? "cokeworld" : "";
    else if (v["Built for"]) {
      const b = BUILT_FOR[builtForKey(v["Built for"])];
      if (b === undefined)
        err(`Built for must be All portals, Coke or Britannia (got ${q(v["Built for"])}).`);
      else builtFor = b;
    }
    if (v.Duration && !DURATION.test(v.Duration))
      err(`Duration must look like 1:30 or 1:02:30 (got ${q(v.Duration)}).`);
    if (errors.length > before || !course) return;

    // Module: existing (by id or title) or one this import creates.
    const created = newModules.get(course.courseId) ?? [];
    let m =
      course.modules.find(
        (x) => key(x.moduleId) === key(moduleName) || key(x.title) === key(moduleName),
      ) ?? created.find((x) => key(x.title) === key(moduleName));
    if (!m) {
      const moduleId = uniqueId(toId(moduleName) || "module", takenIds);
      takenIds.add(moduleId);
      m = { moduleId, title: moduleName, lessons: [] };
      newModules.set(course.courseId, [...created, m]);
      createdModules.push(`${q(course.title || course.courseId)} › ${q(moduleName)}`);
    }

    const where = `${q(course.title || course.courseId)} › ${q(m.title)}`;
    const dupKey = `${course.courseId}\n${m.moduleId}\n${key(title)}`;
    const first = seen.get(dupKey);
    if (first !== undefined) {
      err(`Duplicate of row ${first}: ${where} › ${q(title)}.`);
      return;
    }
    seen.set(dupKey, n);
    if (m.lessons.some((l) => key(l.title) === key(title))) {
      skipped.push({ row: n, message: `Lesson ${q(title)} already exists in ${where}.` });
      return;
    }

    const lesson: LearningLesson = {
      id: newLessonId(),
      title,
      description: v.Description ?? "",
      duration: v.Duration ?? "",
      videoUrl: v["Video URL"] ?? "",
      thumbnail: v["Thumbnail URL"] ?? "",
      order: 0,
    };
    if (builtFor) lesson.builtFor = builtFor;
    if (v["Hide Info"]) lesson.hideInfo = YES.has(key(v["Hide Info"]));
    const perCourse = additions.get(course.courseId) ?? new Map<string, LearningLesson[]>();
    perCourse.set(m.moduleId, [...(perCourse.get(m.moduleId) ?? []), lesson]);
    additions.set(course.courseId, perCourse);
  });

  if (!any) errors.push({ row: 0, message: "The file has no lesson rows." });
  if (errors.length) return reject();

  let added = 0;
  const courses = draft.courses.map((c) => {
    const perCourse = additions.get(c.courseId);
    if (!perCourse) return c;
    const modules = [...c.modules, ...(newModules.get(c.courseId) ?? [])].map((m) => {
      const extra = perCourse.get(m.moduleId);
      if (!extra) return m;
      added += extra.length;
      const lessons = [...m.lessons, ...extra].map((l, i) =>
        l.order === i ? l : { ...l, order: i },
      );
      return { ...m, lessons };
    });
    return { ...c, modules };
  });
  return { draft: { ...draft, courses }, errors, skipped, added, createdModules };
}
