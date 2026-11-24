import type { Command } from '@visor/ui/commands/registry';
import { jumpOnceShown } from '@visor/ui/vim/pending-jump';
import { GitBranch, History } from 'lucide-react';

import { SHOW_GIT, SHOW_GIT_HISTORY } from './tab-commands';

/**
 * `Space w g` and `Space g l` where Git isn't showing: `show` shows it, on the tab, and Git's own
 * jump lands once it has.
 */
export const gitJumpCommands = (show: (tab: 'changes' | 'history') => void): Command[] => [
  {
    id: SHOW_GIT,
    label: 'Go to Git',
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
    label: 'Git history',
    icon: History,
    leader: 'leader.git-history',
    run: () => {
      jumpOnceShown('leader.git-history');
      show('history');
    },
  },
];
