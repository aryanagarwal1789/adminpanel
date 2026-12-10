import type { PortalImages } from "../portalImages";

/** Portal a lesson is built for; only that portal's users see it. */
export type BuiltFor = "cokeworld" | "britanniaworld";
export const BUILT_FOR_PORTALS: readonly BuiltFor[] = ["cokeworld", "britanniaworld"];

export interface LearningLesson {
  id: string;
  title: string;
  description: string;
  duration: string;
  videoUrl: string;
  /** Mux signed playback id. When set it wins over videoUrl. */
  muxPlaybackId?: string;
  thumbnail: string;
  /** Optional per-portal thumbnail overrides; empty = use `thumbnail`. */
  thumbnailByPortal?: PortalImages;
  order: number;
  screenshots?: string[];
  workflow?: { role: string; text: string }[];
  /** Portal this lesson is built for; absent = every portal. */
  builtFor?: BuiltFor;
  /** Optional workflow diagram URL; replaces the steps in the feature dialog. */
  workflowImage?: string;
  /** Hide this lesson's info (ⓘ) button. */
  hideInfo?: boolean;
}

export interface LearningModule {
  moduleId: string;
  title: string;
  description?: string;
  lessons: LearningLesson[];
}

export interface LearningCourse {
  courseId: string;
  eyebrow: string;
  title: string;
  description: string;
  category: string;
  accent: string;
  icon: string;
  image: string;
  /** Optional per-portal image overrides; empty = use `image`. */
  imageByPortal?: PortalImages;
  order: number;
  enabled: boolean;
  productId?: string;
  modules: LearningModule[];
  lastUpdatedBy?: string | null;
  lastUpdatedAt?: string | null;
}

export interface Learning {
  heading: string;
  subheading: string;
  revision: number;
  /** Hide the info (ⓘ) button of every lesson in every course. */
  hideFeatureInfo?: boolean;
  courses: LearningCourse[];
}

export interface Locator {
  courseId: string;
  moduleId?: string;
  lessonId?: string;
  field?: string;
}
