import * as z from 'zod/mini';

export type SidebarSide = 'navigation' | 'details';

export const SIDEBAR_LIMITS = {
  navigation: { min: 220, max: 480, default: 320 },
  details: { min: 300, max: 640, default: 380 },
};

const NAVIGATION_RAIL_WIDTH = 60;

export const treeWidthOf = (navigation: number) => navigation - NAVIGATION_RAIL_WIDTH;

export const navigationWidthFor = (tree: number) => tree + NAVIGATION_RAIL_WIDTH;

export const clampSidebarWidth = (side: SidebarSide, width: number, available = Infinity) => {
  const limits = SIDEBAR_LIMITS[side];

  if (!Number.isFinite(width)) return limits.default;

  return Math.round(Math.max(limits.min, Math.min(width, limits.max, available)));
};

const width = ({ min, max }: { min: number; max: number }) =>
  z.number().check(z.refine(Number.isInteger), z.gte(min), z.lte(max));

export const SidebarWidthsSchema = z.object({
  navigation: width(SIDEBAR_LIMITS.navigation),
  details: width(SIDEBAR_LIMITS.details),
});

export type SidebarWidths = z.infer<typeof SidebarWidthsSchema>;
