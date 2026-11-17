import { Link } from '@tanstack/react-router';
import type { Ticket } from '@visor/shared/types';
import { ITEM_PATHS } from '@visor/shared/web-shell';
import type { LucideIcon } from 'lucide-react';
import { type FC, type ReactNode, type Ref, use, useId } from 'react';

import { HomeCardWidth } from './home-card-width';

type HomeCardProps = {
  title: string;
  icon: LucideIcon;
  link?: ReactNode;
  /** Still waiting on what it lists, so it holds bones rather than saying there's nothing. */
  busy?: boolean;
  /** A skeleton's card as tall as the card was last time, where the cards stack on a phone. */
  height?: { blockSize: number };
  children: ReactNode;
};

export const HomeCard: FC<HomeCardProps> = ({
  title,
  icon: Icon,
  link,
  busy,
  height,
  children,
}) => {
  const id = useId();
  const width = use(HomeCardWidth);

  return (
    <section
      className="card home-card"
      data-width={width}
      aria-labelledby={id}
      aria-busy={busy || undefined}
      style={height}
    >
      <div className="home-card-header">
        <h2 id={id}>
          <Icon size={16} aria-hidden="true" />
          {title}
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
  >
    {children}
  </Link>
);

type HomeEmptyProps = {
  icon: LucideIcon;
  title: string;
  detail: string;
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
