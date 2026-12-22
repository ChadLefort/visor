import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { icons } from '@visor/cli-shared/theme/icons';
import type { Ticket } from '@visor/shared/chats/ticket';
import { SNOOZE_PRESETS, snoozeTime } from '@visor/shared/notifications/snooze';
import {
  localDateTime,
  parseLocalSnooze,
  SNOOZE_TIME_PROBLEM,
  snoozeTimeLabel,
} from '@visor/shared/notifications/snooze-options';
import { useState } from 'react';

import { snoozeChat } from '../backend/actions';
import { shownDateTime, typedDateTime } from '../planning/typed-time';
import { useChat } from '../screen/store';

type SnoozeUntil = (until: Date) => void;

type SnoozeProps = { about: string; onSnooze: SnoozeUntil; onLeave: () => void };

const shownTime = (date: Date) => shownDateTime(localDateTime(date));

const typedTime = (text: string) => parseLocalSnooze(typedDateTime(text));

const SnoozeAt = ({ about, onSnooze, onLeave }: SnoozeProps) => {
  const [first] = useState(() => shownTime(snoozeTime('hour')));
  const [text, setText] = useState(first);
  const until = typedTime(text);

  return (
    <Picker
      title="Choose date and time"
      about={about}
      typing={{ icon: icons.clock, first, placeholder: 'YYYY-MM-DD HH:MM', onText: setText }}
      empty={SNOOZE_TIME_PROBLEM}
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

export const SnoozePicker = ({ about, onSnooze, onLeave }: SnoozeProps) => {
  const [now] = useState(() => new Date());
  const [choosing, setChoosing] = useState<boolean>();

  if (choosing) {
    return <SnoozeAt about={about} onSnooze={onSnooze} onLeave={() => setChoosing(false)} />;
  }

  return (
    <Picker
      title="Snooze"
      about={about}
      searchable={false}
      initial={choosing === false ? 'custom' : undefined}
      empty=""
      onLeave={onLeave}
      items={[
        ...SNOOZE_PRESETS.map(({ id, label }) => ({
          id,
          label,
          detail: snoozeTimeLabel(snoozeTime(id, now)),
          run: () => onSnooze(snoozeTime(id)),
        })),
        { id: 'custom', label: 'Choose date and time', run: () => setChoosing(true) },
      ]}
    />
  );
};

export const SnoozeChat = ({ ticket, onLeave }: { ticket: Ticket; onLeave: () => void }) => {
  const { chats } = useApp();
  const { toast } = useToast();
  const run = useRun();
  const open = useChat((state) => state.open);

  const snooze: SnoozeUntil = (until) => {
    open();

    run(async () => {
      await snoozeChat(chats, ticket.key, until);
      toast(`Snoozed until ${snoozeTimeLabel(until)}.`);
    });
  };

  return <SnoozePicker about={ticket.summary} onSnooze={snooze} onLeave={onLeave} />;
};
