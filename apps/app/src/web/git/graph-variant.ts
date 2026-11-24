import type { GraphFilters } from './git-api';

export type GraphVariant = 'panel' | 'table';

export const ROW_HEIGHT: Record<GraphVariant, number> = { panel: 58, table: 40 };

/** Lanes each variant asks the server for; past them, lines fold into "+N". */
const LANE_CAP: Record<GraphVariant, number> = { panel: 6, table: 16 };

export const variantFilters = (filters: GraphFilters, variant: GraphVariant) => ({
  ...filters,
  lanes: LANE_CAP[variant],
});
