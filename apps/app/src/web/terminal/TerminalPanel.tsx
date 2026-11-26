import { call } from '@visor/ui/api';
import { ProviderIcon } from '@visor/ui/BrandIcons';
import { IconButton, ToggleIconButton } from '@visor/ui/controls';
import { morph } from '@visor/ui/disclosure-motion';
import { Bone, skeleton } from '@visor/ui/Skeleton';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Maximize2, Minimize2, Power, SquareTerminal, X } from 'lucide-react';
import {
  type CSSProperties,
  type FC,
  lazy,
  type PointerEvent,
  Suspense,
  useEffect,
  useRef,
  useState,
} from 'react';

import { ExpandedRail } from '@/web/shell/ExpandedNavigation';

import { type ActiveTerminalChatHarness, shellRoutes } from './api';
import { clampTerminalHeight, useTerminalHeight } from './height';
import { TerminalChatView } from './TerminalChatView';
import { useTerminalChatHarness } from './useTerminalChat';

import './assets/terminal.css';

// Ghostty's WebAssembly ships inside its script, so it loads only when a terminal opens.
const TerminalView = lazy(() =>
  import('./TerminalView').then((module) => ({ default: module.TerminalView })),
);

const useTerminalChatToggle = (id: string) => {
  const harness = useTerminalChatHarness(id, true);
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
        if (drag.current)
          onResize(clampTerminalHeight(drag.current.height - (event.clientY - drag.current.y)));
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
  folder: string;
  full: boolean;
  onFullChange: (full: boolean) => void;
  onClose: () => void;
};

type TerminalHeadingProps = Pick<TerminalPanelProps, 'id' | 'folder' | 'onClose'> &
  Partial<Pick<TerminalPanelProps, 'full' | 'onFullChange'>> & {
    harness: ActiveTerminalChatHarness | null;
    chatOpen: boolean;
    onChatToggle: () => void;
    onEndShell: () => void;
  };

const TerminalHeading: FC<TerminalHeadingProps> = ({
  id,
  folder,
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
    <span className="terminal-folder" title={folder}>
      {folder}
    </span>
    {harness && (
      <ToggleIconButton
        label={chatOpen ? 'Show terminal' : `Open ${harness.name} chat view`}
        isSelected={chatOpen}
        onPress={onChatToggle}
      >
        <ProviderIcon provider={harness.mark} size={15} />
      </ToggleIconButton>
    )}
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
  onFolder: (folder: string) => void;
  onExit: () => void;
  onSwitchToTerminal: () => void;
};

const TerminalBody: FC<TerminalBodyProps> = ({
  id,
  takeFocus,
  harness,
  chatOpen,
  onFolder,
  onExit,
  onSwitchToTerminal,
}) => (
  <div className="terminal-body" data-chat-open={chatOpen || undefined}>
    <div className="terminal-surface" aria-hidden={chatOpen || undefined}>
      <Suspense
        fallback={
          // A terminal starts as a prompt, so that's what it shows while its code loads.
          <div className="terminal-view terminal-skeleton" {...skeleton('Starting the terminal')}>
            <Bone width={180} />
          </div>
        }
      >
        <TerminalView key={id} id={id} takeFocus={takeFocus} onFolder={onFolder} onExit={onExit} />
      </Suspense>
    </div>
    {chatOpen && harness && (
      <TerminalChatView terminalId={id} harness={harness} onSwitchToTerminal={onSwitchToTerminal} />
    )}
  </div>
);

type TerminalPaneProps = {
  id: string;
  folder: string;
  takeFocus: boolean;
  onOpened: () => void;
  onClosed: () => void;
  onClose: () => void;
};

/** The same shell as the docked panel's, in the place of a second editor beside the file. */
export const TerminalPane: FC<TerminalPaneProps> = ({
  id,
  folder,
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
        folder={shell ?? folder}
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
        onFolder={(opened) => {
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

// Docked under the workspace or covering the window; hiding it leaves the shell running, and the
// shell ending closes it.
export const TerminalPanel: FC<TerminalPanelProps> = ({
  id,
  folder,
  full,
  onFullChange,
  onClose,
}) => {
  const [height, setHeight] = useTerminalHeight();
  // A shell opened before its worktree existed stays where it started until the owner ends it.
  const [shell, setShell] = useState<{ id: string; folder: string }>();
  const { harness, chatOpen, toggleChat, closeChat } = useTerminalChatToggle(id);
  const shown = shell?.id === id ? shell.folder : folder;

  return (
    <section
      className="terminal-panel"
      data-full={full || undefined}
      aria-label="Terminal"
      style={{ '--terminal-height': `${height}px` } as CSSProperties}
    >
      <ExpandedRail active={full} onNavigate={onClose} />
      <div className="expanded-view-content">
        {!full && <ResizeHandle height={height} onResize={setHeight} />}
        <TerminalHeading
          id={id}
          folder={shown}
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
          harness={harness}
          chatOpen={chatOpen}
          onFolder={(opened) => setShell({ id, folder: opened })}
          onExit={() => {
            closeChat();
            onClose();
          }}
          onSwitchToTerminal={closeChat}
        />
      </div>
    </section>
  );
};
