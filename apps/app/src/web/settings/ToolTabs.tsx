import { Link } from '@tanstack/react-router';
import type { FC } from 'react';

import { PageTabs } from '@/web/panels/PageTabs';

import type { ToolTab } from './tool-tabs';

const TABS: readonly { id: ToolTab; label: string }[] = [
  { id: 'tools', label: 'Tools' },
  { id: 'skills', label: 'Skills' },
  { id: 'mcp', label: 'MCP' },
];

// Only the link to exactly this part is the router's active one; each names its own state.
const ACTIVE = { exact: true, includeSearch: true, explicitUndefined: true };

/** The parts as tabs under the page's title, each a link, so the address keeps the one shown. */
export const ToolTabs: FC<{ current: ToolTab }> = ({ current }) => (
  <PageTabs label="Tools, skills and MCP" current={current}>
    {TABS.map(({ id, label }) => (
      <Link
        key={id}
        to="/settings/$section"
        params={{ section: 'tools' }}
        search={id === 'tools' ? {} : { part: id }}
        activeOptions={ACTIVE}
        className="segment"
        aria-current={id === current ? 'page' : undefined}
      >
        {label}
      </Link>
    ))}
  </PageTabs>
);
