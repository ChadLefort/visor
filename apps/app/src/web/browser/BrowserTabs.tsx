import { IconButton } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ChevronDown, X } from 'lucide-react';
import type { ComponentPropsWithRef, FC } from 'react';
import {
  Button,
  Menu,
  MenuItem,
  MenuTrigger,
  Text,
  ToggleButton,
  ToggleButtonGroup,
} from 'react-aria-components';

import { Favicon } from './Favicon';
import type { BrowserTab, useBrowserTabs } from './useBrowserTabs';
import '~/web/panes/tabs/assets/pane-tabs.css';

const hostOf = ({ url }: BrowserTab) => URL.parse(url)?.host;

const tabLabel = (tab: BrowserTab) => tab.title || hostOf(tab) || 'New tab';

type Tabs = ReturnType<typeof useBrowserTabs>;

const TabRow: FC<{ tabs: Tabs }> = ({ tabs }) => (
  <div className="pane-tabs">
    <ToggleButtonGroup
      className="pane-tab-list"
      aria-label="Browser tabs"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[tabs.active]}
      onSelectionChange={([key]) => {
        if (typeof key === 'string' && key !== tabs.active) tabs.select(key);
      }}
    >
      {tabs.tabs.map((tab) => (
        <span key={tab.id} className="pane-tab">
          <ToggleButton id={tab.id} className="pane-tab-face">
            <Favicon url={tab.favicon} />
            <span className="pane-tab-name">{tabLabel(tab)}</span>
          </ToggleButton>
          <span className="pane-tab-corner">
            <IconButton
              className="pane-tab-close"
              label={`Close ${tabLabel(tab)}`}
              onPress={() => tabs.close(tab.id)}
            >
              <X size={12} />
            </IconButton>
          </span>
        </span>
      ))}
    </ToggleButtonGroup>
  </div>
);

const TabMenu: FC<{ tabs: Tabs }> = ({ tabs }) => {
  const open = tabs.tabs.find(({ id }) => id === tabs.active);

  if (!open) return null;

  return (
    <>
      <MenuTrigger>
        <Button className="button button-quiet browser-tab-menu" aria-label="Browser tabs">
          <Favicon url={open.favicon} />
          <span className="pane-tab-name">{tabLabel(open)}</span>
          <span className="browser-tab-count">{tabs.tabs.length}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </Button>
        <ResponsivePopover
          title="Browser tabs"
          className="run-actions-popover"
          placement="bottom start"
        >
          <Menu
            className="run-actions-menu"
            aria-label="Browser tabs"
            items={tabs.tabs}
            selectionMode="single"
            selectedKeys={[tabs.active]}
            onAction={(key) => tabs.select(String(key))}
          >
            {(tab) => (
              <MenuItem textValue={tabLabel(tab)}>
                <Favicon url={tab.favicon} />
                <Text slot="label">{tabLabel(tab)}</Text>
                <Text slot="description">{hostOf(tab)}</Text>
              </MenuItem>
            )}
          </Menu>
        </ResponsivePopover>
      </MenuTrigger>
      <IconButton label={`Close ${tabLabel(open)}`} onPress={() => tabs.close(open.id)}>
        <X size={16} />
      </IconButton>
    </>
  );
};

type BrowserTabsProps = ComponentPropsWithRef<'div'> & { tabs: Tabs; folded: boolean };

export const BrowserTabs: FC<BrowserTabsProps> = ({ tabs, folded, ...bar }) => (
  <div {...bar} className="browser-tabs">
    {folded ? <TabMenu tabs={tabs} /> : <TabRow tabs={tabs} />}
  </div>
);
