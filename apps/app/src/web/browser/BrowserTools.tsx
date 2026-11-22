import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { IconButton } from '@visor/ui/controls';
import {
  Camera,
  CodeXml,
  LogOut,
  Maximize2,
  Minimize2,
  SquareArrowOutUpRight,
  SquareMousePointer,
  X,
} from 'lucide-react';
import { type FC, useState } from 'react';

import { useTicketAction } from '@/web/runs/ticket-actions';

import type { usePicker } from './usePicker';
import { desktopBrowserView, signOutDesktopBrowser } from './views';
import { hideBrowser } from './visibility';

// Tickets and chats in one project share their sign-ins, so signing out in one signs out all.
const SignOut: FC<{ ticketKey: string }> = ({ ticketKey }) => {
  const [confirming, setConfirming] = useState(false);

  return (
    <>
      <IconButton
        placement="top"
        label="Sign out of this browser"
        onPress={() => setConfirming(true)}
      >
        <LogOut size={17} />
      </IconButton>
      <ConfirmDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title="Sign out of this browser?"
        confirmLabel="Sign out"
        pendingLabel="Signing out…"
        pending={false}
        onConfirm={() => {
          signOutDesktopBrowser(ticketKey);
          setConfirming(false);
        }}
      >
        <p>
          Every site in this browser signs out, and its pages reload. Tickets and chats in the same
          project share this browser, so they're signed out too.
        </p>
      </ConfirmDialog>
    </>
  );
};

type PickerToolsProps = { picker: ReturnType<typeof usePicker> };

const PickerTools: FC<PickerToolsProps> = ({ picker }) => (
  <>
    <IconButton
      placement="top"
      label={picker.mode === 'element' ? 'Stop picking' : 'Pick an element for Visor'}
      aria-pressed={picker.mode === 'element'}
      isDisabled={picker.mode === 'view'}
      onPress={() => picker.run('element')}
    >
      <SquareMousePointer size={17} />
    </IconButton>
    <IconButton
      placement="top"
      label="Capture the page for Visor"
      isDisabled={picker.mode !== undefined}
      onPress={() => picker.run('view')}
    >
      <Camera size={17} />
    </IconButton>
  </>
);

type BrowserToolsProps = {
  ticketKey: string;
  tab: string;
  url: string;
  /** None for a pane on another computer, where picking doesn't work yet. */
  picker?: ReturnType<typeof usePicker>;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
};

export const BrowserTools: FC<BrowserToolsProps> = ({
  ticketKey,
  tab,
  url,
  picker,
  expanded,
  onExpandedChange,
}) => {
  const close = useTicketAction(ticketKey);
  const view = () => desktopBrowserView(ticketKey, tab);
  // The desktop app hands another site's window.open to the default browser, which plays the
  // H.264 and AAC media the pane's Chromium build can't. Visor's own pages stay here, so they can't go.
  const external = /^https?:/.test(url) && new URL(url).origin !== location.origin;

  // Tooltips open upward: below, they'd sit over the native page, which can only leave a square
  // hole for them, so their rounded corners would show the app behind it.
  return (
    <>
      {picker && <PickerTools picker={picker} />}
      <IconButton
        placement="top"
        label="Open in your browser"
        isDisabled={!external}
        onPress={() => window.open(url, '_blank', 'noopener,noreferrer')}
      >
        <SquareArrowOutUpRight size={17} />
      </IconButton>
      <IconButton
        placement="top"
        label="Toggle developer tools"
        onPress={() => view()?.toggleDevTools()}
      >
        <CodeXml size={17} />
      </IconButton>
      <SignOut ticketKey={ticketKey} />
      <IconButton
        placement="top"
        label={expanded ? 'Collapse browser' : 'Expand browser'}
        aria-pressed={expanded}
        onPress={() => onExpandedChange(!expanded)}
      >
        {expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
      </IconButton>
      {/* Hiding keeps the page; closing ends this browser, and the next one is still signed in. */}
      <IconButton
        placement="top"
        label="Close browser"
        isDisabled={close.isPending}
        onPress={() => {
          hideBrowser(ticketKey);
          close.mutate({ action: 'stop-browser' });
        }}
      >
        <X size={17} />
      </IconButton>
    </>
  );
};
