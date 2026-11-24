import { useNavigate } from '@tanstack/react-router';
import { OPEN_GIT } from '@visor/editor/tab-commands';
import { useCommands } from '@visor/ui/commands/registry';
import { GitBranch } from 'lucide-react';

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
