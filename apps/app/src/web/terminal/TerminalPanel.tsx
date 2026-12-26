import { cssVars } from '@visor/shared/appearance/css-vars';
import type { ClaudeArtifact } from '@visor/shared/chats/artifacts';
import { call } from '@visor/ui/api';
import { IconButton, ToggleIconButton } from '@visor/ui/controls/controls';
import { morph } from '@visor/ui/controls/disclosure-motion';
import { Bone, skeleton } from '@visor/ui/feedback/Skeleton';
import { ProviderIcon } from '@visor/ui/marks/BrandIcons';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Maximize2, Minimize2, Power, SquareTerminal, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { FC, PointerEvent } from 'react';

import { useOpenClaudeArtifact } from '~/web/artifacts/claude-artifact-open';
import type { BrowserTarget } from '~/web/browser/open-url';
import { usePaneWindow } from '~/web/panes/window/pane-window';
import { ExpandedRail } from '~/web/shell/ExpandedNavigation';

import { shellRoutes } from './api';
import type { ActiveTerminalChatHarness } from './api';
import { clampTerminalHeight, useTerminalHeight } from './height';
import { TerminalChatView } from './TerminalChatView';
import { useTerminalChatHarness } from './useTerminalChat';

import './assets/terminal.css';

// Ghostty's WebAssembly ships inside its script, so it loads only when a terminal opens.
const TerminalView = lazy(() =>
  import('./TerminalView').then((module) => ({ default: module.TerminalView })),
);

const useTerminalChatToggle = (id: string) => {
  const harness = useTerminalChatHarness(id);
  const [openedFor, setOpenedFor] = useState<{ id: string; harness: string }>();

  const chatOpen = Boolean(
    harness && openedFor?.id === id && openedFor.harness === harness.harness,
  );

  const toggleChat = () => {
    if (!harness) return;

    setOpenedFor(chatOpen ? undefined : { id, harness: harness.harness });
  };

  const closeChat = () => setOpenedFor(undefined);

  return { harness, chatOpen, toggleChat, closeChat };
};

type ChatToggleProps = {
  harness: ActiveTerminalChatHarness;
  chatOpen: boolean;
  onToggle: () => void;
};

const ChatToggle: FC<ChatToggleProps> = ({ harness, chatOpen, onToggle }) => (
  <ToggleIconButton
    label={chatOpen ? 'Show terminal' : `Open ${harness.name} chat view`}
    isSelected={chatOpen}
    onPress={onToggle}
  >
    <ProviderIcon provider={harness.mark} size={15} />
  </ToggleIconButton>
);

type ResizeHandleProps = { height: number; onResize: (height: number) => void };

const ResizeHandle: FC<ResizeHandleProps> = ({ height, onResize }) => {
  const drag = useRef<{ y: number; height: number }>(undefined);

  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;

    drag.current = undefined;
    event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <div
      className="terminal-resize"
      role="separator"
      aria-label="Resize terminal"
      aria-orientation="horizontal"
      aria-valuenow={height}
      aria-valuemin={160}
      aria-valuemax={typeof innerHeight === 'number' ? Math.round(innerHeight * 0.85) : undefined}
      tabIndex={0}
      onPointerDown={(event) => {
        drag.current = { y: event.clientY, height };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (drag.current) {
          onResize(clampTerminalHeight(drag.current.height - (event.clientY - drag.current.y)));
        }
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={(event) => {
        const step = { ArrowUp: 24, ArrowDown: -24 }[event.key];

        if (!step) return;

        event.preventDefault();
        onResize(clampTerminalHeight(height + step));
      }}
    />
  );
};

type TerminalPanelProps = {
  id: string;
  directory: string;
  full: boolean;
  browserTarget?: BrowserTarget;
  onFullChange: (full: boolean) => void;
  onClose: () => void;
};

type TerminalHeadingProps = Pick<TerminalPanelProps, 'id' | 'directory' | 'onClose'> &
  Partial<Pick<TerminalPanelProps, 'full' | 'onFullChange'>> & {
    harness: ActiveTerminalChatHarness | null;
    chatOpen: boolean;
    onChatToggle: () => void;
    onEndShell: () => void;
  };

const TerminalHeading: FC<TerminalHeadingProps> = ({
  id,
  directory,
  full,
  onFullChange,
  onClose,
  harness,
  chatOpen,
  onChatToggle,
  onEndShell,
}) => (
  <header className="terminal-heading">
    <SquareTerminal size={16} aria-hidden="true" />
    <span className="terminal-title">Terminal</span>
    <span className="terminal-folder" title={directory}>
      {directory}
    </span>
    {harness && <ChatToggle harness={harness} chatOpen={chatOpen} onToggle={onChatToggle} />}
    <IconButton
      label="End shell"
      onPress={() => {
        onEndShell();
        void call(shellRoutes(id).close()).catch(() => undefined);
      }}
    >
      <Power size={16} />
    </IconButton>
    {onFullChange && (
      <ToggleIconButton
        label={full ? 'Restore terminal' : 'Full screen terminal'}
        isSelected={full}
        onPress={(event) =>
          morph(event.target.closest('.terminal-panel'), () => onFullChange(!full))
        }
      >
        {full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
      </ToggleIconButton>
    )}
    <IconButton label="Hide terminal" onPress={onClose}>
      <X size={16} />
    </IconButton>
  </header>
);

type TerminalBodyProps = {
  id: string;
  takeFocus?: boolean;
  harness: ActiveTerminalChatHarness | null;
  chatOpen: boolean;
  onDirectory: (directory: string) => void;
  onExit: () => void;
  onSwitchToTerminal: () => void;
  onOpenArtifact?: (artifact: ClaudeArtifact) => void;
};

const TerminalBody: FC<TerminalBodyProps> = ({
  id,
  takeFocus,
  harness,
  chatOpen,
  onDirectory,
  onExit,
  onSwitchToTerminal,
  onOpenArtifact,
}) => (
  <div className="terminal-body" data-chat-open={chatOpen || undefined}>
    <div className="terminal-surface" aria-hidden={chatOpen || undefined}>
      <Suspense
        fallback={
          <div className="terminal-view terminal-skeleton" {...skeleton('Starting the terminal')}>
            <Bone width={180} />
          </div>
        }
      >
        <TerminalView
          key={id}
          id={id}
          takeFocus={takeFocus}
          onDirectory={onDirectory}
          onExit={onExit}
        />
      </Suspense>
    </div>
    {chatOpen && harness && (
      <TerminalChatView
        terminalId={id}
        harness={harness}
        onSwitchToTerminal={onSwitchToTerminal}
        onOpenArtifact={onOpenArtifact}
      />
    )}
  </div>
);

// oxlint-disable-next-line visor/comments -- the view reconnects when this changes
const keepFolder = () => {};

type TerminalShellProps = { id: string; takeFocus: boolean; onExit: () => void };

export const TerminalShell: FC<TerminalShellProps> = ({ id, takeFocus, onExit }) => {
  const { harness, chatOpen, toggleChat, closeChat } = useTerminalChatToggle(id);

  return (
    <div className="pane-terminal" {...{ [VIM.pane]: true }} data-terminal-pane>
      {harness && (
        <div className="pane-terminal-toggle">
          <ChatToggle harness={harness} chatOpen={chatOpen} onToggle={toggleChat} />
        </div>
      )}
      <TerminalBody
        id={id}
        takeFocus={takeFocus}
        harness={harness}
        chatOpen={chatOpen}
        onDirectory={keepFolder}
        onExit={() => {
          closeChat();
          onExit();
        }}
        onSwitchToTerminal={closeChat}
      />
    </div>
  );
};

type TerminalPaneProps = {
  id: string;
  directory: string;
  takeFocus: boolean;
  onOpened: () => void;
  onClosed: () => void;
  onClose: () => void;
};

export const TerminalPane: FC<TerminalPaneProps> = ({
  id,
  directory,
  takeFocus,
  onOpened,
  onClosed,
  onClose,
}) => {
  const [shell, setShell] = useState<string>();
  const { harness, chatOpen, toggleChat, closeChat } = useTerminalChatToggle(id);

  useEffect(() => onClosed, [onClosed]);

  return (
    <section
      className="terminal-pane"
      aria-label="Terminal"
      {...{ [VIM.pane]: true }}
      data-terminal-pane
    >
      <TerminalHeading
        id={id}
        directory={shell ?? directory}
        harness={harness}
        chatOpen={chatOpen}
        onChatToggle={toggleChat}
        onEndShell={closeChat}
        onClose={onClose}
      />
      <TerminalBody
        id={id}
        takeFocus={takeFocus}
        harness={harness}
        chatOpen={chatOpen}
        onDirectory={(opened) => {
          setShell(opened);
          onOpened();
        }}
        onExit={() => {
          closeChat();
          onClose();
        }}
        onSwitchToTerminal={closeChat}
      />
    </section>
  );
};

export const TerminalPanel: FC<TerminalPanelProps> = ({
  id,
  directory,
  full,
  browserTarget,
  onFullChange,
  onClose,
}) => {
  const [height, setHeight] = useTerminalHeight();
  const split = usePaneWindow((state) => Boolean(state.split));
  const [opened, setOpened] = useState({ id, takeFocus: true });

  // oxlint-disable-next-line visor/comments -- it follows the focused pane's chat, and a new shell takes focus once it answers
  if (opened.id !== id) setOpened({ id, takeFocus: !split });

  // A shell opened before its worktree existed stays where it started until the owner ends it.
  const [shell, setShell] = useState<{ id: string; folder: string }>();
  const { harness, chatOpen, toggleChat, closeChat } = useTerminalChatToggle(id);
  const shown = shell?.id === id ? shell.folder : directory;

  const onOpenArtifact = useOpenClaudeArtifact(
    browserTarget,
    full ? () => onFullChange(false) : undefined,
  );

  return (
    <section
      className="terminal-panel"
      data-full={full || undefined}
      aria-label="Terminal"
      style={cssVars({ '--terminal-height': `${height}px` })}
    >
      <ExpandedRail active={full} onNavigate={onClose} />
      <div className="expanded-view-content">
        {!full && <ResizeHandle height={height} onResize={setHeight} />}
        <TerminalHeading
          id={id}
          directory={shown}
          full={full}
          onFullChange={onFullChange}
          harness={harness}
          chatOpen={chatOpen}
          onChatToggle={toggleChat}
          onEndShell={closeChat}
          onClose={onClose}
        />
        <TerminalBody
          id={id}
          takeFocus={opened.takeFocus}
          harness={harness}
          chatOpen={chatOpen}
          onDirectory={(opened) => setShell({ id, folder: opened })}
          onExit={() => {
            closeChat();
            onClose();
          }}
          onSwitchToTerminal={closeChat}
          onOpenArtifact={onOpenArtifact}
        />
      </div>
    </section>
  );
};
