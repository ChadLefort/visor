import type { Ticket } from '@visor/shared/chats/ticket';
import { linkedRowKey } from '@visor/shared/needs-you/listed-needs';
import type { RemoteItem } from '@visor/shared/needs-you/priority';
import { displayTime } from '@visor/shared/time/display-time';
import { IconButton } from '@visor/ui/controls/controls';
import { AlarmClockOff } from 'lucide-react';
import type { FC } from 'react';

import { ConversationList } from '~/web/conversation-list/ConversationList';
import { useSnoozeConversation } from '~/web/notifications/snooze';
import { useSectionFold } from '~/web/preferences/useSectionFold';
import { mutateWithRetry } from '~/web/shared/mutate-with-retry';
import { SectionToggle } from '~/web/shared/SectionToggle';

import { useLinkedItems } from './linked-items';
import { LinkedRow } from './LinkedRow';
import { LocalRow } from './PriorityList';

const Unsnooze: FC<{ item: Ticket }> = ({ item }) => {
  const snooze = useSnoozeConversation();

  return (
    <span className="row-trailing" title={`Snoozed until ${displayTime(item.snoozedUntil ?? '')}`}>
      <IconButton
        label={`Unsnooze ${item.summary}`}
        isDisabled={snooze.isPending}
        onPress={() =>
          mutateWithRetry(
            snooze.mutate,
            { key: item.key, seconds: null },
            `Couldn't unsnooze ${item.summary}`,
          )
        }
      >
        <AlarmClockOff size={17} aria-hidden="true" />
      </IconButton>
    </span>
  );
};

type SnoozedListProps = {
  items: Ticket[];
  remote?: RemoteItem[];
  selected: string;
  onSelect: (key: string) => void;
};

export const SnoozedList: FC<SnoozedListProps> = ({
  items,
  remote: provided,
  selected,
  onSelect,
}) => {
  const linked = useLinkedItems();
  const remote = provided ?? linked.snoozed;
  const { collapsed, listId, onToggle } = useSectionFold('snoozedCollapsed');
  const total = items.length + remote.length;

  if (!total) return null;

  return (
    <>
      <div className="ticket-heading" data-list-heading>
        <SectionToggle
          label="Snoozed"
          count={total}
          collapsed={collapsed}
          controls={listId}
          onToggle={onToggle}
        />
      </div>
      <ConversationList
        id={listId}
        className="ticket-list priority-list"
        aria-label="Snoozed conversations"
        hidden={collapsed}
        selected={selected}
        unselectable={remote.map(linkedRowKey)}
      >
        {items.map((item) => (
          <LocalRow
            key={item.key}
            item={item}
            selected={selected}
            onSelect={onSelect}
            trailing={<Unsnooze item={item} />}
          />
        ))}
        {remote.map((item) => (
          <LinkedRow key={linkedRowKey(item)} item={item} onSelect={onSelect} />
        ))}
      </ConversationList>
    </>
  );
};
