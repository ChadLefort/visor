import { useQuery } from '@tanstack/react-query';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { SquareTerminal } from 'lucide-react';

import type { Entry } from '~/web/commands/useSearchSections';

import { fill } from '../stage/actions';
import { shellHolder } from '../stage/split-state';
import { usePaneWindow } from '../window/pane-window';
import { paneShellsOptions } from './pane-shells';

export const useDetachedShells = (pane: string): Entry[] => {
  const { data } = useQuery(paneShellsOptions);
  const split = usePaneWindow((state) => state.split);

  return (data?.shells ?? [])
    .filter(({ id, attached }) => !attached && !shellHolder(split, id))
    .map(({ id, program, folder }) => ({
      id: `shell-${id}`,
      label: program || 'Shell',
      detail: repositoryName(folder),
      icon: SquareTerminal,
      run: () => void fill(pane, { kind: 'terminal', shell: id, folder }),
    }));
};
