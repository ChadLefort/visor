import type { PaneFrame } from '@visor/shared/panes/pane-frames';
import { rexPaneKey } from '@visor/shared/rex/rex';
import type { RexPane } from '@visor/shared/rex/rex';
import { chatHarnessInfo } from '@visor/shared/terminal/terminal-chat';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { lazy } from 'react';

import { ChatToggle, TerminalBody } from '~/web/terminal/TerminalPanel';
import { useChatToggle } from '~/web/terminal/useChatToggle';

import type { RexActivity } from '../terminal/RexTerminalView';
import { RexStatusMark } from './RexStatusMark';

const RexTerminalView = lazy(() =>
  import('../terminal/RexTerminalView').then((module) => ({ default: module.RexTerminalView })),
);

const harnessOf = ({ chatHarness }: RexPane) => {
  if (!chatHarness) return null;

  const { id, name, mark, interrupt } = chatHarnessInfo(chatHarness);

  return { harness: id, name, mark, interrupt };
};

// oxlint-disable-next-line visor/comments -- dom: the page's focus isn't in it yet
export type RexFocus = (block: string, how?: { dom: boolean }) => void;

const onHeader = (target: EventTarget) =>
  target instanceof Element &&
  target.closest('button') === null &&
  target.closest('.rex-split-header') !== null;

type RexSplitProps = {
  session: string;
  pane: RexPane;
  number: number;
  // oxlint-disable-next-line visor/comments -- none for a pane alone in its window, which needs no box around it
  frame?: PaneFrame;
  focused: boolean;
  // oxlint-disable-next-line visor/comments -- the pane it is in has the keys, and this is its split that does
  lit: boolean;
  away: boolean;
  onFocus: RexFocus;
  onActivity: (id: string, activity: RexActivity) => void;
};

export const RexSplit = ({
  session,
  pane,
  number,
  frame,
  focused,
  lit,
  away,
  onFocus,
  onActivity,
}: RexSplitProps) => {
  const id = rexPaneKey(session, pane.id);
  const { harness, chatOpen, toggleChat, closeChat } = useChatToggle(id, harnessOf(pane));
  const name = pane.label || pane.program || `Pane ${number}`;

  const toggle = harness && (
    <ChatToggle harness={harness} chatOpen={chatOpen} onToggle={toggleChat} />
  );

  return (
    <div
      className="rex-split"
      role="group"
      aria-label={name}
      data-rex-block={pane.id}
      data-framed={frame ? '' : undefined}
      data-floating={(frame && pane.floating) || undefined}
      data-focused={focused || undefined}
      data-lit={lit || undefined}
      {...{ [VIM.pane]: true }}
      style={frame && { left: frame.x, top: frame.y, width: frame.width, height: frame.height }}
      onFocusCapture={() => onFocus(pane.id)}
      onPointerDownCapture={({ target }) => onFocus(pane.id, { dom: onHeader(target) })}
    >
      {frame ? (
        <header className="rex-split-header" {...{ [VIM.pane]: 'off' }}>
          <span className="rex-split-name">
            {number} {name}
          </span>
          {toggle}
          <RexStatusMark status={pane.status} />
        </header>
      ) : (
        toggle && <div className="pane-terminal-toggle">{toggle}</div>
      )}
      <TerminalBody id={id} harness={harness} chatOpen={chatOpen} onSwitchToTerminal={closeChat}>
        <RexTerminalView
          key={id}
          id={id}
          showing={away ? 'away' : chatOpen ? 'muted' : 'terminal'}
          takeFocus={lit}
          onActivity={onActivity}
        />
      </TerminalBody>
    </div>
  );
};
