import { FRAME_LINK_TITLE_MAX } from '@visor/shared/frame/frame';
import type { FrameEvent, FrameToday } from '@visor/shared/frame/frame';
import { FRAME_COPY } from '@visor/shared/frame/frame-copy';
import { dayNameText, spanText, untilText } from '@visor/shared/frame/frame-format';
import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';

import { setTodoDone } from '../data/details-api';
import { showNotice, useFrame } from '../data/store';
import { useMinute } from '../time/clock';
import { dayKeyText, dueInText } from '../time/format';
import { Glyph } from '../ui/Glyph';
import { Icon } from '../ui/Icon';
import type { IconName } from '../ui/Icon';
import { OwnerIcon } from '../ui/OwnerIcon';
import type { QrCode } from './qr';
import { QrImage } from './QrImage';

import './details.css';

const useLast = <T,>(item: T | undefined) => {
  const [last, setLast] = useState(item);

  if (item !== undefined && item !== last) setLast(item);

  return item ?? last;
};

export const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="modal-fact">
    <span className="modal-label">{label}</span>
    <span className="modal-value">{children}</span>
  </div>
);

const Notes = ({ notes }: { notes: string | undefined }) =>
  notes ? (
    <div className="modal-fact is-notes">
      <span className="modal-label">Notes</span>
      <p className="modal-notes">{notes}</p>
    </div>
  ) : null;

type CardProps = {
  icon: ReactNode;
  tone?: 'accent' | 'warning';
  title: string;
  when: string;
  pill?: { text: string; tone: 'accent' | 'warning' | 'neutral' };
  children: ReactNode;
  footer?: ReactNode;
  centered?: boolean;
  onClose: () => void;
};

const CENTERED = { alignItems: 'center', paddingTop: 0 } as const;

const UNCAPPED = { maxHeight: 'none' } as const;

export const ModalCard = ({
  icon,
  tone,
  title,
  when,
  pill,
  children,
  footer,
  centered,
  onClose,
}: CardProps) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const opened = dialog.current;

    if (!opened) return undefined;

    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (!opened.open) opened.showModal();

    return () => {
      opened.close();
      opener?.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className="scrim item-modal"
      style={centered ? CENTERED : undefined}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <button
        type="button"
        className="modal-outside"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
      />
      <div className="modal-card has-dim" style={centered ? UNCAPPED : undefined}>
        <div className="modal-head">
          <span
            className="modal-icon"
            style={
              tone ? { background: `var(--${tone}-soft)`, color: `var(--${tone})` } : undefined
            }
          >
            {icon}
          </span>
          <div className="modal-titles">
            <h2 id={titleId}>{title}</h2>
            <span>{when}</span>
          </div>
          <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
            <Icon name="close" size={24} />
          </button>
        </div>
        {pill && (
          <div className="modal-pills">
            <span className={`modal-pill is-${pill.tone}`}>
              {pill.tone === 'accent' && <Icon name="clock" size={16} />}
              {pill.text}
            </span>
          </div>
        )}
        <div className="modal-facts">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </dialog>
  );
};

const ICON_SIZE = 26;

const iconOf = (name: IconName) => <Icon name={name} size={ICON_SIZE} />;

const eventPill = (event: FrameEvent, minute: number): CardProps['pill'] => {
  const start = Date.parse(event.start);
  const end = event.end ? Date.parse(event.end) : undefined;

  if (end !== undefined && end <= minute) return { text: 'Ended', tone: 'neutral' };

  if (start <= minute) return event.allDay ? undefined : { text: 'Now', tone: 'accent' };

  return { text: untilText(start - minute).replace(/^in/, 'In'), tone: 'accent' };
};

const EventModal = ({ id, onClose }: { id: string; onClose: () => void }) => {
  const minute = useMinute();
  const event = useLast(useFrame('today')?.events.find((item) => item.id === id));

  if (!event) return null;

  const start = new Date(event.start);
  const day = dayNameText(start, new Date(minute));

  const when = event.allDay
    ? `${day}, all day`
    : `${day}, ${spanText(start, event.end ? new Date(event.end) : undefined)}`;

  return (
    <ModalCard
      icon={iconOf('calendar')}
      title={event.title}
      when={when}
      pill={eventPill(event, minute)}
      onClose={onClose}
    >
      {event.location && <Fact label="Where">{event.location}</Fact>}
      {event.calendar && <Fact label="Calendar">{event.calendar}</Fact>}
      <Notes notes={event.notes} />
    </ModalCard>
  );
};

type TodoLink = NonNullable<FrameToday['todos'][number]['links']>[number];

// Lucide's link and message-square, drawn here rather than in the shared icons the idle page loads.
const LINK_GLYPHS = {
  web: (
    <>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </>
  ),
  chat: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
};

const Links = ({
  links,
  onChat,
}: {
  links: readonly TodoLink[];
  onChat: (key: string) => void;
}) => (
  <div className="modal-fact">
    <span className="modal-label">Links</span>
    <div style={{ flex: 1, minWidth: 0 }}>
      {links.map((link) => {
        const { chat } = link;

        const content = (
          <>
            <Glyph size={20}>{LINK_GLYPHS[link.kind]}</Glyph>
            <span className="row-title">{link.label}</span>
          </>
        );

        return chat ? (
          <button
            key={`chat ${chat}`}
            type="button"
            className="row is-short row-button"
            onClick={() => onChat(chat)}
          >
            {content}
            <span className="row-end">
              <Icon name="forward" size={20} />
            </span>
          </button>
        ) : (
          <div key={`${link.kind} ${link.label}`} className="row is-short">
            {content}
          </div>
        );
      })}
    </div>
  </div>
);

const TodoModal = ({
  id,
  onClose,
  onChat,
}: {
  id: string;
  onClose: () => void;
  onChat: (key: string) => void;
}) => {
  const minute = useMinute();
  const found = useFrame('today')?.todos.find((item) => item.id === id);
  const todo = useLast(found);
  const [marked, setMarked] = useState<boolean>();
  const [busy, setBusy] = useState(false);

  if (!todo) return null;

  const done = marked ?? (found ? found.done : false);
  const due = dueInText(todo.due, todo.overdue, new Date(minute));

  const toggle = () => {
    setBusy(true);
    setMarked(!done);
    void setTodoDone(todo.id, !done).then(
      () => setBusy(false),
      () => {
        setBusy(false);
        setMarked(undefined);
        showNotice(FRAME_COPY.saveFailed(todo.title));
      },
    );
  };

  return (
    <ModalCard
      icon={<OwnerIcon name="list-checks" size={ICON_SIZE} />}
      title={todo.title}
      when={todo.due ? `Due ${dayKeyText(todo.due)}` : 'No due date'}
      pill={
        due && !done
          ? { text: due, tone: todo.overdue ? 'warning' : 'neutral' }
          : done
            ? { text: 'Done', tone: 'accent' }
            : undefined
      }
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className={done ? 'button modal-action' : 'button is-primary modal-action'}
            aria-pressed={done}
            disabled={busy}
            onClick={toggle}
          >
            <Icon name={done ? 'back' : 'check'} size={22} />
            {done ? 'Mark not done' : 'Mark done'}
          </button>
          <button type="button" className="button modal-dismiss" onClick={onClose}>
            Close
          </button>
        </>
      }
    >
      <Fact label="List">Todos</Fact>
      {todo.repeats && <Fact label="Repeats">Comes back once it's done</Fact>}
      {todo.links?.length ? <Links links={todo.links} onChat={onChat} /> : null}
      <Notes notes={todo.notes} />
    </ModalCard>
  );
};

const ADDRESS: CSSProperties = {
  display: '-webkit-box',
  overflow: 'hidden',
  color: 'var(--muted)',
  fontSize: 'max(16px, calc(18px * var(--scale)))',
  lineHeight: 1.4,
  textAlign: 'center',
  overflowWrap: 'anywhere',
  WebkitBoxOrient: 'vertical',
  WebkitLineClamp: 3,
};

const LINK_BODY: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 'calc(14px * var(--scale))',
};

export const LinkCard = ({
  href,
  words,
  code,
  onClose,
}: {
  href: string;
  words: string;
  code: QrCode | undefined;
  onClose: () => void;
}) => {
  const title = words && words !== href ? words : 'Link';

  return (
    <ModalCard
      icon={<Glyph size={ICON_SIZE}>{LINK_GLYPHS.web}</Glyph>}
      title={
        title.length > FRAME_LINK_TITLE_MAX ? `${title.slice(0, FRAME_LINK_TITLE_MAX - 1)}…` : title
      }
      when="The frame has no browser: scan the code with your phone."
      centered
      onClose={onClose}
      footer={
        <button type="button" className="button modal-action" onClick={onClose}>
          Close
        </button>
      }
    >
      <div style={LINK_BODY}>
        {code && <QrImage code={code} />}
        <span style={ADDRESS}>{href}</span>
      </div>
    </ModalCard>
  );
};

export const ItemModal = ({
  detail,
  onClose,
  onChat,
}: {
  detail: { kind: 'event' | 'todo'; id: string };
  onClose: () => void;
  onChat: (key: string) => void;
}) =>
  detail.kind === 'event' ? (
    <EventModal id={detail.id} onClose={onClose} />
  ) : (
    <TodoModal id={detail.id} onClose={onClose} onChat={onChat} />
  );
