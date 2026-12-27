import { useDashboardPart } from '~/web/data/dashboard';

import { useRememberCounts, useRememberedCount } from './remembered-counts';

export const useJiraSet = () => {
  const panel = useDashboardPart((dashboard) => dashboard.jira.panel);
  const known = panel.isPending ? undefined : Boolean(panel.data);
  const last = useRememberedCount('jira', 1);

  useRememberCounts(known === undefined ? undefined : { jira: Number(known) });

  return known ?? last > 0;
};
