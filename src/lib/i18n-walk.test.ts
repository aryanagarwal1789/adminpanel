import { describe, expect, it } from "vitest";
import { exportableRows, walkPageStrings, type TranslatableBlock } from "./i18n-walk";

const blocks: TranslatableBlock[] = [
  { id: "nav", type: "slick-sc-navbar", globalId: "global-navbar", fields: { cta: "Book a Demo" } },
  { id: "faq", type: "slick-eb2b-faq", fields: { pillText: "FAQ Section" } },
  { id: "foot", type: "slick-sc-footer-v2", fields: { ctaLabel: "Get a Demo" } },
];
const rows = walkPageStrings("beat-iq", blocks, (t) => t);

describe("exportableRows", () => {
  it("keeps a page's own (unlinked) footer in the export", () => {
    const keys = exportableRows(rows, blocks, false).map((r) => r.key);
    expect(keys).toContain("beat-iq.foot.ctaLabel");
    expect(keys).toContain("beat-iq.faq.pillText");
  });

  it("drops a block linked to a _globals component — its copy is translated on _globals", () => {
    const keys = exportableRows(rows, blocks, false).map((r) => r.key);
    expect(keys).not.toContain("beat-iq.nav.cta");
  });

  it("keeps every block when exporting _globals itself", () => {
    expect(exportableRows(rows, blocks, true)).toHaveLength(rows.length);
  });

  it("exports only the page's own Dare to Compare rows from a linked footer", () => {
    const linked: TranslatableBlock[] = [
      {
        id: "foot",
        type: "slick-sc-footer-v2",
        globalId: "global-footer",
        fields: {
          ctaLabel: "Get a Demo",
          dtcHeadingPre: "Show Us a Better IR. Win ",
          dtcFeatures: [{ text: "Audited by Big 4" }],
        },
      },
    ];
    const keys = exportableRows(
      walkPageStrings("ir", linked, (t) => t),
      linked,
      false,
    ).map((r) => r.key);
    expect(keys).toEqual(["ir.foot.dtcHeadingPre", "ir.foot.dtcFeatures.0.text"]);
  });
});
