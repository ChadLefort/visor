import { rexFocused } from '@visor/shared/rex/rex-layout';
import { errorText } from '@visor/ui/api';
import { LoadingRing } from '@visor/ui/feedback/LoadingRing';
import { SquareTerminal } from 'lucide-react';
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { rexWindowAt, useRexSessions } from '~/web/rex/sessions/sessions';
import { RexWindow } from '~/web/rex/window/RexWindow';

import { change, close, focusSplit, reveal } from '../stage/actions';
import { usePaneWindow } from '../window/pane-window';
import type { PaneContent } from '../window/pane-window';
import { usePaneCovered } from '../window/usePaneCovered';
import './assets/pane-rex.css';

type NoteProps = { title: string; text: string; children: ReactNode };

const Note = ({ title, text, children }: NoteProps) => (
  <div className="pane-rex-note" role="status">
    <SquareTerminal size={26} aria-hidden="true" />
    <h2>{title}</h2>
    <p>{text}</p>
    <div className="pane-rex-note-actions">{children}</div>
  </div>
);

// oxlint-disable-next-line visor/comments -- a browser moves focus to the body when what had it goes, as a terminal does when its split closes in Rex or another is zoomed
const useKeptFocus = (id: string, active: boolean, shown: string) => {
  useEffect(() => {
    if (active && document.activeElement === document.body) reveal(id);
  }, [id, active, shown]);
};

type PaneRexProps = { id: string; content: Extract<PaneContent, { kind: 'rex' }> };

export const PaneRex = ({ id, content }: PaneRexProps) => {
  const { data, error, isFetching, refetch } = useRexSessions();
  const active = usePaneWindow(({ split }) => split?.layout.focused === id);
  const covered = usePaneCovered(id);
  const found = rexWindowAt(data, content);

  useKeptFocus(
    id,
    active,
    found
      ? `${rexFocused(found.window, content.recent)} ${found.window.zoomed}`
      : `${data?.available} ${Boolean(error)}`,
  );

  const shown = () => {
    if (found) {
      return (
        <RexWindow
          session={content.session}
          window={found.window}
          recent={content.recent}
          active={active}
          away={covered}
          onFocus={(block, how) => focusSplit(id, block, how)}
        />
      );
    }

    if (data?.available) {
      return (
        <Note title="This Rex window closed" text="The window is no longer running in Rex.">
          <Button className="button button-primary" data-autofocus onPress={() => change(id)}>
            Pick something else
          </Button>
          <Button className="button button-quiet" onPress={() => close(id)}>
            Close pane
          </Button>
        </Note>
      );
    }

    if (data || error) {
      return (
        <Note
          title={error ? "Couldn't connect to Rex" : "Rex isn't running"}
          text={error ? errorText(error) : 'Start Rex to see this window again.'}
        >
          <Button
            className="button button-primary"
            data-autofocus
            isDisabled={isFetching}
            onPress={() => void refetch()}
          >
            Try again
          </Button>
        </Note>
      );
    }

    return (
      <div className="pane-rex-note">
        <LoadingRing size={24} label="Opening the Rex window" />
      </div>
    );
  };

  return <div className="pane-rex">{shown()}</div>;
};
