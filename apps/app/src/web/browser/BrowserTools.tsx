import { useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { IconButton, ToggleIconButton } from '@visor/ui/controls';
import {
  Camera,
  CodeXml,
  Compass,
  LogOut,
  Maximize2,
  Minimize2,
  SquareArrowOutUpRight,
  SquareMousePointer,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';

import { useTicketAction } from '~/web/runs/ticket-actions';

import { viewHandlers } from './tabs';
import type { usePicker } from './usePicker';
import { desktopBrowserView, signOutDesktopBrowser, switchTabEngine, useTabEngine } from './views';
import { hideBrowser } from './visibility';

const SignOut: FC<{ ticketKey: string; linked: boolean }> = ({ ticketKey, linked }) => {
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
        title={linked ? "Sign out of this chat's browser pane?" : 'Sign out of this browser?'}
        confirmLabel="Sign out"
        pendingLabel="Signing out…"
        pending={false}
        onConfirm={() => {
          signOutDesktopBrowser(ticketKey);
          setConfirming(false);
        }}
      >
        <p>
          Every site in this browser signs out, and its pages reload.{' '}
          {linked
            ? 'No other chat shares this browser.'
            : "Tickets and chats in the same project share this browser, so they're signed out too."}
        </p>
      </ConfirmDialog>
    </>
  );
};

type PickerToolsProps = { picker: ReturnType<typeof usePicker>; webkit: boolean };

const PickerTools: FC<PickerToolsProps> = ({ picker, webkit }) => (
  <>
    <ToggleIconButton
      placement="top"
      label={picker.mode === 'element' ? 'Stop picking' : 'Pick an element for Visor'}
      isSelected={picker.mode === 'element'}
      isDisabled={webkit || picker.mode === 'view'}
      onChange={() => picker.run('element')}
    >
      <SquareMousePointer size={17} />
    </ToggleIconButton>
    <IconButton
      placement="top"
      label="Capture the page for Visor"
      isDisabled={webkit || picker.mode !== undefined}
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
  linked: boolean;
  picker: ReturnType<typeof usePicker>;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
};

export const BrowserTools: FC<BrowserToolsProps> = ({
  ticketKey,
  tab,
  url,
  linked,
  picker,
  expanded,
  onExpandedChange,
}) => {
  const close = useTicketAction(ticketKey);
  const client = useQueryClient();
  const webkit = useTabEngine(ticketKey, tab) === 'native';
  const view = () => desktopBrowserView(ticketKey, tab);
  // Another site's window.open goes to the default browser, since the pane can't play H.264 and AAC.
  const web = /^https?:/.test(url);
  const external = web && new URL(url).origin !== location.origin;

  // Tooltips open upward: below, the native page leaves only a square hole for them.
  return (
    <>
      {!linked && <PickerTools picker={picker} webkit={webkit} />}
      <ToggleIconButton
        placement="top"
        label={webkit ? 'Show this tab in Chromium' : 'Show this tab in WebKit, which plays H.264'}
        isSelected={webkit}
        isDisabled={!web || picker.mode !== undefined}
        onChange={(next) =>
          switchTabEngine(ticketKey, tab, next ? 'native' : 'cef', url, viewHandlers(client))
        }
      >
        <Compass size={17} />
      </ToggleIconButton>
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
      <SignOut ticketKey={ticketKey} linked={linked} />
      <ToggleIconButton
        placement="top"
        label={expanded ? 'Collapse browser' : 'Expand browser'}
        isSelected={expanded}
        onChange={onExpandedChange}
      >
        {expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
      </ToggleIconButton>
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
