import { Link } from '@tanstack/react-router';
import { HOME_CARD_KINDS } from '@visor/shared/home/home-cards';
import type { HomeCardKind } from '@visor/shared/home/home-cards';
import type { FC } from 'react';

import { HOME_CARD_INFO } from '~/web/home/home-card-kinds';
import { CardLibrary } from '~/web/layout-editor/CardLibrary';

import type { MissingSource } from './card-sources';
import { HOME_CARD_DRAG } from './home-edit';

type HomeCardLibraryProps = {
  missing: (kind: HomeCardKind) => MissingSource | undefined;
  onAdd: (kind: HomeCardKind) => void;
  phone?: boolean;
};

const KINDS = HOME_CARD_KINDS.map((kind) => ({ id: kind, ...HOME_CARD_INFO[kind] }));

const Unavailable: FC<{ kinds: { id: HomeCardKind; title: string; source: MissingSource }[] }> = ({
  kinds,
}) => (
  <ul className="hb-unavailable">
    {kinds.map(({ id, title, source }) => (
      <li key={id}>
        <strong>{title}</strong>
        <span>
          Needs {source}. Connect it under <Link to="/bot/connectors">Bot, Connectors</Link>.
        </span>
      </li>
    ))}
  </ul>
);

export const HomeCardLibrary: FC<HomeCardLibraryProps> = ({ missing, onAdd, phone = false }) => {
  const ready = KINDS.filter(({ id }) => !missing(id));

  const unavailable = KINDS.flatMap(({ id, title }) => {
    const source = missing(id);

    return source ? [{ id, title, source }] : [];
  });

  return (
    <CardLibrary
      cards={ready.map(({ id, title, hint, icon: Icon }) => ({
        id,
        title,
        hint,
        icon: <Icon size={16} aria-hidden="true" />,
      }))}
      dragType={HOME_CARD_DRAG}
      target="Home"
      phone={phone}
      onAdd={onAdd}
    >
      {unavailable.length > 0 && <Unavailable kinds={unavailable} />}
    </CardLibrary>
  );
};
