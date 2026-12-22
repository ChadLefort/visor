import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { useHex } from '@visor/cli-shared/theme/colors';
import { chatCount } from '@visor/shared/chats/bulk-actions';
import type { Picked } from '@visor/shared/chats/bulk-actions';
import { snoozeTimeLabel } from '@visor/shared/notifications/snooze-options';

import { snoozeChat } from '../backend/actions';
import { RemovePicker } from '../chat-actions/RemovePicker';
import { SnoozePicker } from '../chat-actions/SnoozeChat';
import { Picker } from '../pickers/Picker';
import { useChat } from '../screen/store';
import { useBulkActions } from './useBulkActions';
import { useBulkRemoval } from './useBulkRemoval';
import { usePicked } from './usePicked';

type BulkProps = { items: readonly Picked[] };

const BulkMenu = ({ items }: BulkProps) => {
  const hex = useHex();

  return (
    <Picker
      title="Chat actions"
      about={`${chatCount(items.length)} selected`}
      searchable={false}
      empty=""
      items={useBulkActions(items).map(({ icon, color, ...action }) => ({
        ...action,
        mark: <span fg={hex[color]}>{icon}</span>,
      }))}
    />
  );
};

const BulkSnooze = ({ items }: BulkProps) => {
  const { chats } = useApp();
  const { toast } = useToast();
  const open = useChat((state) => state.open);
  const count = chatCount(items.length);

  const snooze = (until: Date) => {
    open();

    Promise.all(items.map(({ ticket }) => snoozeChat(chats, ticket.key, until))).then(
      () => toast(`Snoozed ${count} until ${snoozeTimeLabel(until)}.`),
      (error: unknown) => toast(`Couldn't snooze ${count}. ${errorMessage(error)}`, 'error'),
    );
  };

  return (
    <SnoozePicker
      about={count}
      onSnooze={snooze}
      onLeave={() => open('chat-actions', items[0]?.ticket.key)}
    />
  );
};

const BulkRemove = ({ items }: BulkProps) => {
  const open = useChat((state) => state.open);
  const { removing, ...removal } = useBulkRemoval(items);

  return (
    <RemovePicker
      {...removal}
      onLeave={() => {
        if (!removing) open();
      }}
    />
  );
};

export const BulkActions = () => {
  const overlay = useChat((state) => state.overlay);
  const items = usePicked();

  if (!items.length) return null;

  if (overlay === 'bulk-snooze') return <BulkSnooze items={items} />;

  if (overlay === 'bulk-remove') return <BulkRemove items={items} />;

  return overlay === 'chat-actions' ? <BulkMenu items={items} /> : null;
};
