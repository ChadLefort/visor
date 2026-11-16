import { ticketProjectKey } from '@visor/shared/jira-panel';
import { WorkflowControlError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings';

/** A ticket whose Jira project links no project yet, which starts once one is linked. */
export class NoTicketProject extends WorkflowControlError {
  constructor(projectKey: string) {
    super(
      'unavailable',
      `Link a project to ${projectKey} in Settings under Jira before its tickets can start.`,
    );
  }
}

/** The projects a Jira ticket's key links, first one first, leaving out any no longer a project. */
export const ticketProjects = (
  settings: Pick<SettingsValues, 'jiraProjects'>,
  key: string,
  projects: readonly string[],
) =>
  (settings.jiraProjects?.[ticketProjectKey(key)] ?? []).filter((path) => projects.includes(path));
