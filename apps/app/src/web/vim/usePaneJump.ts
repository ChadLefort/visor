import { definition, type LeaderAction } from '@visor/shared/keybindings';
import { type Command, useCommands } from '@visor/ui/commands/registry';
import { VIM_ATTRIBUTE } from '@visor/ui/vim/dom';
import { jumpToPane, visible } from '@visor/ui/vim/regions';

type PaneJump = Pick<Command, 'icon'> & { leader: LeaderAction };

/**
 * A Space w key that goes to the pane, or part of one, carrying the props this returns, as
 * Ctrl+H/J/K/L would land there. One that isn't showing, like a collapsed sidebar, does nothing.
 */
export const usePaneJump = ({ leader, icon }: PaneJump) => {
  useCommands([
    {
      id: leader,
      leader,
      label: definition(leader).label,
      icon,
      palette: false,
      run: () => {
        const parts = document.querySelectorAll<HTMLElement>(`[${VIM_ATTRIBUTE.jump}="${leader}"]`);

        jumpToPane([...parts].filter(visible));
      },
    },
  ]);

  return { [VIM_ATTRIBUTE.jump]: leader };
};
