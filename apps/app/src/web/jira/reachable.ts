import type { JiraTransition } from '@visor/shared/jira-panel';

/**
 * The statuses an issue in `current` can move to, of those given, in their order: the ones its
 * workflow's transitions lead to. Without transitions yet, every status but its own.
 */
export const reachableStatuses = (
  statuses: readonly string[],
  current: string,
  transitions?: readonly Pick<JiraTransition, 'status'>[],
) => {
  const reached = transitions && new Set(transitions.map(({ status }) => status));

  return statuses.filter((status) => status !== current && (!reached || reached.has(status)));
};
