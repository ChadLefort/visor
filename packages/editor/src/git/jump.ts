import { definition } from '@visor/shared/navigation/keybindings';
import type { Command } from '@visor/ui/commands/registry';
import { jumpOnceShown } from '@visor/ui/vim/pending-jump';
import { GitBranch, History } from 'lucide-react';

import { SHOW_GIT, SHOW_GIT_HISTORY } from '../tab-commands';

export const gitJumpCommands = (show: (tab: 'changes' | 'history') => void): Command[] => [
  {
    id: SHOW_GIT,
    label: definition('leader.go-git').label,
    icon: GitBranch,
    leader: 'leader.go-git',
    palette: false,
    run: () => {
      jumpOnceShown('leader.go-git');
      show('changes');
    },
  },
  {
    id: SHOW_GIT_HISTORY,
    label: definition('leader.git-history').label,
    icon: History,
    leader: 'leader.git-history',
    run: () => {
      jumpOnceShown('leader.git-history');
      show('history');
    },
  },
];
