import { useDashboardPart } from '@/web/data/dashboard';

import { useRememberCounts, useRememberedCount } from './remembered-counts';

/**
 * Whether a Jira token is set, as the Jira view knows it. Until the dashboard says, it's whatever
 * it was last time, so what shows only with Jira doesn't arrive late.
 */
export const useJiraSet = () => {
  const panel = useDashboardPart((dashboard) => dashboard.jira.panel);
  const known = panel.isPending ? undefined : Boolean(panel.data);
  const last = useRememberedCount('jira', 1);

  useRememberCounts(known === undefined ? undefined : { jira: Number(known) });

  return known ?? last > 0;
};
