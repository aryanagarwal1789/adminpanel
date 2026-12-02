import { useState } from "react";
import { UploadInput } from "@/routes/admin/upload-input";
import { OVERRIDE_PORTALS, setPortalImage, type PortalImages } from "@/lib/portalImages";

interface Props {
  value?: PortalImages;
  onChange: (next: PortalImages | undefined) => void;
  accept?: string;
}

const muted = { color: "#94a3b8", fontSize: 13 } as const;

/** Collapsed "Per-portal images" row: optional image per portal, shared image used when empty. */
export function PortalImageOverrides({ value, onChange, accept = "image/*" }: Props) {
  const [open, setOpen] = useState(() =>
    OVERRIDE_PORTALS.some((p) => !!value?.[p.value as keyof PortalImages]),
  );
  return (
    <div style={{ marginTop: 8 }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        style={{ ...muted, background: "none", border: "none", padding: 0, cursor: "pointer" }}
      >
        {open ? "▾" : "▸"} Per-portal images
      </button>
      {open && (
        <div style={{ marginTop: 8 }}>
          <div style={{ ...muted, marginBottom: 8 }}>Leave empty to use the default image.</div>
          {OVERRIDE_PORTALS.map((p) => (
            <div key={p.value} style={{ marginBottom: 10 }}>
              <label style={{ ...muted, marginBottom: 6, display: "block" }}>{p.label}</label>
              <UploadInput
                value={value?.[p.value as keyof PortalImages] ?? ""}
                onChange={(url) => onChange(setPortalImage(value, p.value, url))}
                accept={accept}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
