import { useRef, useState } from "react";
import * as XLSX from "xlsx";
import { useLearning } from "@/lib/learning/LearningProvider";
import {
  buildTemplate,
  planImport,
  type ImportPlan,
  type ImportRow,
  type RowMessage,
} from "@/lib/learning/bulkImport";
import { saveBtn, secBtn } from "./styles";

const rowLabel = (m: RowMessage) => (m.row ? `Row ${m.row}` : "File");

function MessageList({ items, color }: { items: RowMessage[]; color: string }) {
  return (
    <div
      style={{
        maxHeight: 260,
        overflowY: "auto",
        background: "#0f172a",
        border: "1px solid #334155",
        borderRadius: 6,
        padding: "8px 12px",
        fontSize: 12,
        lineHeight: 1.7,
      }}
    >
      {items.map((m, i) => (
        <div key={i}>
          <span style={{ color, fontWeight: 600 }}>{rowLabel(m)}:</span>{" "}
          <span style={{ color: "#cbd5e1" }}>{m.message}</span>
        </div>
      ))}
    </div>
  );
}

export function BulkImport() {
  const L = useLearning();
  const fileRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<{ file: string; plan: ImportPlan } | null>(null);

  const readFile = async (file: File) => {
    if (!L.draft) return;
    let rows: ImportRow[];
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const ws = wb.Sheets["Features"] ?? wb.Sheets[wb.SheetNames[0]];
      rows = XLSX.utils.sheet_to_json<ImportRow>(ws, { defval: "", raw: false });
    } catch {
      setResult({
        file: file.name,
        plan: {
          draft: null,
          errors: [{ row: 0, message: "Couldn't read that file. Upload the .xlsx template." }],
          skipped: [],
          added: 0,
          createdModules: [],
        },
      });
      return;
    }
    setResult({ file: file.name, plan: planImport(L.draft, rows) });
  };

  const apply = () => {
    const next = result?.plan.draft;
    if (next) L.edit(() => next);
    setResult(null);
  };

  const plan = result?.plan;
  return (
    <>
      <button
        style={{ ...secBtn, whiteSpace: "nowrap" }}
        disabled={!L.draft}
        onClick={() =>
          L.draft && XLSX.writeFile(buildTemplate(L.draft), "learning-features-template.xlsx")
        }
      >
        Download template
      </button>
      <button
        style={{ ...secBtn, whiteSpace: "nowrap" }}
        disabled={!L.draft}
        onClick={() => fileRef.current?.click()}
      >
        Import features (Excel)
      </button>
      <input
        ref={fileRef}
        type="file"
        accept=".xlsx,.xls"
        style={{ display: "none" }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void readFile(file);
        }}
      />

      {result && plan && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            background: "rgba(0,0,0,0.6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
          onClick={() => setResult(null)}
        >
          <div
            style={{
              background: "#1e293b",
              borderRadius: 12,
              padding: "24px 28px",
              width: 640,
              maxWidth: "95vw",
              maxHeight: "90vh",
              overflowY: "auto",
              boxShadow: "0 8px 40px rgba(0,0,0,0.4)",
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: "#f1f5f9" }}>
              Import features — {result.file}
            </h3>

            {plan.draft ? (
              <div style={{ color: "#cbd5e1", fontSize: 13, lineHeight: 1.6 }}>
                <strong style={{ color: "#4ade80" }}>{plan.added}</strong> feature
                {plan.added === 1 ? "" : "s"} will be added to the draft
                {plan.createdModules.length > 0 && (
                  <>
                    , with <strong>{plan.createdModules.length}</strong> new module
                    {plan.createdModules.length === 1 ? "" : "s"}
                    {plan.createdModules.length <= 5 && <>: {plan.createdModules.join(", ")}</>}
                  </>
                )}
                . Nothing goes live until you Publish.
              </div>
            ) : (
              <div style={{ color: "#f87171", fontSize: 13, fontWeight: 600 }}>
                Nothing was imported: fix{" "}
                {plan.errors.length === 1 ? "this error" : `these ${plan.errors.length} errors`} and
                upload the file again.
              </div>
            )}
            {plan.errors.length > 0 && <MessageList items={plan.errors} color="#f87171" />}

            {plan.skipped.length > 0 && (
              <>
                <div style={{ color: "#fbbf24", fontSize: 13 }}>
                  {plan.skipped.length} row{plan.skipped.length === 1 ? "" : "s"} skipped: the
                  feature already exists and was left unchanged.
                </div>
                <MessageList items={plan.skipped} color="#fbbf24" />
              </>
            )}

            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button style={secBtn} onClick={() => setResult(null)}>
                {plan.draft ? "Cancel" : "Close"}
              </button>
              {plan.draft && plan.added > 0 && (
                <button style={saveBtn} onClick={apply}>
                  Add {plan.added} feature{plan.added === 1 ? "" : "s"} to draft
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
