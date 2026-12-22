import type { Ticket } from '@visor/shared/chats/ticket';
import { errorText } from '@visor/ui/api';
import { useCommands } from '@visor/ui/commands/registry';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Globe } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FC } from 'react';

import { useSidePaneLayout } from '~/web/runs/side-panes/layout';
import { SidePane } from '~/web/runs/side-panes/SidePane';

import { BrowserAddress, NewTabBar } from './BrowserAddress';
import { BrowserTabs } from './BrowserTabs';
import { BrowserTools } from './BrowserTools';
import { rememberAddress } from './history';
import { NewTabPage } from './new-tab/NewTabPage';
import { PaneHost } from './PaneHost';
import { useBrowserTabs } from './useBrowserTabs';
import { usePicker } from './usePicker';
import { desktopBrowserView, followDesktopSlot, openInTab, useTabAddress } from './views';
import './assets/browser.css';

const usePlacement = (ticketKey: string, tab: string, shown: boolean) => {
  const slot = useRef<HTMLDivElement>(null);
  const { workspace } = useSidePaneLayout();

  useEffect(() => {
    const element = slot.current;

    if (shown && element) {
      return followDesktopSlot(ticketKey, element, tab, workspace?.children ?? []);
    }
  }, [ticketKey, tab, shown, workspace]);

  return slot;
};

const useAddressField = () => {
  const field = useRef<HTMLInputElement>(null);

  useCommands([
    {
      id: 'browser-address',
      label: 'Go to the browser address field',
      icon: Globe,
      keys: 'app.address',
      run: () => {
        field.current?.focus();
        field.current?.select();
      },
    },
  ]);

  return field;
};

type PaneStatusProps = { picker: ReturnType<typeof usePicker>; error: unknown };

const PaneStatus: FC<PaneStatusProps> = ({ picker, error }) => (
  <>
    {(picker.mode === 'element' || picker.error) && (
      <p className="browser-pick-status" role="status">
        {picker.error ?? 'Click an element in the page to send it to Visor. Escape cancels.'}
      </p>
    )}
    {Boolean(error) && (
      <p className="browser-pick-status" role="status">
        {errorText(error)}
      </p>
    )}
  </>
);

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
  const open = tabs.tabs.find((tab) => tab.id === tabs.active);
  const url = useTabAddress(ticketKey, tabs.active, open?.url ?? '');
  const slot = usePlacement(ticketKey, tabs.active, url !== '');
  const view = () => desktopBrowserView(ticketKey, tabs.active);
  const picker = usePicker(ticketKey, tabs.active);
  const field = useAddressField();
  const [customized, setCustomized] = useState<string>();
  const customizing = customized === tabs.active;
  const linked = browser.host !== undefined;

  const go = (next: string) => {
    setCustomized(undefined);
    openInTab(ticketKey, tabs.active, next);
  };

  const bar = url ? {} : { [VIM.pane]: 'browser-bar' };
  const navigation = { onBack: () => view()?.goBack(), onForward: () => view()?.goForward() };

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
      split={!url}
    >
      <BrowserTabs tabs={tabs} {...bar} />
      <div className="browser-toolbar" {...bar}>
        {url ? (
          <BrowserAddress
            key={`${tabs.active}:${url}`}
            {...navigation}
            url={url}
            field={field}
            onNavigate={go}
            onReload={() => view()?.reload()}
          />
        ) : (
          <NewTabBar
            {...navigation}
            customizing={customizing}
            onCustomizingChange={(on) => setCustomized(on ? tabs.active : undefined)}
          />
        )}
        {linked && <PaneHost key={ticketKey} driven={browser.driven} />}
        <BrowserTools
          ticketKey={ticketKey}
          tab={tabs.active}
          page={url ? { url, title: open?.title ?? '', icon: open?.favicon } : undefined}
          linked={linked}
          picker={picker}
          expanded={expanded}
          onExpandedChange={onExpandedChange}
        />
      </div>
      <PaneStatus picker={picker} error={tabs.error} />
      {url ? (
        <div ref={slot} className="browser-slot" />
      ) : (
        <NewTabPage
          key={tabs.active}
          field={field}
          customizing={customizing}
          onCustomized={() => setCustomized(undefined)}
          onOpen={go}
        />
      )}
    </SidePane>
  );
};
