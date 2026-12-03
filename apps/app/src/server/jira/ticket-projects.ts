import { ticketProjectKey } from '@visor/shared/jira/jira-panel';
import { WorkflowControlError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';

export class NoTicketProject extends WorkflowControlError {
  constructor(projectKey: string) {
    super(
      'unavailable',
      `Link a project to ${projectKey} in Settings under Jira before its tickets can start.`,
    );
  }
}

export const ticketProjects = (
  settings: Pick<SettingsValues, 'jiraProjects'>,
  key: string,
  projects: readonly string[],
) =>
  (settings.jiraProjects?.[ticketProjectKey(key)] ?? []).filter((path) => projects.includes(path));
