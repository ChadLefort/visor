import { HOME_CARD_KINDS } from '@visor/shared/home/home-cards';
import type { HomeCardKind } from '@visor/shared/home/home-cards';
import { CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';
import type { FC } from 'react';

import { ConnectorSettingsLink } from '~/web/connectors/ConnectorSettingsLink';
import type { LinkedConnector } from '~/web/connectors/ConnectorSettingsLink';
import { HOME_CARD_INFO } from '~/web/home/home-card-kinds';
import { CardLibrary } from '~/web/layout-editor/CardLibrary';

import { HOME_CARD_DRAG } from './home-edit';

type HomeCardLibraryProps = {
  missing: (kind: HomeCardKind) => LinkedConnector | undefined;
  onAdd: (kind: HomeCardKind) => void;
  phone?: boolean;
};

const KINDS = HOME_CARD_KINDS.map((kind) => ({ id: kind, ...HOME_CARD_INFO[kind] }));

const Unavailable: FC<{
  kinds: { id: HomeCardKind; title: string; source: LinkedConnector }[];
}> = ({ kinds }) => (
  <ul className="hb-unavailable">
    {kinds.map(({ id, title, source }) => (
      <li key={id}>
        <strong>{title}</strong>
        <span>
          Needs {CONNECTOR_WORDS[source].name}. Connect it under{' '}
          <ConnectorSettingsLink connector={source} />.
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
