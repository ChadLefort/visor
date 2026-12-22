import { useDashboardPart } from '../backend/live';
import type { Setup } from '../drafts/setup';
import { useWorktrees } from './useWorktrees';

const CHOOSE = 'Choose where this chat runs.';

export const usePlaceTrouble = ({ where, unsure }: Setup) => {
  const projects = useDashboardPart((dashboard) => dashboard.projects);
  const worktree = where?.place.kind === 'existing' ? where.place.worktree : undefined;
  const worktrees = useWorktrees(worktree && where?.project?.path);

  const gone = () => {
    const project = where?.project;

    if (project && projects?.every(({ path }) => path !== project.path)) return project.name;

    return worktree && worktrees?.every(({ path }) => path !== worktree.path)
      ? worktree.branch
      : undefined;
  };

  if (unsure) return `These messages were for chats in different places. ${CHOOSE}`;

  const name = gone();

  return name && `${name} is gone. ${CHOOSE}`;
};
