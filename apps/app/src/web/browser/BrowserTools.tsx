import { useQueryClient } from '@tanstack/react-query';
import { isFavorite } from '@visor/shared/browser/new-tab-choices';
import { IconButton, ToggleIconButton } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import {
  Camera,
  CodeXml,
  Compass,
  LogOut,
  Maximize2,
  Minimize2,
  SquareArrowOutUpRight,
  SquareMousePointer,
  Star,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';

import { useTicketAction } from '~/web/runs/ticket-actions';

import { useFavorites } from './new-tab/use-new-tab-choices';
import { viewHandlers } from './tabs';
import type { usePicker } from './usePicker';
import { signOutDesktopBrowser, switchTabEngine, toggleTabDevTools, useTabEngine } from './views';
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

type BrowserPage = { url: string; title: string; icon?: string };

type FavoriteToggleProps = { page: BrowserPage; web: boolean };

const FavoriteToggle: FC<FavoriteToggleProps> = ({ page, web }) => {
  const { favorites, toggle } = useFavorites();
  const pinned = isFavorite(favorites, page.url);

  return (
    <ToggleIconButton
      className="browser-favorite"
      placement="top"
      label={pinned ? 'Remove from Favorites' : 'Add to Favorites'}
      isSelected={pinned}
      isDisabled={!web}
      onChange={() => toggle(page)}
    >
      <Star size={17} />
    </ToggleIconButton>
  );
};

type PageToolsProps = {
  ticketKey: string;
  tab: string;
  page: BrowserPage;
  linked: boolean;
  picker: ReturnType<typeof usePicker>;
};

const PageTools: FC<PageToolsProps> = ({ ticketKey, tab, page, linked, picker }) => {
  const client = useQueryClient();
  const webkit = useTabEngine(ticketKey, tab) === 'native';
  const { url } = page;
  // Another site's window.open goes to the default browser, since the pane can't play H.264 and AAC.
  const web = /^https?:/.test(url);
  const external = web && new URL(url).origin !== location.origin;

  return (
    <>
      <FavoriteToggle page={page} web={web} />
      {!linked && <PickerTools picker={picker} webkit={webkit} />}
      <ToggleIconButton
        placement="top"
        label={webkit ? 'Show this tab in Chromium' : 'Show this tab in WebKit'}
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
        label={webkit ? 'Open Web Inspector' : 'Toggle developer tools'}
        onPress={() => toggleTabDevTools(ticketKey, tab)}
      >
        <CodeXml size={17} />
      </IconButton>
    </>
  );
};

type BrowserToolsProps = Omit<PageToolsProps, 'page'> & {
  page?: BrowserPage;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
};

export const BrowserTools: FC<BrowserToolsProps> = ({
  page,
  expanded,
  onExpandedChange,
  ...tools
}) => {
  const { ticketKey, linked } = tools;
  const close = useTicketAction(ticketKey);

  // Tooltips open upward: below, the native page leaves only a square hole for them.
  return (
    <>
      {page && <PageTools {...tools} page={page} />}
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
