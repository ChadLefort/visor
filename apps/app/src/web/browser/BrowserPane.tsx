import type { Ticket } from '@visor/shared/types';
import { errorText } from '@visor/ui/api';
import { type FC, useEffect, useRef } from 'react';

import { useSidePaneLayout } from '@/web/runs/side-panes/layout';
import { SidePane } from '@/web/runs/side-panes/SidePane';

import { BrowserAddress } from './BrowserAddress';
import { BrowserTabs } from './BrowserTabs';
import { BrowserTools } from './BrowserTools';
import { rememberAddress } from './history';
import { PaneHostChip } from './PaneHostChip';
import { useBrowserTabs } from './useBrowserTabs';
import { usePicker } from './usePicker';
import { desktopBrowserView, followDesktopSlot } from './views';
import './assets/browser.css';

// Keeps the shown tab's native view over the slot as it moves, and a switched tab moves over at
// once. The workspace's columns resizing, like the device panel's, moves it too.
const usePlacement = (ticketKey: string, tab: string) => {
  const slot = useRef<HTMLDivElement>(null);
  const { workspace } = useSidePaneLayout();

  useEffect(() => {
    const element = slot.current;

    if (element) return followDesktopSlot(ticketKey, element, tab, workspace?.children ?? []);
  }, [ticketKey, tab, workspace]);

  return slot;
};

type BrowserPaneProps = {
  ticketKey: string;
  browser: NonNullable<Ticket['browser']>;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
};

export const BrowserPane: FC<BrowserPaneProps> = ({
  ticketKey,
  browser,
  expanded,
  onExpandedChange,
}) => {
  const tabs = useBrowserTabs(ticketKey, browser);
  const slot = usePlacement(ticketKey, tabs.active);
  const view = () => desktopBrowserView(ticketKey, tabs.active);
  const picker = usePicker(ticketKey);
  const open = tabs.tabs.find((tab) => tab.id === tabs.active);
  const url = open?.url ?? '';

  useEffect(() => {
    if (open?.url) rememberAddress(open.url, open.title, open.favicon);
  }, [open?.url, open?.title, open?.favicon]);

  return (
    <SidePane
      kind="browser"
      ticketKey={ticketKey}
      className="browser-pane"
      label="Browser"
      resizeLabel="Resize browser"
    >
      <BrowserTabs tabs={tabs} />
      <div className="browser-toolbar">
        <BrowserAddress
          key={`${tabs.active}:${url}`}
          url={url}
          onNavigate={(next) => view()?.loadURL(next)}
          onBack={() => view()?.goBack()}
          onForward={() => view()?.goForward()}
          onReload={() => view()?.reload()}
        />
        {browser.host && <PaneHostChip key={ticketKey} driven={browser.driven} />}
        <BrowserTools
          ticketKey={ticketKey}
          tab={tabs.active}
          url={url}
          // Picking runs in the chat's backend, which can't reach a pane on another computer.
          picker={browser.host ? undefined : picker}
          expanded={expanded}
          onExpandedChange={onExpandedChange}
        />
      </div>
      {(picker.mode === 'element' || picker.error) && (
        <p className="browser-pick-status" role="status">
          {picker.error ?? 'Click an element in the page to send it to Visor. Escape cancels.'}
        </p>
      )}
      {Boolean(tabs.error) && (
        <p className="browser-pick-status" role="status">
          {errorText(tabs.error)}
        </p>
      )}
      <div ref={slot} className="browser-slot" />
    </SidePane>
  );
};
