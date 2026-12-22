import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { icons } from '@visor/cli-shared/theme/icons';
import type { Ticket } from '@visor/shared/chats/ticket';
import { SNOOZE_PRESETS, snoozeTime } from '@visor/shared/notifications/snooze';
import {
  localDateTime,
  parseLocalSnooze,
  snoozeTimeLabel,
} from '@visor/shared/notifications/snooze-options';
import { useState } from 'react';

import { snoozeChat } from '../backend/actions';
import { shownDateTime, typedDateTime } from '../conversation/typed-time';
import { useRun } from '../conversation/useRun';
import { Picker } from '../palette/Picker';
import { useChat } from '../screen/store';

type SnoozeProps = { ticket: Ticket; onLeave: () => void };

type SnoozeUntil = (until: Date) => void;

const shownTime = (date: Date) => shownDateTime(localDateTime(date));

const typedTime = (text: string) => parseLocalSnooze(typedDateTime(text));

type SnoozeAtProps = SnoozeProps & { onSnooze: SnoozeUntil };

const SnoozeAt = ({ ticket, onSnooze, onLeave }: SnoozeAtProps) => {
  const [first] = useState(() => shownTime(snoozeTime('hour')));
  const [text, setText] = useState(first);
  const until = typedTime(text);

  return (
    <Picker
      title="Choose date and time"
      about={ticket.summary}
      typing={{ icon: icons.clock, first, placeholder: 'YYYY-MM-DD HH:MM', onText: setText }}
      empty="Choose a valid date and time in the future."
      onLeave={onLeave}
      items={
        until
          ? [
              {
                id: 'until',
                label: 'Snooze until then',
                detail: snoozeTimeLabel(until),
                run: () => onSnooze(until),
              },
            ]
          : []
      }
    />
  );
};

export const SnoozeChat = ({ ticket, onLeave }: SnoozeProps) => {
  const { chats } = useApp();
  const { toast } = useToast();
  const run = useRun();
  const open = useChat((state) => state.open);
  const [now] = useState(() => new Date());
  const [choosing, setChoosing] = useState<boolean>();

  const snooze: SnoozeUntil = (until) => {
    open();

    run(async () => {
      await snoozeChat(chats, ticket.key, until);
      toast(`Snoozed until ${snoozeTimeLabel(until)}.`);
    });
  };

  if (choosing) {
    return <SnoozeAt ticket={ticket} onSnooze={snooze} onLeave={() => setChoosing(false)} />;
  }

  return (
    <Picker
      title="Snooze"
      about={ticket.summary}
      searchable={false}
      initial={choosing === false ? 'custom' : undefined}
      empty=""
      onLeave={onLeave}
      items={[
        ...SNOOZE_PRESETS.map(({ id, label }) => ({
          id,
          label,
          detail: snoozeTimeLabel(snoozeTime(id, now)),
          run: () => snooze(snoozeTime(id)),
        })),
        { id: 'custom', label: 'Choose date and time', run: () => setChoosing(true) },
      ]}
    />
  );
};
