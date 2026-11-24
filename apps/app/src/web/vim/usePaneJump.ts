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

/** Lands where this Space key's parts are: those showing, those in an open window over the rest. */
export const jumpTo = (leader: LeaderAction) => {
  const parts = [
    ...document.querySelectorAll<HTMLElement>(`[${VIM_ATTRIBUTE.jump}="${leader}"]`),
  ].filter(visible);

  const inDialog = parts.filter((part) => part.closest(MODAL));

  jumpToPane(inDialog.length ? inDialog : parts);
};

/**
 * A Space w key that goes to the pane, or part of one, carrying the props this returns, as
 * Ctrl+H/J/K/L would land there. One that isn't showing, like a collapsed sidebar, does nothing,
 * unless a command it `replaces` shows it first and asks with `jumpOnceShown`.
 */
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

  // A key that had to show the pane first lands once it has.
  useEffect(() => {
    if (shown !== false && takePendingJump(leader)) jumpTo(leader);
  }, [leader, shown]);

  return { [VIM_ATTRIBUTE.jump]: leader };
};
