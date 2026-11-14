import { useQuery } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { ChromeIcon } from '@visor/ui/BrandIcons';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { hc } from 'hono/client';
import type { FC } from 'react';
import { Focusable } from 'react-aria-components';

import type { ExtensionOwnerApp } from '@/server/browser-extension/route';
import { controlledTabsKey } from '@/web/data/query-keys';

import './assets/connected-tab.css';

const api = hc<ExtensionOwnerApp>('/api', {
  init: { credentials: 'same-origin' },
})['browser-extension'];

// The conversation's event stream says when to read again; see `useLiveSnapshot`.
const useControlledTabs = (key: string) =>
  useQuery({
    queryKey: controlledTabsKey(key),
    queryFn: ({ signal }) => call(api.tabs[':key'].$get({ param: { key } }, { init: { signal } })),
    retry: false,
  });

type ConnectedTabProps = { conversationKey: string };

/** Says when an agent in this conversation can act in a Chrome tab through the extension. */
export const ConnectedTab: FC<ConnectedTabProps> = ({ conversationKey }) => {
  const tabs = useControlledTabs(conversationKey).data?.tabs ?? [];
  const [first] = tabs;

  if (!first) return null;

  const host = first.sourceOrigin ? new URL(first.sourceOrigin).host : undefined;
  const where = tabs.length > 1 ? `${tabs.length} tabs` : host;
  const label = `An agent can control Chrome${where ? ` on ${where}` : ''}`;

  return (
    <TooltipTrigger>
      <Focusable>
        <span
          className="badge badge-warning connected-tab"
          role="img"
          aria-label={label}
          tabIndex={0}
        >
          <ChromeIcon size={14} />
          {where && <span className="connected-tab-where">{where}</span>}
        </span>
      </Focusable>
      <Tooltip placement="bottom">{label}</Tooltip>
    </TooltipTrigger>
  );
};
