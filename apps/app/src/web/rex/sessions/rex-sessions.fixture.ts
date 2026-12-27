import { rexPaneKey } from '@visor/shared/rex/rex';
import type { RexPane, RexSessions, RexWindow } from '@visor/shared/rex/rex';

const SESSION = 'session:00000000-0000-4000-8000-000000000001';

const block = (letter: string) => `block:00000000-0000-4000-8000-00000000000${letter}`;

const pane = (letter: string, label: string, more: Partial<RexPane> = {}): RexPane => ({
  id: block(letter),
  paneKey: rexPaneKey(SESSION, block(letter)),
  label,
  program: 'zsh',
  status: 'idle',
  rect: [0, 0, 1, 1],
  floating: false,
  ...more,
});

const build: RexWindow = {
  id: 'window:00000000-0000-4000-8000-0000000000b1',
  label: 'build',
  focused: block('a'),
  zoomed: null,
  layout: {
    split: {
      direction: 'horizontal',
      ratio: 0.5,
      before: { pane: block('a') },
      after: { pane: block('b') },
    },
  },
  panes: [
    pane('a', 'server', { rect: [0, 0, 0.5, 1], status: 'working' }),
    pane('b', 'tests', { rect: [0.5, 0, 0.5, 1], status: 'blocked' }),
  ],
};

const made: RexWindow = {
  id: 'window:00000000-0000-4000-8000-0000000000b2',
  label: 'made here',
  focused: block('c'),
  zoomed: null,
  layout: { pane: block('c') },
  panes: [pane('c', 'shell')],
};

export const rexNewWindow = { focus: { session: SESSION, block: block('c') } };

export const rexSessions = (...windows: ('build' | 'made')[]): RexSessions => ({
  available: true,
  sessions: [
    {
      id: SESSION,
      label: 'aperture',
      active: null,
      windows: windows.map((name) => ({ build, made })[name]),
    },
  ],
  keys: {},
  popups: [],
});
