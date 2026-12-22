import type { AppDefinition } from '@visor/cli-shared/app/definition';
import { sharedSections } from '@visor/cli-shared/app/sections';
import { sharedViews } from '@visor/cli-shared/app/views';

export const definition: AppDefinition = {
  sections: [
    [sharedSections.chat],
    [sharedSections.github],
    [sharedSections.worktrees],
    [sharedSections.usage, sharedSections.tools],
  ],
  views: sharedViews,
  worktree: { label: 'Worktree' },
};
