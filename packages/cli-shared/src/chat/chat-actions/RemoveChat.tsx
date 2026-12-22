import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { Ticket } from '@visor/shared/chats/ticket';

import { Picker } from '../palette/Picker';
import { useRemoval } from './useRemoval';

type RemoveChatProps = { ticket: Ticket; onLeave: () => void };

export const RemoveChat = ({ ticket, onLeave }: RemoveChatProps) => {
  const hex = useHex();
  const { title, note, label, choice, remove } = useRemoval(ticket);

  return (
    <Picker
      title={title}
      note={note}
      wholeNote
      wide
      searchable={false}
      initial="cancel"
      empty=""
      onLeave={onLeave}
      items={[
        { id: 'cancel', label: 'Cancel', mark: icons.back, run: onLeave },
        ...(choice ? [{ id: 'runs', ...choice }] : []),
        ...(remove
          ? [
              {
                id: 'remove',
                label,
                mark: <span fg={hex.error}>{icons.trash}</span>,
                run: remove,
              },
            ]
          : []),
      ]}
    />
  );
};
