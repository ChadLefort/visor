import { useSelector } from '@tanstack/react-form';
import type { Ticket } from '@visor/shared/types';
import { FormModal } from '@visor/ui/dialogs/FormModal';
import type { FC } from 'react';

import { AgentRow } from '~/web/planning/AgentRow';

import { DeleteEvent } from './DeleteEvent';
import type { TodoChoice } from './event-draft';
import { EventLinks, EventNotes, EventProperties, EventTitle } from './EventFields';
import { useEventForm } from './useEventForm';
import type { EventFormOptions } from './useEventForm';

type EventEditorProps = EventFormOptions & { todos: TodoChoice[]; conversations: Ticket[] };

type PiEventLinksProps = Pick<EventEditorProps, 'todos' | 'conversations'> & {
  draft: ReturnType<typeof useEventForm>;
};

// Links stay with Visor's own events; a Google one keeps only what Google does.
const PiEventLinks: FC<PiEventLinksProps> = ({ draft, todos, conversations }) => {
  const calendar = useSelector(draft.form.store, (state) => state.values.calendar);

  return calendar === 'pi' ? (
    <EventLinks draft={draft} todos={todos} conversations={conversations} />
  ) : null;
};

export const EventEditor: FC<EventEditorProps> = ({ todos, conversations, ...options }) => {
  const draft = useEventForm(options);
  const { event, onClose } = options;

  return (
    <FormModal
      title={event ? 'Event' : 'New event'}
      className="item-modal"
      form={draft.form}
      pending={draft.pending}
      canSave={draft.canSave}
      saveLabel={event ? 'Save' : 'Add event'}
      error={draft.error}
      problem={draft.problem}
      heading={<EventTitle draft={draft} isNew={!event} />}
      footer={event && <DeleteEvent event={event} onDeleted={onClose} />}
      onClose={onClose}
    >
      <EventProperties draft={draft} isNew={!event} />
      <EventNotes draft={draft} />
      <PiEventLinks draft={draft} todos={todos} conversations={conversations} />
      {event && (
        <AgentRow
          sourceId={event.id}
          schedule={{
            context: {
              eventIds: [event.id],
              todoIds: event.links?.todoIds,
              conversationKeys: event.links?.conversationKeys,
            },
            name: event.title.slice(0, 100),
            timeZone: event.time.kind === 'timed' ? event.time.timeZone : undefined,
          }}
        />
      )}
    </FormModal>
  );
};
