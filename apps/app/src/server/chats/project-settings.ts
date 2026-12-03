import { WorkflowControlError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings/settings';

const linkedPaths = (settings: SettingsValues) =>
  new Set(Object.values(settings.jiraProjects ?? {}).flat());

/**
 * What a settings save may change about projects: Jira tickets start only in projects. A path
 * already linked isn't checked again, so an unrelated save still goes through after its project
 * is removed.
 */
export const checkProjectSettings =
  (projects: () => Promise<string[]>) =>
  async (next: SettingsValues, current: SettingsValues): Promise<SettingsValues> => {
    const before = linkedPaths(current);
    const added = [...linkedPaths(next)].filter((path) => !before.has(path));

    if (!added.length) return next;

    const known = await projects();

    if (added.some((path) => !known.includes(path))) {
      throw new WorkflowControlError(
        'invalid-request',
        'Link only your projects to Jira project keys.',
      );
    }

    return next;
  };
