import { rexPaneOf } from '@visor/shared/rex/rex';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { RotateCcw } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { loadGhostty } from '~/web/terminal/ghostty';
import { useTheme } from '~/web/themes/apply';

import { rexRoutes } from '../api';
import { createMirror } from './mirror';

export type RexActivity = 'live' | 'reconnecting';

type RexTerminalViewProps = {
  id: string;
  // oxlint-disable-next-line visor/comments -- muted: under its chat view, which has Rex make the terminal hundreds of rows tall to read it
  showing: 'terminal' | 'muted' | 'away';
  takeFocus: boolean;
  onActivity: (id: string, activity: RexActivity) => void;
};

export const RexTerminalView: FC<RexTerminalViewProps> = ({
  id,
  showing,
  takeFocus,
  onActivity,
}) => {
  const host = useRef<HTMLDivElement>(null);
  const [mirror, setMirror] = useState<ReturnType<typeof createMirror>>();
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  const wantsFocus = useEffectEvent(() => takeFocus);
  const report = useEffectEvent((activity: RexActivity) => onActivity(id, activity));
  // oxlint-disable-next-line visor/comments -- Ghostty can't recolor an open terminal, so a new theme draws it again
  const theme = JSON.stringify(useTheme());

  useEffect(() => {
    const element = host.current;
    const pane = rexPaneOf(id);

    if (!element || !pane) return undefined;

    let release = () => {};
    let over = false;

    loadGhostty()
      .then((ghostty) => {
        if (over) return;

        const made = createMirror(ghostty, element, rexRoutes(pane), {
          live: () => report('live'),
          dropped: () => report('reconnecting'),
          failed: setError,
          takeFocus: () => wantsFocus(),
        });

        release = made.release;
        setMirror(made);
      })
      .catch(setError);

    return () => {
      over = true;
      release();
      setMirror(undefined);
    };
  }, [id, theme, attempt]);

  useEffect(
    () => (showing === 'away' ? undefined : mirror?.connect(showing === 'muted')),
    [mirror, showing],
  );

  return (
    <div className="terminal-view">
      <div ref={host} className="terminal-host rex-terminal-host" data-terminal-host />
      {error !== undefined && (
        <div className="terminal-ended">
          <ErrorNotice>{errorText(error)}</ErrorNotice>
          <Button
            className="button button-quiet"
            onPress={() => {
              setError(undefined);
              setAttempt(attempt + 1);
            }}
          >
            <RotateCcw size={16} aria-hidden="true" />
            Try again
          </Button>
        </div>
      )}
    </div>
  );
};
