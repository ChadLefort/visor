import { TextAttributes } from '@opentui/core';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { DETAIL_TABS, useChat } from '../screen/store';
import type { DetailTab } from '../screen/store';
import { ChangesTab } from './ChangesTab';
import { DetailsTab } from './DetailsTab';
import { HistoryTab } from './HistoryTab';

const TAB_LABELS: Record<DetailTab, string> = {
  details: 'Details',
  changes: 'Changes',
  history: 'History',
};

type DetailsProps = { snapshot: ConversationSnapshot; width: number };

export const Details = ({ snapshot, width }: DetailsProps) => {
  const hex = useHex();
  const tab = useChat((state) => state.tab);
  const showTab = useChat((state) => state.showTab);
  const focused = useChat((state) => state.pane === 'details');
  const { key, status, updatedAt } = snapshot.ticket;
  const turn = `${status} ${updatedAt}`;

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
      {tab === 'details' && <DetailsTab snapshot={snapshot} />}
      {tab === 'changes' && <ChangesTab chat={key} turn={turn} width={width} />}
      {tab === 'history' && <HistoryTab chat={key} turn={turn} />}
    </box>
  );
};
