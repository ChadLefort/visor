import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { hasRepository } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { hasCheckout } from '@visor/shared/git/checkout';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { lazy, Suspense, use, useState } from 'react';
import type { FC } from 'react';
import { Tab, TabList, TabPanel, Tabs } from 'react-aria-components';

import { EvidenceSkeleton } from '~/web/conversation/ConversationSkeleton';
import { EvidencePanel } from '~/web/views/run-views';

import { RUN_PANEL_TABS, RunPanelContext } from './run-panel';
import './assets/run-panel.css';

const ChatGit = lazy(() =>
  import('~/web/git/ChatGit').then((module) => ({ default: module.ChatGit })),
);

type RunPanelProps = { ticket: Ticket; snapshot?: ConversationSnapshot; dashboard?: Dashboard };

export const RunPanel: FC<RunPanelProps> = ({ ticket, snapshot, dashboard }) => {
  const { tab, show } = use(RunPanelContext);
  const coding = hasRepository(ticket);
  const [commitDraft, setCommitDraft] = useState({ key: ticket.key, text: '' });
  const draft = commitDraft.key === ticket.key ? commitDraft.text : '';
  const onDraft = (text: string) => setCommitDraft({ key: ticket.key, text });

  const select = (next: string | number) => {
    const matched = RUN_PANEL_TABS.find((each) => each === next);

    if (matched) show(matched);
  };

  return (
    <Tabs className="run-panel" selectedKey={tab} onSelectionChange={select}>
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
            {/* Git draws its own skeleton, so its bones stay out of every chat's first load. */}
            <Suspense fallback={null}>
              <ChatGit
                ticketKey={ticket.key}
                checkout={hasCheckout(ticket)}
                tab={id}
                onTab={show}
                draft={draft}
                onDraft={onDraft}
              />
            </Suspense>
          </TabPanel>
        ))}
    </Tabs>
  );
};
