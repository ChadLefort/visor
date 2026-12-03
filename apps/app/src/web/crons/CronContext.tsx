import type { CronInput } from '@visor/shared/crons/crons';
import type { PlanningSource } from '@visor/shared/todos/planning';
import { StatusIcon } from '@visor/ui/feedback/ui';
import { CalendarDays, ListTodo } from 'lucide-react';
import type { FC } from 'react';

import { useConversationsWith } from '~/web/archive/archive';
import { useDashboard } from '~/web/data/dashboard';
import { useSourceTitle } from '~/web/planning/hooks';

type SourceTitleProps = { source: PlanningSource };

const SourceTitle: FC<SourceTitleProps> = ({ source }) => {
  const { title, error } = useSourceTitle(source);
  const Icon = source.kind === 'todo' ? ListTodo : CalendarDays;
  const missing = `${source.kind === 'todo' ? 'Todo' : 'Event'} unavailable`;

  return (
    <li>
      <Icon size={16} aria-hidden="true" />
      {title ?? (error ? missing : '…')}
    </li>
  );
};

type CronContextProps = { context: NonNullable<CronInput['context']> };

export const CronContext: FC<CronContextProps> = ({ context }) => {
  const conversations = useConversationsWith(useDashboard().data, context.conversationKeys ?? []);

  return (
    <section className="cron-context" aria-label="Context for each run">
      <h3>Context for each run</h3>
      <ul>
        {context.todoIds?.map((id) => (
          <SourceTitle key={id} source={{ kind: 'todo', id }} />
        ))}
        {context.eventIds?.map((id) => (
          <SourceTitle key={id} source={{ kind: 'event', id }} />
        ))}
        {context.conversationKeys?.map((key) => {
          const chat = conversations.find((item) => item.key === key);

          return (
            <li key={key}>
              {chat && <StatusIcon status={chat.status} />}
              {chat?.summary ?? 'Conversation unavailable'}
            </li>
          );
        })}
      </ul>
    </section>
  );
};
