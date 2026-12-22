import { TextAttributes } from '@opentui/core';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { GitHead } from '../git/GitHead';
import type { Git } from '../git/useGit';
import { HistoryTab } from '../history/HistoryTab';
import { DETAIL_TABS, useChat } from '../screen/store';
import type { DetailTab } from '../screen/store';
import { PanelList } from '../window/PanelList';
import { ChangesTab } from './ChangesTab';
import { DetailsTab } from './DetailsTab';

const TAB_LABELS: Record<DetailTab, string> = {
  details: 'Details',
  changes: 'Changes',
  history: 'History',
};

type DetailsProps = { snapshot: ConversationSnapshot; width: number; git: Git };

const NO_CHECKOUT =
  'No checkout yet. Its changes and history show here once Visor makes its worktree.';

const GitTab = ({ snapshot, width, git }: DetailsProps) => {
  const tab = useChat((state) => state.tab);
  const { key, status, updatedAt } = snapshot.ticket;
  const turn = `${status} ${updatedAt}`;

  if (!git.checkout) {
    return <PanelList note={NO_CHECKOUT} rows={[]} />;
  }

  return (
    <>
      <GitHead git={git} width={width} />
      {tab === 'changes' ? (
        <ChangesTab chat={key} turn={turn} width={width} git={git} />
      ) : (
        <HistoryTab chat={key} git={git} />
      )}
    </>
  );
};

export const Details = ({ snapshot, width, git }: DetailsProps) => {
  const hex = useHex();
  const tab = useChat((state) => state.tab);
  const showTab = useChat((state) => state.showTab);
  const focused = useChat((state) => state.pane === 'details');

  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} width={width}>
      <box flexDirection="row" gap={2} paddingX={1} flexShrink={0}>
        {DETAIL_TABS.map((id) => (
          <text
            key={id}
            fg={id === tab ? (focused ? hex.primary : hex.text) : hex.muted}
            attributes={
              id === tab ? TextAttributes.BOLD | TextAttributes.UNDERLINE : TextAttributes.NONE
            }
            onMouseUp={press(() => showTab(id))}
          >
            {TAB_LABELS[id]}
          </text>
        ))}
      </box>
      <box height={1} flexShrink={0} />
      {tab === 'details' ? (
        <DetailsTab snapshot={snapshot} />
      ) : (
        <GitTab snapshot={snapshot} width={width} git={git} />
      )}
    </box>
  );
};
