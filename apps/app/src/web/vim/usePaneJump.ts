import { definition, type LeaderAction } from '@visor/shared/keybindings';
import { type Command, useCommands } from '@visor/ui/commands/registry';
import { MODAL, VIM_ATTRIBUTE } from '@visor/ui/vim/dom';
import { takePendingJump } from '@visor/ui/vim/pending-jump';
import { jumpToPane, visible } from '@visor/ui/vim/regions';
import { useEffect } from 'react';

type PaneJump = Pick<Command, 'icon' | 'replaces'> & {
  leader: LeaderAction;
  /** Whether its parts are on the page yet, which a jump that had to show them waits for. */
  shown?: boolean;
};

export const jumpTo = (leader: LeaderAction) => {
  const parts = [
    ...document.querySelectorAll<HTMLElement>(`[${VIM_ATTRIBUTE.jump}="${leader}"]`),
  ].filter(visible);

  const inDialog = parts.filter((part) => part.closest(MODAL));

  jumpToPane(inDialog.length ? inDialog : parts);
};

/** Goes to a pane as Ctrl+H/J/K/L would; a hidden one waits for the command it `replaces` to show it and ask with `jumpOnceShown`. */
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
