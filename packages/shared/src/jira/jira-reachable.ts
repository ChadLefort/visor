import type { JiraTransition } from './jira-panel';

export const reachableStatuses = (
  statuses: readonly string[],
  current: string,
  transitions?: readonly Pick<JiraTransition, 'status'>[],
) => {
  const reached = transitions && new Set(transitions.map(({ status }) => status));

  return statuses.filter((status) => status !== current && (!reached || reached.has(status)));
};
