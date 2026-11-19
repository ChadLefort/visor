import { fromDate, getLocalTimeZone, toCalendarDate } from '@internationalized/date';
import { useSelector } from '@tanstack/react-form';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { CalendarEvent } from '@visor/shared/calendar';
import { MAX_LINKS } from '@visor/shared/links';
import { type Todo, todoSeries } from '@visor/shared/todo-list';
import { JiraIcon } from '@visor/ui/BrandIcons';
import { toast } from '@visor/ui/toast';
import { CalendarDays } from 'lucide-react';
import type { FC } from 'react';

import { CALENDAR_KEY, linkEventTodo, useTodoCalendarEvents } from '@/web/calendar/hooks';
import { useDashboardPart } from '@/web/data/dashboard';
import { LinkPicker } from '@/web/link-picker/LinkPicker';
import { linkedId } from '@/web/link-picker/offer';
import type { LinkChoice } from '@/web/link-picker/useLinkSearch';
import { conversationChip, webLinkChip, webLinks } from '@/web/planning/link-chip-data';
import { type LinkChip, LinkChips } from '@/web/planning/LinkChips';

import { projectName } from './todo-start';
import type { TodoDraftProps } from './TodoEditorFields';
import { TodoProjectIcon } from './TodoProject';

type TodoLinksProps = TodoDraftProps & {
  todo?: Todo;
  onOpen?: (key: string) => void;
};

// Each kind's chip names its kind, so a ticket key and a chat key can't be taken for each other.
const kindOf = (id: string) => {
  const colon = id.indexOf(':');

  return { kind: id.slice(0, colon), value: id.slice(colon + 1) };
};

const eventDay = (event: CalendarEvent) =>
  event.time.kind === 'all-day'
    ? event.time.startDate
    : toCalendarDate(fromDate(new Date(event.time.start), getLocalTimeZone())).toString();

/** Links an event to the todo, or takes it off, on the event, which is where it's kept. */
const useEventLink = (todo: Todo | undefined) => {
  const client = useQueryClient();

  return (id: string, set: boolean) => {
    if (!todo) return;

    void linkEventTodo(id, todoSeries(todo), set)
      .catch((error: unknown) =>
        toast.error(set ? "Couldn't link the event" : "Couldn't remove the event", { error }),
      )
      .finally(() => client.invalidateQueries({ queryKey: CALENDAR_KEY }));
  };
};

const useLinkChips = ({ draft, todo, onOpen }: TodoLinksProps) => {
  const navigate = useNavigate();
  const projects = useDashboardPart((dashboard) => dashboard.projects).data ?? [];
  const events = useTodoCalendarEvents(todo?.id ?? '').data ?? [];
  const values = useSelector(draft.form.store, (state) => state.values);
  const keys = values.conversationKeys ?? [];
  const urls = webLinks(values.urlsText);
  const tagged = (kind: string, chip: LinkChip) => ({ ...chip, id: `${kind}:${chip.id}` });
  const ticket = values.ticket;

  const chips: LinkChip[] = [
    ...(ticket
      ? [
          {
            id: `ticket:${ticket}`,
            label: ticket,
            icon: <JiraIcon size={14} />,
            onOpen: () => void navigate({ to: '/jira/$key', params: { key: ticket } }),
          },
        ]
      : []),
    ...(values.project
      ? [
          {
            id: `project:${values.project}`,
            label: projectName(values.project, projects),
            icon: (
              <TodoProjectIcon project={projects.find((item) => item.path === values.project)} />
            ),
          },
        ]
      : []),
    ...(todo ? events : []).map((event) => ({
      id: `event:${event.id}`,
      label: event.title,
      icon: <CalendarDays size={14} aria-hidden="true" />,
      onOpen: () =>
        void navigate({ to: '/calendar', search: { event: event.id, date: eventDay(event) } }),
    })),
    ...keys.map((key) => tagged('chat', conversationChip(key, draft.conversations, onOpen))),
    ...urls.map((url) => tagged('url', webLinkChip(url))),
  ];

  return { chips, values, keys, urls, events };
};

/**
 * Everything the todo links, as chips to open or remove, and the Link menu that adds more: one
 * ticket and one project, which say what Start runs and which a new pick replaces, events, chats
 * and web links. Events are kept on the event, so they change at once; the rest saves with the
 * todo.
 */
export const TodoLinks: FC<TodoLinksProps> = (props) => {
  const { draft, todo } = props;
  const { form, disabled, conversations } = draft;
  const { chips, keys, urls, values, events } = useLinkChips(props);
  const linkEvent = useEventLink(todo);

  const remove = (id: string) => {
    const { kind, value } = kindOf(id);

    if (kind === 'ticket') form.setFieldValue('ticket', undefined);
    else if (kind === 'project') form.setFieldValue('project', undefined);
    else if (kind === 'event') linkEvent(value, false);
    else if (kind === 'chat')
      form.setFieldValue(
        'conversationKeys',
        keys.filter((key) => key !== value),
      );
    else form.setFieldValue('urlsText', urls.filter((url) => url !== value).join('\n'));
  };

  const link = (choice: LinkChoice) => {
    if (choice.kind === 'ticket') form.setFieldValue('ticket', choice.key);
    else if (choice.kind === 'project') form.setFieldValue('project', choice.path);
    else if (choice.kind === 'event') linkEvent(choice.item.id, true);
    else if (choice.kind === 'chat') form.setFieldValue('conversationKeys', [...keys, choice.key]);
    else if (choice.kind === 'url')
      form.setFieldValue('urlsText', [...urls, choice.url].join('\n'));
  };

  return (
    <div className="item-links">
      <LinkChips
        label="Linked to this todo"
        links={chips}
        disabled={disabled}
        onRemove={remove}
        picker={
          <LinkPicker
            className="filter-chip"
            placement="bottom start"
            offer={{
              work: true,
              pulls: false,
              events: Boolean(todo),
              projects: true,
              web: true,
              chats: conversations,
            }}
            linked={{
              ticket: values.ticket ? [values.ticket] : [],
              project: values.project ? [values.project] : [],
              event: events.map((event) => event.id),
              chat: keys,
              url: urls,
            }}
            single={['ticket', 'project']}
            full={keys.length >= MAX_LINKS ? ['chat'] : []}
            isDisabled={disabled}
            onLink={link}
            onUnlink={(choice) => remove(linkedId(choice))}
          />
        }
      />
    </div>
  );
};
