import type { ConversationSnapshot } from '@visor/shared/conversation';
import type { Dashboard } from '@visor/shared/dashboard';
import { hasRepository, type Ticket } from '@visor/shared/types';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { type FC, lazy, Suspense, use } from 'react';
import { Tab, TabList, TabPanel, Tabs } from 'react-aria-components';

import { EvidenceSkeleton } from '@/web/conversation/ConversationSkeleton';
import { hasCheckout } from '@/web/git/checkout';
import { EvidencePanel } from '@/web/views/preload';

import { RUN_PANEL_TABS, RunPanelContext, runPanelTab } from './run-panel';
import './assets/run-panel.css';

const ChatGit = lazy(() =>
  import('@/web/git/ChatGit').then((module) => ({ default: module.ChatGit })),
);

const show = (tab: string | number) => {
  const next = RUN_PANEL_TABS.find((each) => each === tab);

  if (next) runPanelTab.setState({ tab: next });
};

type RunPanelProps = { ticket: Ticket; snapshot?: ConversationSnapshot; dashboard?: Dashboard };

/**
 * The conversation's one panel on the right, as a column or a sheet: its details, and for a
 * conversation with a checkout its Git's changes and history, each a tab. Git loads only on its tabs.
 */
export const RunPanel: FC<RunPanelProps> = ({ ticket, snapshot, dashboard }) => {
  const { tab } = use(RunPanelContext);
  const coding = hasRepository(ticket);

  return (
    <Tabs className="run-panel" selectedKey={coding ? tab : 'details'} onSelectionChange={show}>
      <TabList aria-label="Conversation panel" className="panel-tabs" {...{ [VIM.pane]: true }}>
        <Tab id="details">Details</Tab>
        {coding && <Tab id="changes">Changes</Tab>}
        {coding && <Tab id="history">History</Tab>}
      </TabList>
      <TabPanel id="details" className="run-panel-body">
        {snapshot ? (
          <Suspense fallback={<EvidenceSkeleton label="Loading run details" />}>
            <EvidencePanel snapshot={snapshot} dashboard={dashboard} />
          </Suspense>
        ) : (
          <EvidenceSkeleton label="Loading run details" />
        )}
      </TabPanel>
      {coding &&
        (['changes', 'history'] as const).map((id) => (
          <TabPanel key={id} id={id} className="run-panel-body git-panel-body">
            {/* Git's own skeleton shows once its code is in; drawing it here would carry Git's bones in every chat's first load. */}
            <Suspense fallback={null}>
              <ChatGit
                ticketKey={ticket.key}
                checkout={hasCheckout(ticket)}
                tab={id}
                onTab={show}
              />
            </Suspense>
          </TabPanel>
        ))}
    </Tabs>
  );
};
