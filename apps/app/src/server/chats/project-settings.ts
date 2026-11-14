import { WorkflowControlError } from '@visor/shared/responses';
import type { SettingsValues } from '@visor/shared/settings';

import { checkOwnerTarget, type FolderRules } from '@/server/folders/owner-folders';

/**
 * What a settings save may change about projects: Jira tickets start only in a project, and the
 * default worktree folder follows the rules a project's own one does. Values a save leaves as they
 * were aren't checked again, so an unrelated save still goes through.
 */
export const checkProjectSettings =
  (projects: () => Promise<string[]>, folderRules: () => FolderRules) =>
  async (next: SettingsValues, current: SettingsValues): Promise<SettingsValues> => {
    if (
      next.jiraWorkspace &&
      next.jiraWorkspace !== current.jiraWorkspace &&
      !(await projects()).includes(next.jiraWorkspace)
    )
      throw new WorkflowControlError(
        'invalid-request',
        'Choose one of your projects for Jira tickets to start in.',
      );

    if (!next.worktreeRoot || next.worktreeRoot === current.worktreeRoot) return next;

    return { ...next, worktreeRoot: await checkOwnerTarget(next.worktreeRoot, folderRules()) };
  };
