import { IconButton } from '@visor/ui/controls/controls';
import { Plus, X } from 'lucide-react';
import type { ComponentPropsWithRef, FC } from 'react';
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components';

import { Favicon } from './Favicon';
import type { BrowserTab, useBrowserTabs } from './useBrowserTabs';

const tabLabel = ({ title, url }: BrowserTab) => title || URL.parse(url)?.host || 'New tab';

type BrowserTabsProps = ComponentPropsWithRef<'div'> & {
  tabs: ReturnType<typeof useBrowserTabs>;
};

/**
 * The pane's tabs and one to open another. Only the tabs are in the group, so arrow keys move
 * between them; each close button follows its tab by CSS order alone.
 */
export const BrowserTabs: FC<BrowserTabsProps> = ({ tabs, ...bar }) => (
  <div {...bar} className="browser-tabs">
    <ToggleButtonGroup
      className="browser-tab-list"
      aria-label="Browser tabs"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[tabs.active]}
      onSelectionChange={(keys) => {
        const [key] = [...keys];

        if (typeof key === 'string' && key !== tabs.active) tabs.select(key);
      }}
    >
      {tabs.tabs.map((tab, index) => (
        <ToggleButton
          key={tab.id}
          id={tab.id}
          className="browser-tab-open"
          style={{ order: index * 2 }}
        >
          <Favicon url={tab.favicon} />
          <span>{tabLabel(tab)}</span>
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
    {tabs.tabs.map((tab, index) => (
      <IconButton
        key={tab.id}
        className="browser-tab-close"
        label={`Close ${tabLabel(tab)}`}
        data-active={tab.id === tabs.active || undefined}
        style={{ order: index * 2 + 1 }}
        onPress={() => tabs.close(tab.id)}
      >
        <X size={13} />
      </IconButton>
    ))}
    <IconButton
      className="browser-tab-new"
      label="New tab"
      style={{ order: tabs.tabs.length * 2 }}
      onPress={() => tabs.add()}
    >
      <Plus size={15} />
    </IconButton>
  </div>
);
