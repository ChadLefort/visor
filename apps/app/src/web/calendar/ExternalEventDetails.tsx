import { parseAbsolute, parseDate, toCalendarDateTime } from '@internationalized/date';
import type { Reminder } from '@visor/shared/calendar';
import type { GoogleCalendarEvent, HomeCalendarEvent } from '@visor/shared/calendar-sources';
import { IconButton } from '@visor/ui/controls';
import { PropertyChips } from '@visor/ui/PropertyChip';
import { CalendarDays, ExternalLink, MapPin, X } from 'lucide-react';
import type { FC } from 'react';
import { Dialog, Heading, Link, Modal, ModalOverlay } from 'react-aria-components';

import { useStartNewChat } from '@/web/chats/hooks';
import { useDashboardPart } from '@/web/data/dashboard';
import { StartChatPicker } from '@/web/panels/ConversationPickers';
import { mutateWithRetry } from '@/web/shared/mutate-with-retry';

import { type CalendarLook, lookStyle } from './calendar-style';
import { CalendarItemIcon } from './CalendarItemIcon';
import { whenLabel } from './event-draft';
import { useExternalReminder } from './hooks';
import { ReminderChip } from './ReminderChip';
import { richTextPlain } from './rich-text';
import { SafeRichText } from './SafeRichText';
import '@visor/ui/assets/form-modal.css';
import '@/web/planning/assets/planning.css';

type ExternalEvent = HomeCalendarEvent | GoogleCalendarEvent;

const homeWhen = ({ time }: ExternalEvent, timeZone: string) =>
  time.kind === 'all-day'
    ? whenLabel({
        allDay: true,
        start: time.startDate,
        end: parseDate(time.endDate).subtract({ days: 1 }).toString(),
      })
    : whenLabel({
        allDay: false,
        start: toCalendarDateTime(parseAbsolute(time.start, timeZone)).toString().slice(0, 16),
        end: toCalendarDateTime(parseAbsolute(time.end, timeZone)).toString().slice(0, 16),
      });

type Source = 'home-assistant' | 'google';

// Google descriptions are HTML; Home Assistant's are plain text.
const descriptionFormat = (source: Source) => (source === 'google' ? 'html' : 'text');

// What a chat about the event starts with; the owner reads and sends it.
const eventPrompt = (event: ExternalEvent, when: string | undefined, source: Source) =>
  [
    `Help me with this event from my ${event.calendar.name} calendar:`,
    '',
    event.title,
    when,
    event.location,
    event.description && richTextPlain(event.description, descriptionFormat(source)).slice(0, 2000),
  ]
    .filter((line) => line !== undefined)
    .join('\n');

type ExternalReminderProps = { event: ExternalEvent; fallback: Reminder };

// Visor keeps the reminder, since the event itself is Home Assistant's or Google's.
const ExternalReminderChip: FC<ExternalReminderProps> = ({ event, fallback }) => {
  const save = useExternalReminder();
  const { time } = event;

  return (
    <PropertyChips label="Reminder">
      <ReminderChip
        value={save.isPending ? (save.variables.reminder ?? undefined) : event.reminder}
        allDay={time.kind === 'all-day'}
        fallback={fallback}
        isDisabled={save.isPending}
        onChange={(reminder) =>
          mutateWithRetry(
            save.mutate,
            {
              id: event.id,
              reminder: reminder ?? null,
              at: time.kind === 'all-day' ? time.startDate : time.start,
            },
            "Couldn't change the reminder",
          )
        }
      />
    </PropertyChips>
  );
};

type HomeEventPartProps = { event: ExternalEvent; when: string | undefined; source: Source };

type HomeEventFactsProps = HomeEventPartProps & { look: CalendarLook };

const HomeEventFacts: FC<HomeEventFactsProps> = ({ event, when, source, look }) => (
  <ul className="planning-links" aria-label="Event details">
    {when && (
      <li>
        <CalendarDays size={16} aria-hidden="true" />
        {when}
      </li>
    )}
    <li className="calendar-detail-source" style={lookStyle(look)}>
      <CalendarItemIcon kind={source === 'google' ? 'google' : 'home'} icon={look.icon} />
      {event.calendar.name} · {source === 'google' ? 'Google' : 'Home Assistant'}
    </li>
    {event.location && (
      <li>
        <MapPin size={16} aria-hidden="true" />
        {event.location}
      </li>
    )}
  </ul>
);

const HomeEventAgent: FC<HomeEventPartProps> = ({ event, when, source }) => {
  const projects = useDashboardPart((dashboard) => dashboard.projects).data ?? [];
  const startNew = useStartNewChat();
  const link = 'link' in event ? event.link : undefined;

  return (
    <div className="item-agent" role="group" aria-label="Agent work">
      <StartChatPicker
        label="Do with an agent"
        trigger="button"
        projects={projects}
        onStart={(project) => startNew(project, undefined, eventPrompt(event, when, source))}
      />
      {link && (
        <Link className="button button-quiet" href={link} target="_blank" rel="noreferrer">
          <ExternalLink size={15} aria-hidden="true" />
          Open in Google Calendar
        </Link>
      )}
    </div>
  );
};

type ExternalEventDetailsProps = {
  event: ExternalEvent;
  source: Source;
  look: CalendarLook;
  timeZone: string;
  /** The owner's default reminder. */
  reminder: Reminder;
  onClose: () => void;
};

/** A Home Assistant or Google event, read-only: its own calendar is where it changes. */
export const ExternalEventDetails: FC<ExternalEventDetailsProps> = ({
  event,
  source,
  look,
  timeZone,
  reminder,
  onClose,
}) => {
  const when = homeWhen(event, timeZone);

  return (
    <ModalOverlay
      className="form-modal-overlay dialog-overlay"
      isOpen
      isDismissable
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal className="form-modal dialog-modal item-modal home-event-modal">
        <Dialog className="form-modal-dialog">
          <header className="form-modal-header">
            <Heading slot="title">{event.title}</Heading>
            <IconButton label="Close" slot="close">
              <X size={18} />
            </IconButton>
          </header>
          <div className="form-modal-body">
            <ExternalReminderChip event={event} fallback={reminder} />
            <HomeEventFacts event={event} when={when} source={source} look={look} />
            {event.description && (
              <SafeRichText
                className="home-event-description"
                text={event.description}
                format={descriptionFormat(source)}
              />
            )}
            <HomeEventAgent event={event} when={when} source={source} />
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};
