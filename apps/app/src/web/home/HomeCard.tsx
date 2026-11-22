import { Link } from '@tanstack/react-router';
import type { Ticket } from '@visor/shared/types';
import { ITEM_PATHS } from '@visor/shared/web-shell';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import type { LucideIcon } from 'lucide-react';
import { type FC, type ReactNode, type Ref, useId, useState } from 'react';

import { useRememberedHeights, useRememberHeights } from '@/web/shared/remembered-heights';

import { cardHeight, useHomeCardSize } from './home-card-size';

type HomeCardProps = {
  title: string;
  icon: LucideIcon;
  link?: ReactNode;
  /** Still waiting on what it lists, so it holds bones rather than saying there's nothing. */
  busy?: boolean;
  /** A reading rather than a list: one row tall, it names itself only to screen readers. */
  reading?: boolean;
  children: ReactNode;
};

export const HomeCard: FC<HomeCardProps> = ({
  title,
  icon: Icon,
  link,
  busy,
  reading,
  children,
}) => {
  const id = useId();
  const size = useHomeCardSize();
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [remembered] = useRememberedHeights(size.remember ?? '') ?? [];

  useRememberHeights(size.remember ?? '', size.remember && !busy ? element : null, { whole: true });

  const rows = cardHeight(size);

  // On the grid it's as tall as its rows; stacked, as tall as what it shows, up to its rows, and
  // while it waits on what it lists, as tall as it was last time, so the cards under it stay put.
  // Marked a pane, so its list is part of it rather than a pane of its own, and Ctrl+J and Ctrl+K
  // go on to the card above or below rather than to this card's header.
  return (
    <section
      ref={setElement}
      {...{ [VIM.pane]: true }}
      className="card home-card"
      data-rows={size.h > 1 ? undefined : 1}
      data-reading={reading || undefined}
      aria-labelledby={id}
      aria-busy={busy || undefined}
      inert={size.inert}
      style={{
        gridArea: size.area,
        blockSize: size.stacked ? (busy ? remembered : undefined) : rows,
        maxBlockSize: size.stacked ? rows : undefined,
      }}
    >
      <div className="home-card-header">
        <h2 id={id}>
          <Icon size={16} aria-hidden="true" />
          <span className="home-card-title">{title}</span>
        </h2>
        {link}
      </div>
      {children}
    </section>
  );
};

type ConversationLinkProps = {
  item: Ticket;
  /** Where it opens, as the sidebar opens it (`chatView`). */
  view: keyof typeof ITEM_PATHS;
  children: ReactNode;
};

export const ConversationLink: FC<ConversationLinkProps> = ({ item, view, children }) => (
  <Link
    to={ITEM_PATHS[view]}
    params={{ key: item.key }}
    className="home-row"
    data-status={item.status}
    {...{ [VIM.item]: true }}
  >
    {children}
  </Link>
);

type HomeEmptyProps = {
  icon: LucideIcon;
  title: string;
  detail: ReactNode;
  /** For a card that sends focus here once its last row goes. */
  ref?: Ref<HTMLDivElement>;
};

/** A card with nothing to list: its mark, a word and a line, centred where its rows would be. */
export const HomeEmpty: FC<HomeEmptyProps> = ({ icon: Icon, title, detail, ref }) => (
  <div ref={ref} className="home-empty-state" tabIndex={ref ? -1 : undefined}>
    <span className="home-empty-state-mark" aria-hidden="true">
      <Icon size={26} />
    </span>
    <strong>{title}</strong>
    <span>{detail}</span>
  </div>
);
