import type { GraphFilters } from './git-api';

/** The panel's two-line rows, or the Graph tab's one-line table rows. */
export type GraphVariant = 'panel' | 'table';

/** Lanes each variant asks the server for; past them, lines fold into "+N". */
const LANE_CAP: Record<GraphVariant, number> = { panel: 6, table: 16 };

/** The filters a variant's graph asks the server with, the same for its rows and its search. */
export const variantFilters = (filters: GraphFilters, variant: GraphVariant) => ({
  ...filters,
  lanes: LANE_CAP[variant],
});
