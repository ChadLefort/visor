import { isFavorite } from '@visor/shared/browser/new-tab-choices';
import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { IconButton, ToggleIconButton } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import {
  ArrowRight,
  Camera,
  CodeXml,
  LogOut,
  Maximize2,
  Minimize2,
  Plus,
  SquareArrowOutUpRight,
  SquareMousePointer,
  Star,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';

import { useTicketAction } from '~/web/runs/ticket-actions';
import { MoreMenu } from '~/web/shared/MoreMenu';

import { useFavorites } from './new-tab/use-new-tab-choices';
import type { usePicker } from './usePicker';
import { signOutDesktopBrowser, toggleTabDevTools } from './views';
import { hideBrowser } from './visibility';

type SignOutProps = { ticketKey: string; isOpen: boolean; onOpenChange: (open: boolean) => void };

const SignOut: FC<SignOutProps> = ({ ticketKey, isOpen, onOpenChange }) => (
  <ConfirmDialog
    isOpen={isOpen}
    onOpenChange={onOpenChange}
    title="Sign out of this browser?"
    confirmLabel="Sign out"
    pendingLabel="Signing out…"
    onConfirm={() => {
      signOutDesktopBrowser(ticketKey);
      onOpenChange(false);
    }}
  >
    <p>
      Every site in this browser signs out, and its pages reload. Tickets and chats in the same
      project share this browser, so they're signed out too.
    </p>
  </ConfirmDialog>
);

type Picker = ReturnType<typeof usePicker>;

const CAPTURE = 'Capture the page for Visor';

const pickLabel = ({ mode }: Picker) =>
  mode === 'element' ? 'Stop picking' : 'Pick an element for Visor';

const PickerTools: FC<{ picker: Picker }> = ({ picker }) => (
  <>
    <ToggleIconButton
      placement="top"
      label={pickLabel(picker)}
      isSelected={picker.mode === 'element'}
      isDisabled={picker.mode === 'view'}
      onChange={() => picker.run('element')}
    >
      <SquareMousePointer size={17} />
    </ToggleIconButton>
    <IconButton
      placement="top"
      label={CAPTURE}
      isDisabled={picker.mode !== undefined}
      onPress={() => picker.run('view')}
    >
      <Camera size={17} />
    </IconButton>
  </>
);

type BrowserPage = { url: string; title: string; icon?: string };

type PageToolsProps = {
  ticketKey: string;
  tab: string;
  page?: BrowserPage;
  picker: Picker;
  folded: boolean;
  onForward: () => void;
};

const usePageSections = ({
  ticketKey,
  tab,
  page,
  picker,
  folded,
  onForward,
}: PageToolsProps): ContextMenuSections => {
  const { favorites, toggle } = useFavorites();

  const forward = folded && {
    id: 'forward',
    label: 'Forward',
    icon: ArrowRight,
    onAction: onForward,
  };

  if (!page) return [[forward]];

  const { url } = page;
  // Another site's window.open goes to the default browser, since the pane can't play H.264 and AAC.
  const web = /^https?:/.test(url);
  const external = web && new URL(url).origin !== location.origin;

  return [
    [
      forward,
      folded && {
        id: 'pick',
        label: pickLabel(picker),
        icon: SquareMousePointer,
        isDisabled: picker.mode === 'view',
        onAction: () => picker.run('element'),
      },
      folded && {
        id: 'capture',
        label: CAPTURE,
        icon: Camera,
        isDisabled: picker.mode !== undefined,
        onAction: () => picker.run('view'),
      },
      {
        id: 'favorite',
        label: isFavorite(favorites, url) ? 'Remove from Favorites' : 'Add to Favorites',
        icon: Star,
        isDisabled: !web,
        onAction: () => toggle(page),
      },
      {
        id: 'external',
        label: 'Open in your browser',
        icon: SquareArrowOutUpRight,
        isDisabled: !external,
        onAction: () => window.open(url, '_blank', 'noopener,noreferrer'),
      },
    ],
    [
      {
        id: 'dev-tools',
        label: 'Toggle developer tools',
        icon: CodeXml,
        onAction: () => toggleTabDevTools(ticketKey, tab),
      },
    ],
  ];
};

type BrowserToolsProps = PageToolsProps & {
  onNewTab: () => void;
  onCloseTab: () => void;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
};

export const BrowserTools: FC<BrowserToolsProps> = ({
  onNewTab,
  onCloseTab,
  expanded,
  onExpandedChange,
  ...tools
}) => {
  const { ticketKey, page, picker, folded } = tools;
  const close = useTicketAction(ticketKey);
  const [signingOut, setSigningOut] = useState(false);
  const pageSections = usePageSections(tools);

  // Tooltips open upward: below, the native page leaves only a square hole for them.
  return (
    <>
      {page && !folded && <PickerTools picker={picker} />}
      <MoreMenu
        className="icon-button"
        label="More browser actions"
        title="Browser"
        sections={[
          [
            { id: 'new-tab', label: 'New tab', icon: Plus, onAction: onNewTab },
            { id: 'close-tab', label: 'Close tab', icon: X, onAction: onCloseTab },
          ],
          ...pageSections,
          [
            {
              id: 'sign-out',
              label: 'Sign out of this browser',
              icon: LogOut,
              onAction: () => setSigningOut(true),
            },
          ],
        ]}
      />
      <SignOut ticketKey={ticketKey} isOpen={signingOut} onOpenChange={setSigningOut} />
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
