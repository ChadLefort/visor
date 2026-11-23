import { useNavigate } from '@tanstack/react-router';
import { OPEN_GIT } from '@visor/editor/tab-commands';
import { useCommands } from '@visor/ui/commands/registry';
import { GitBranch } from 'lucide-react';

/**
 * `<leader> g g` where nothing has Git of its own to open: the current project's Code view with Git
 * showing. A chat's panel and Code's Git stand in for it while they're on screen.
 */
export const useOpenGit = () => {
  const navigate = useNavigate();

  useCommands([
    {
      id: OPEN_GIT,
      label: 'Open Git',
      icon: GitBranch,
      leader: 'leader.diff',
      run: () =>
        void navigate({
          to: '/code',
          search: (previous) => ({
            terminal: previous.terminal,
            folder: previous.folder,
            git: 'changes',
          }),
        }),
    },
  ]);
};
