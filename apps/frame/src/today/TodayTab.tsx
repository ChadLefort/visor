import type { FrameToday } from '@visor/shared/frame/frame';
import { eventsVariant } from '@visor/shared/frame/frame-cards';
import type { CardSize } from '@visor/shared/frame/frame-cards';
import { FRAME_COPY } from '@visor/shared/frame/frame-copy';
import {
  dayNameText,
  lastedText,
  spanText,
  timeText,
  untilText,
} from '@visor/shared/frame/frame-format';
import type { FrameIconName } from '@visor/shared/frame/frame-icons';
import { useId, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent, PointerEvent, ReactNode } from 'react';

import type { TodayDetailKind, View } from '../active/view';
import { doNeed, setTodoDone } from '../data/details-api';
import { showNotice, useFrame } from '../data/store';
import { useMinute } from '../time/clock';
import { Glyph } from '../ui/Glyph';
import { Icon } from '../ui/Icon';
import type { IconName } from '../ui/Icon';
import { OwnerIcon } from '../ui/OwnerIcon';
import { startsSoon, todaysEvents } from './agenda';
import { dayLine, hitDayLine, nextUp } from './day-line';
import { dueLineText } from './due-line';
import { InstanceBadge } from './InstanceBadge';

import './today.css';
import './details.css';

type Need = FrameToday['needs'][number];

type Todo = FrameToday['todos'][number];

export type CardOpens = { tab: string; onView: (view: View) => void };

const open = ({ tab, onView }: CardOpens, kind: TodayDetailKind, id: string) =>
  onView({ tab, today: { kind, id } });

const NeedText = ({ need }: { need: Need }) => (
  <>
    <span className="need-title">{need.title}</span>
    {(need.ref || need.detail) && (
      <span className="need-meta">
        {need.instance && <InstanceBadge instance={need.instance} small />}
        {need.ref && <span className="mono">{need.ref}</span>}
        {need.detail && <span>{need.detail}</span>}
      </span>
    )}
  </>
);

const NeedCard = ({ need, opens }: { need: Need; opens: CardOpens | undefined }) => {
  const [busy, setBusy] = useState<string>();

  const act = async (action: string) => {
    setBusy(action);

    const sent = await doNeed(need.id, action).then(
      () => true,
      () => false,
    );

    setBusy(undefined);

    if (!sent) showNotice(FRAME_COPY.sendFailed(need.title));
  };

  const text = <NeedText need={need} />;

  const { chat } = need;

  return (
    <article className="need">
      {chat && opens ? (
        <button
          type="button"
          className="need-text row-button"
          onClick={() => open(opens, 'chat', chat)}
        >
          {text}
        </button>
      ) : (
        <div className="need-text">{text}</div>
      )}
      {need.actions.length > 0 && (
        <div className="need-actions">
          {need.actions.map((action) => (
            <button
              key={action.id}
              type="button"
              className={action.primary ? 'button is-primary' : 'button'}
              disabled={busy !== undefined}
              onClick={() => void act(action.id)}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </article>
  );
};

// The empty states' marks, drawn here rather than in the shared icons, which the idle page loads first.
const MARKS = {
  calendarCheck: (
    <>
      <path d="M8 2v4" />
      <path d="M16 2v4" />
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M3 10h18" />
      <path d="m9 16 2 2 4-4" />
    </>
  ),
  listChecks: (
    <>
      <path d="m3 17 2 2 4-4" />
      <path d="m3 7 2 2 4-4" />
      <path d="M13 6h8" />
      <path d="M13 12h8" />
      <path d="M13 18h8" />
    </>
  ),
  shieldCheck: (
    <>
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
};

const TodayEmpty = ({
  icon,
  title,
  detail,
}: {
  icon: keyof typeof MARKS;
  title: string;
  detail: string;
}) => (
  <div className="today-empty">
    <span className="today-empty-mark" aria-hidden="true">
      <Glyph size={28}>{MARKS[icon]}</Glyph>
    </span>
    <strong>{title}</strong>
    <span>{detail}</span>
  </div>
);

export type CardLabel = { title?: string; icon?: FrameIconName };

export const CardTitle = ({
  id,
  label,
  icon,
  children,
}: {
  id: string;
  label: CardLabel;
  icon?: IconName;
  children: string;
}) => (
  <h2 id={id} className="card-title">
    {label.icon ? (
      <OwnerIcon name={label.icon} size={18} />
    ) : (
      icon && <Icon name={icon} size={18} />
    )}
    {label.title ?? children}
  </h2>
);

export const NeedsSection = ({ opens, ...label }: CardLabel & { opens?: CardOpens }) => {
  const today = useFrame('today');
  const needs = today?.needs ?? [];
  const id = useId();

  return (
    <section className="card needs" aria-labelledby={id}>
      <h2 id={id} className="card-title">
        {label.icon && <OwnerIcon name={label.icon} size={18} />}
        {label.title ?? 'Needs you'}
        {today && today.needsCount > 0 && <span className="count">{today.needsCount}</span>}
      </h2>
      {needs.length ? (
        <div className="card-scroll">
          {needs.map((need) => (
            <NeedCard key={need.id} need={need} opens={opens} />
          ))}
        </div>
      ) : (
        <TodayEmpty
          icon="shieldCheck"
          title={FRAME_COPY.allClear}
          detail={FRAME_COPY.nothingNeedsYou}
        />
      )}
    </section>
  );
};

type DayLine = ReturnType<typeof dayLine>;

const DAY_LINE_SLOP = 10;

const useDayLineTap = (blocks: DayLine['blocks'], onOpen: ((id: string) => void) | undefined) => {
  const [pressed, setPressed] = useState<string>();
  const down = useRef<{ id: string; x: number; y: number } | undefined>(undefined);
  const pending = useRef<string | null | undefined>(undefined);

  const hit = (event: MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();

    return hitDayLine(blocks, event.clientX - box.left, event.clientY - box.top, box.width);
  };

  const clear = () => {
    down.current = undefined;
    setPressed(undefined);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    pending.current = undefined;

    if (!onOpen || event.button > 0) return;

    const target = hit(event);

    if (!target) return;

    down.current = { id: target, x: event.clientX, y: event.clientY };
    setPressed(target);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = down.current;

    if (!start) return;

    if (
      Math.abs(event.clientX - start.x) > DAY_LINE_SLOP ||
      Math.abs(event.clientY - start.y) > DAY_LINE_SLOP ||
      hit(event) !== start.id
    ) {
      clear();
    }
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = down.current;

    clear();
    pending.current = start && hit(event) === start.id ? start.id : null;
  };

  const onPointerCancel = () => {
    clear();
    pending.current = undefined;
  };

  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = pending.current;

    pending.current = undefined;

    if (!onOpen || target === null) return;

    const id = target ?? hit(event);

    if (id) onOpen(id);
  };

  return {
    pressed,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onClick },
  };
};

const DayLineBar = ({
  line,
  label,
  onOpen,
}: {
  line: DayLine;
  label: string;
  onOpen?: (id: string) => void;
}) => {
  const { pressed, handlers } = useDayLineTap(line.blocks, onOpen);

  return (
    <div
      className={onOpen ? 'day-line is-interactive' : 'day-line'}
      role="img"
      aria-label={label}
      {...handlers}
    >
      <div className="day-track">
        {line.nights.map((night) => (
          <span
            key={night.left}
            className="day-night"
            style={{ left: `${night.left}%`, width: `${night.width}%` }}
          />
        ))}
      </div>
      {line.blocks.map((block) => (
        <span
          key={block.id}
          className={pressed === block.id ? 'day-block is-pressed' : 'day-block'}
          data-event={block.id}
          style={{ left: `${block.left}%`, width: `${block.width}%` }}
        >
          {block.width >= 4 ? block.title : ''}
        </span>
      ))}
      {line.dusk !== undefined && (
        <span className="day-dusk" style={{ left: `${line.dusk}%` }}>
          <Icon name="moon" size={16} />
        </span>
      )}
      <span className="day-now" style={{ left: `${line.now}%` }} />
      {line.hours.map((hour) => (
        <span key={hour.text} className="day-hour" style={{ left: `${hour.left}%` }}>
          {hour.text}
        </span>
      ))}
    </div>
  );
};

const Opener = ({
  className,
  onOpen,
  children,
}: {
  className: string;
  onOpen: (() => void) | undefined;
  children: ReactNode;
}) =>
  onOpen ? (
    <button type="button" className={className} onClick={onOpen}>
      {children}
    </button>
  ) : (
    <div className={className}>{children}</div>
  );

type Upcoming = ReturnType<typeof nextUp>;

const NextBody = ({
  next,
  then,
  allDay,
  opens,
}: Omit<Upcoming, 'next'> & {
  next: NonNullable<Upcoming['next']>;
  opens: CardOpens | undefined;
}) => (
  <div className="next-body">
    <Opener className="next-event" onOpen={opens && (() => open(opens, 'event', next.id))}>
      <span className="next-title">{next.title}</span>
      <span className="next-when">
        {[spanText(new Date(next.start), next.end ? new Date(next.end) : undefined), next.calendar]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </Opener>
    {then ? (
      <Opener className="next-then" onOpen={opens && (() => open(opens, 'event', then.id))}>
        <span className="muted">Then</span> {then.title}{' '}
        <span className="muted">at {spanText(new Date(then.start), undefined)}</span>
      </Opener>
    ) : (
      allDay.length > 0 && (
        <span className="next-then">
          <span className="muted">All day</span> {allDay.map((event) => event.title).join(', ')}
        </span>
      )
    )}
  </div>
);

export const NextUp = ({
  opens,
  label,
  className = 'card events next-up',
  style,
}: {
  opens?: CardOpens;
  label: CardLabel;
  className?: string;
  style?: CSSProperties;
}) => {
  const id = useId();
  const minute = useMinute();
  const events = useFrame('today')?.events ?? [];
  const weather = useFrame('weather');
  const { next, then, allDay } = nextUp(events, minute);
  const line = dayLine(events, minute, weather?.sunrise, weather?.sunset);
  const start = next && Date.parse(next.start);

  const said = [
    ...line.blocks.map((block) => block.title),
    weather?.sunset && `sunset at ${spanText(new Date(weather.sunset), undefined)}`,
  ].filter(Boolean);

  if (!opens && !next) return null;

  return (
    <section className={className} style={style} aria-labelledby={id}>
      <div className="next-head">
        <CardTitle id={id} label={label} icon="calendar">
          {next ? 'Next up' : 'Today'}
        </CardTitle>
        {next && start !== undefined && (
          <span className="next-pill">
            <Icon name="clock" size={16} />
            {start > minute ? `In ${lastedText(start - minute)}` : 'On now'}
          </span>
        )}
      </div>
      {next ? (
        <NextBody next={next} then={then} allDay={allDay} opens={opens} />
      ) : (
        <TodayEmpty
          icon="calendarCheck"
          title="Free for the rest of today"
          detail="Nothing else on your calendar."
        />
      )}
      <DayLineBar
        line={line}
        label={`The rest of today${said.length ? `: ${said.join(', ')}` : ', nothing on'}`}
        onOpen={opens && ((eventId) => open(opens, 'event', eventId))}
      />
    </section>
  );
};

export const CalendarSection = ({ size, ...label }: CardLabel & { size?: CardSize }) => {
  const id = useId();
  const compact = size && (size.w < 5 || size.h < 4);

  return (
    <section className="card" aria-labelledby={id}>
      <CardTitle id={id} label={label} icon="calendar">
        Calendar
      </CardTitle>
      {compact ? (
        <div className="today-empty">
          <span>Android app only.</span>
        </div>
      ) : (
        <TodayEmpty
          icon="calendarCheck"
          title="Calendar"
          detail="Open this tab in the Android frame app."
        />
      )}
    </section>
  );
};

export const EventsSection = ({
  opens,
  size,
  ...label
}: CardLabel & { opens: CardOpens; size?: CardSize }) =>
  size && eventsVariant(size) === 'next' ? (
    <NextUp opens={opens} label={label} />
  ) : (
    <EventList opens={opens} label={label} />
  );

const EventList = ({ opens, label }: { opens: CardOpens; label: CardLabel }) => {
  const id = useId();
  const minute = useMinute();
  const events = useFrame('today')?.events ?? [];
  const now = new Date(minute);
  const upcoming = todaysEvents(events, minute);

  return (
    <section className="card events" aria-labelledby={id}>
      <CardTitle id={id} label={label} icon="calendar">
        Today
      </CardTitle>
      {upcoming.length ? (
        <div className="card-scroll">
          {upcoming.map((event) => (
            <button
              key={event.id}
              type="button"
              className="row row-button"
              onClick={() => open(opens, 'event', event.id)}
            >
              <span className="row-time mono">
                {event.allDay ? 'All day' : timeText(new Date(event.start), now)}
              </span>
              <span className="row-title">{event.title}</span>
              {startsSoon(event, minute) && (
                <span className="row-end">{untilText(Date.parse(event.start) - minute)}</span>
              )}
            </button>
          ))}
        </div>
      ) : (
        <TodayEmpty
          icon="calendarCheck"
          title="Free for the rest of today"
          detail="Nothing else on your calendar."
        />
      )}
    </section>
  );
};

type Work = FrameToday['working'][number];

const HOUR = 3_600_000;

const nextRun = (next: string | undefined, minute: number, today: boolean) => {
  if (!next) return undefined;

  const at = Date.parse(next);

  if (at > minute && at - minute < HOUR) {
    return { text: `In ${lastedText(at - minute)}`, soon: true };
  }

  return {
    text: today ? timeText(new Date(at), new Date(minute)) : spanText(new Date(at), undefined),
    soon: false,
  };
};

const WorkRow = ({
  work,
  minute,
  today,
  opens,
}: {
  work: Work;
  minute: number;
  today: boolean;
  opens: CardOpens;
}) => {
  const when = work.running ? undefined : nextRun(work.next, minute, today);

  const content = (
    <>
      {work.running ? (
        <span className="dot is-accent" />
      ) : (
        <span className={when?.soon ? 'work-icon is-soon' : 'work-icon'}>
          <Icon name="clock" size={20} />
        </span>
      )}
      {work.ref && <span className="mono row-ref">{work.ref}</span>}
      <span className="row-title">{work.stage ?? work.title}</span>
      <span className={when?.soon ? 'row-end is-soon' : 'row-end'}>
        {work.running && work.instance && <InstanceBadge instance={work.instance} small />}
        {work.running ? work.detail : when?.text}
      </span>
    </>
  );

  const { chat } = work;

  return chat ? (
    <button
      type="button"
      className="row is-short row-button"
      onClick={() => open(opens, 'chat', chat)}
    >
      {content}
    </button>
  ) : (
    <div className="row is-short">{content}</div>
  );
};

const byDay = (working: readonly Work[], minute: number) => {
  const now = new Date(minute);
  const days = new Map<string, Work[]>();

  for (const work of working) {
    const day = work.running || !work.next ? 'Today' : dayNameText(new Date(work.next), now);

    days.set(day, [...(days.get(day) ?? []), work]);
  }

  return [...days].sort(([a], [b]) => (a === 'Today' ? -1 : b === 'Today' ? 1 : 0));
};

export const WorkingSection = ({ opens, ...label }: CardLabel & { opens: CardOpens }) => {
  const id = useId();
  const minute = useMinute();
  const working = useFrame('today')?.working ?? [];

  if (!working.length) return null;

  return (
    <section className="card working" aria-labelledby={id}>
      <CardTitle id={id} label={label}>
        Working
      </CardTitle>
      <div className="card-scroll">
        {byDay(working, minute).map(([day, works]) => (
          <div key={day} className="work-day">
            {day !== 'Today' && <h3 className="work-day-name">{day}</h3>}
            {works.map((work) => (
              <WorkRow
                key={work.id}
                work={work}
                minute={minute}
                today={day === 'Today'}
                opens={opens}
              />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
};

const TodoRow = ({ todo, minute, opens }: { todo: Todo; minute: number; opens: CardOpens }) => {
  const [pending, setPending] = useState<{ done: boolean; from: boolean }>();
  const done = pending && pending.from === todo.done ? pending.done : todo.done;
  const due = dueLineText(todo.due, todo.overdue, new Date(minute));

  const toggle = async () => {
    setPending({ done: !done, from: todo.done });

    try {
      await setTodoDone(todo.id, !done);
    } catch {
      setPending(undefined);
      showNotice(FRAME_COPY.saveFailed(todo.title));
    }
  };

  return (
    <div className={done ? 'todo is-done' : 'todo'}>
      <label className="todo-check">
        <input
          type="checkbox"
          aria-label={`Done: ${todo.title}`}
          checked={done}
          onChange={() => void toggle()}
        />
      </label>
      <button type="button" className="todo-open" onClick={() => open(opens, 'todo', todo.id)}>
        <span className="todo-text">
          <span className="todo-title">{todo.title}</span>
          {due && !done && (
            <span className={todo.overdue ? 'todo-due is-warning' : 'todo-due'}>{due}</span>
          )}
        </span>
      </button>
    </div>
  );
};

export const TodosSection = ({ opens, ...label }: CardLabel & { opens: CardOpens }) => {
  const id = useId();
  const minute = useMinute();
  const todos = useFrame('today')?.todos ?? [];

  return (
    <section className="card todos" aria-labelledby={id}>
      <CardTitle id={id} label={label} icon="check">
        Todos
      </CardTitle>
      {todos.length ? (
        <div className="card-scroll">
          {todos.map((todo) => (
            <TodoRow key={todo.id} todo={todo} minute={minute} opens={opens} />
          ))}
        </div>
      ) : (
        <TodayEmpty
          icon="listChecks"
          title="Nothing to do"
          detail="Ask Visor to add one when something comes up."
        />
      )}
    </section>
  );
};
