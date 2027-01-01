import type { Ticket } from '@visor/shared/chats/ticket';
import { errorText } from '@visor/ui/api';
import { useCommands } from '@visor/ui/commands/registry';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Globe } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FC } from 'react';

import { useSidePaneLayout } from '~/web/runs/side-panes/layout';
import { SidePane } from '~/web/runs/side-panes/SidePane';
import { useElementSize } from '~/web/shared/layout/useElementSize';

import { BrowserAddress, NewTabBar } from './BrowserAddress';
import { BrowserTabs } from './BrowserTabs';
import { BrowserTools } from './BrowserTools';
import { rememberAddress } from './history';
import { NewTabPage } from './new-tab/NewTabPage';
import { useBrowserTabs } from './useBrowserTabs';
import type { BrowserTab } from './useBrowserTabs';
import { usePicker } from './usePicker';
import { desktopBrowserView, followDesktopSlot, openInTab, useTabAddress } from './views';
import './assets/browser.css';

const FOLD_BELOW = 520;

const useFoldedBar = () => {
  const [{ width }, bar] = useElementSize();

  return [width > 0 && width < FOLD_BELOW, bar] as const;
};

const useRememberedAddress = (open?: BrowserTab) => {
  useEffect(() => {
    if (open?.url) rememberAddress(open.url, open.title, open.favicon);
  }, [open?.url, open?.title, open?.favicon]);
};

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

const historyOf = (view: () => ReturnType<typeof desktopBrowserView>) => ({
  onBack: () => view()?.goBack(),
  onForward: () => view()?.goForward(),
});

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

  useRememberedAddress(open);

  const url = useTabAddress(ticketKey, tabs.active, open?.url ?? '');
  const slot = usePlacement(ticketKey, tabs.active, url !== '');
  const view = () => desktopBrowserView(ticketKey, tabs.active);
  const picker = usePicker(ticketKey, tabs.active);
  const field = useAddressField();
  const [customized, setCustomized] = useState<string>();
  const customizing = customized === tabs.active;
  const [folded, toolbar] = useFoldedBar();

  const go = (next: string) => {
    setCustomized(undefined);
    openInTab(ticketKey, tabs.active, next);
  };

  const bar = url ? {} : { [VIM.pane]: 'browser-bar' };

  const { onBack, onForward } = historyOf(view);
  const navigation = { onBack, onForward: folded ? undefined : onForward };

  return (
    <SidePane
      kind="browser"
      ticketKey={ticketKey}
      className="browser-pane"
      label="Browser"
      resizeLabel="Resize browser"
      split={!url}
    >
      {tabs.tabs.length > 1 && <BrowserTabs tabs={tabs} folded={folded} {...bar} />}
      <div ref={toolbar} className="browser-toolbar" {...bar}>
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
        <BrowserTools
          ticketKey={ticketKey}
          tab={tabs.active}
          page={url ? { url, title: open?.title ?? '', icon: open?.favicon } : undefined}
          picker={picker}
          folded={folded}
          onForward={onForward}
          onNewTab={() => tabs.add()}
          onCloseTab={() => tabs.close(tabs.active)}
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
