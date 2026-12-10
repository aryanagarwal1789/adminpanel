export type Portal = "cokeworld" | "britanniaworld" | "platform" | "experience";

export const PORTALS: { value: Portal; label: string; subtitle: string }[] = [
  {
    value: "cokeworld",
    label: "Coke",
    subtitle: "Colours and marketplace banner for the Coke platform portal",
  },
  {
    value: "britanniaworld",
    label: "Britannia",
    subtitle: "Colours and marketplace banner for the Britannia platform portal",
  },
  { value: "platform", label: "Platform", subtitle: "Marketplace banner for the platform portal" },
  {
    value: "experience",
    label: "Experience",
    subtitle: "Marketplace banner for the experience portal",
  },
];

/** Client portals whose accent colours are edited here; the others keep stored/teal colours. */
export const PORTALS_WITH_COLOURS: readonly Portal[] = ["cokeworld", "britanniaworld"];
export const hasOwnColours = (portal: Portal): boolean => PORTALS_WITH_COLOURS.includes(portal);

/** Form colours of a portal with its own colours before anything is stored. Britannia's are placeholders. */
export const DEFAULT_PORTAL_COLOURS: Partial<
  Record<Portal, { accent: string; accentDark: string }>
> = {
  cokeworld: { accent: "#F40009", accentDark: "#D4000A" },
  britanniaworld: { accent: "#E31E24", accentDark: "#B5121B" },
};

// The backend requires both colours for every portal; portals without their own colours fall back to these.
export const TEAL_ACCENT = "#0D9488";
export const TEAL_ACCENT_DARK = "#0F766E";

export interface BannerForm {
  enabled: boolean;
  image: string;
  headline: string;
  highlights: string[];
  tagline: string;
}

export interface PortalBranding {
  accent: string;
  accentDark: string;
  banner?: {
    enabled?: boolean;
    image?: string;
    headline?: string;
    highlights?: string[];
    tagline?: string;
  };
}

export function buildBrandingPayload(
  portal: Portal,
  formColours: { accent: string; accentDark: string },
  stored: { accent?: string; accentDark?: string } | null | undefined,
  b: BannerForm,
): PortalBranding {
  const own = hasOwnColours(portal);
  return {
    accent: own ? formColours.accent : stored?.accent || TEAL_ACCENT,
    accentDark: own ? formColours.accentDark : stored?.accentDark || TEAL_ACCENT_DARK,
    banner: {
      enabled: b.enabled,
      ...(b.image && { image: b.image }),
      ...(b.headline.trim() && { headline: b.headline.trim() }),
      ...(b.highlights.some((h) => h.trim()) && {
        highlights: b.highlights.map((h) => h.trim()).filter(Boolean),
      }),
      ...(b.tagline.trim() && { tagline: b.tagline.trim() }),
    },
  };
}

// Save replaces the whole stored object, so only allow it once the selected portal's branding has loaded.
export function canSaveBranding(s: {
  loading: boolean;
  loadError: boolean;
  loadedPortal: Portal | null;
  selectedPortal: Portal;
}): boolean {
  return !s.loading && !s.loadError && s.loadedPortal === s.selectedPortal;
}
