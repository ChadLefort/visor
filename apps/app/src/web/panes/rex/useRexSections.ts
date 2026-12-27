import { useQueryClient } from '@tanstack/react-query';
import type { RexSession, RexWindow } from '@visor/shared/rex/rex';
import {
  rexFocused,
  rexPaneCount,
  rexSessionName,
  rexWindowName,
} from '@visor/shared/rex/rex-layout';
import { call } from '@visor/ui/api';
import { Plus, SquareTerminal } from 'lucide-react';
import { useFilter } from 'react-aria-components';

import type { Entry } from '~/web/commands/useSearchSections';
import { actInSession, rex } from '~/web/rex/api';
import { useRexSessions } from '~/web/rex/sessions/sessions';

import { openNewRexWindow, openRexWindow } from './open-rex';

export type RexEntry = Entry & { window?: RexWindow };

const beside = ({ active, windows }: RexSession) => {
  const window = windows.find(({ id }) => id === active) ?? windows[0];

  return window && rexFocused(window, []);
};

export const useRexSections = (pane: string, typed: string) => {
  const client = useQueryClient();
  const { data } = useRexSessions();
  const { contains } = useFilter({ sensitivity: 'base' });

  if (!data?.available) return [];

  const all = contains('Rex', typed);

  const sections = data.sessions.map((session) => {
    const name = rexSessionName(session);
    const whole = all || contains(name, typed);

    const windows = session.windows.flatMap((window, index): RexEntry[] => {
      const label = rexWindowName(window, index + 1);

      const found =
        whole ||
        contains(label, typed) ||
        window.panes.some(
          (split) => contains(split.label, typed) || contains(split.program, typed),
        );

      return window.panes.length > 0 && found
        ? [
            {
              id: `rex-${session.id}-${window.id}`,
              label,
              detail: rexPaneCount(window),
              icon: SquareTerminal,
              window,
              run: () => void openRexWindow(pane, session.id, window.id),
            },
          ]
        : [];
    });

    const add: RexEntry = {
      id: `rex-${session.id}-new`,
      label: 'New window',
      icon: Plus,
      run: () =>
        void openNewRexWindow(pane, client, () =>
          call(actInSession(session.id, { action: 'new-tab', block: beside(session) })),
        ),
    };

    return {
      id: `rex-${session.id}`,
      title: `Rex · ${name}`,
      entries: whole ? [...windows, add] : windows,
    };
  });

  const newSession: RexEntry = {
    id: 'rex-new-session',
    label: 'New session',
    icon: Plus,
    run: () => void openNewRexWindow(pane, client, () => call(rex.sessions.$post({ json: {} }))),
  };

  return [
    ...sections,
    {
      id: 'rex-new',
      title: 'Rex',
      entries: all || contains(newSession.label, typed) ? [newSession] : [],
    },
  ];
};
