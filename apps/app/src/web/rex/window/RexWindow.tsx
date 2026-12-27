import { PANE_GAP } from '@visor/shared/panes/pane-gap';
import { rexPaneKey } from '@visor/shared/rex/rex';
import type { RexWindow as Window } from '@visor/shared/rex/rex';
import { rexFocused, rexFrames, rexStacked } from '@visor/shared/rex/rex-layout';
import { useCallback, useState } from 'react';

import { useElementSize } from '~/web/shared/layout/useElementSize';

import type { RexActivity } from '../terminal/RexTerminalView';
import { RexSplit } from './RexSplit';
import type { RexFocus } from './RexSplit';
import './assets/rex-window.css';

const TROUBLE = {
  connecting: 'Connecting to Rex…',
  reconnecting: 'Reconnecting to Rex…',
} as const;

type RexWindowProps = {
  session: string;
  window: Window;
  recent: readonly string[];
  // oxlint-disable-next-line visor/comments -- the pane it is in has the keys
  active: boolean;
  away: boolean;
  onFocus: RexFocus;
};

export const RexWindow = ({ session, window, recent, active, away, onFocus }: RexWindowProps) => {
  const [size, room] = useElementSize();
  const [activity, setActivity] = useState<Readonly<Record<string, RexActivity>>>({});

  const report = useCallback(
    (id: string, now: RexActivity) => setActivity((was) => ({ ...was, [id]: now })),
    [],
  );

  const alone = window.panes.length === 1;
  const frames = rexFrames(window, { x: 0, y: 0, ...size }, PANE_GAP);
  const focused = rexFocused(window, recent);

  const shown = rexStacked(window).flatMap((pane, index) => {
    const frame = frames[pane.id];

    return frame && size.width > 0 ? [{ pane, frame, number: index + 1 }] : [];
  });

  const states = new Set(shown.map(({ pane }) => activity[rexPaneKey(session, pane.id)]));

  const trouble = states.has('reconnecting')
    ? 'reconnecting'
    : states.has('live')
      ? undefined
      : 'connecting';

  return (
    <div className="rex-window">
      <div ref={room} className="rex-window-room" data-alone={alone || undefined}>
        {shown.map(({ pane, frame, number }) => (
          <RexSplit
            key={pane.id}
            session={session}
            pane={pane}
            number={number}
            frame={alone ? undefined : frame}
            focused={pane.id === focused}
            lit={active && pane.id === focused}
            away={away}
            onFocus={onFocus}
            onActivity={report}
          />
        ))}
      </div>
      {trouble && !away && (
        <p className="rex-window-trouble" role="status">
          {TROUBLE[trouble]}
        </p>
      )}
    </div>
  );
};
