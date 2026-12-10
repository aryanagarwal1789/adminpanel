import { PORTALS, type Portal } from "./portalBranding";

/** Optional per-portal overrides of a shared image URL. Empty = use the shared image. */
export type PortalImages = { cokeworld?: string; britanniaworld?: string; platform?: string };

export const OVERRIDE_PORTALS = (["cokeworld", "britanniaworld", "platform"] as const).map(
  (v) => PORTALS.find((p) => p.value === v)!,
);

export function setPortalImage(
  map: PortalImages | undefined,
  portal: Portal,
  url: string,
): PortalImages | undefined {
  const next: Record<string, string> = { ...(map ?? {}) };
  const v = url.trim();
  if (v) next[portal] = v;
  else delete next[portal];
  return Object.keys(next).length ? (next as PortalImages) : undefined;
}
