import { definition } from '@visor/shared/navigation/keybindings';
import type { LeaderAction } from '@visor/shared/navigation/keybindings';
import { useCommands } from '@visor/ui/commands/registry';
import type { Command } from '@visor/ui/commands/registry';
import { MODAL, VIM_ATTRIBUTE } from '@visor/ui/vim/dom';
import { takePendingJump } from '@visor/ui/vim/pending-jump';
import { jumpToPane, visible } from '@visor/ui/vim/regions';
import { useEffect } from 'react';

type PaneJump = Pick<Command, 'icon' | 'replaces'> & {
  leader: LeaderAction;
  shown?: boolean;
};

export const jumpTo = (leader: LeaderAction) => {
  const parts = [
    ...document.querySelectorAll<HTMLElement>(`[${VIM_ATTRIBUTE.jump}="${leader}"]`),
  ].filter((part) => visible(part) && !part.closest(`[${VIM_ATTRIBUTE.tile}="other"]`));

  const inDialog = parts.filter((part) => part.closest(MODAL));

  jumpToPane(inDialog.length ? inDialog : parts);
};

export const usePaneJump = ({ leader, icon, replaces, shown }: PaneJump) => {
  useCommands([
    {
      id: leader,
      leader,
      label: definition(leader).label,
      icon,
      palette: false,
      ...(replaces ? { replaces } : {}),
      run: () => jumpTo(leader),
    },
  ]);

  useEffect(() => {
    if (shown !== false && takePendingJump(leader)) jumpTo(leader);
  }, [leader, shown]);

  return { [VIM_ATTRIBUTE.jump]: leader };
};
