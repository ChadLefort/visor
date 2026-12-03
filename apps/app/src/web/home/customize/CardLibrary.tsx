import { Link } from '@tanstack/react-router';
import { HOME_CARD_KINDS } from '@visor/shared/home/home-cards';
import type { HomeCardKind } from '@visor/shared/home/home-cards';
import { Plus } from 'lucide-react';
import type { FC } from 'react';
import { Button, GridList, GridListItem, useDragAndDrop } from 'react-aria-components';

import { HOME_CARD_INFO } from '~/web/home/home-card-kinds';

import type { MissingSource } from './card-sources';
import { HOME_CARD_DRAG } from './home-edit';

type CardLibraryProps = {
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

export const CardLibrary: FC<CardLibraryProps> = ({ missing, onAdd, phone = false }) => {
  const ready = KINDS.filter(({ id }) => !missing(id));

  const unavailable = KINDS.flatMap(({ id, title }) => {
    const source = missing(id);

    return source ? [{ id, title, source }] : [];
  });

  const { dragAndDropHooks } = useDragAndDrop({
    getItems: (keys) =>
      [...keys].map((key) => ({ [HOME_CARD_DRAG]: String(key), 'text/plain': String(key) })),
    getAllowedDropOperations: () => ['copy'],
  });

  return (
    <>
      <GridList
        className="se-kinds"
        aria-label="Cards to add"
        items={ready}
        onAction={(key) => {
          const kind = ready.find(({ id }) => id === key)?.id;

          if (kind) onAdd(kind);
        }}
        {...(phone ? {} : { dragAndDropHooks })}
      >
        {({ id, title, hint, icon: Icon }) => (
          <GridListItem id={id} textValue={title} className="se-kind se-device">
            {phone ? (
              <span className="se-kind-icon">
                <Icon size={16} aria-hidden="true" />
              </span>
            ) : (
              <Button slot="drag" className="se-kind-icon" aria-label={`Drag ${title}`}>
                <Icon size={16} aria-hidden="true" />
              </Button>
            )}
            <span className="se-device-text">
              {title}
              <small>{hint}</small>
            </span>
            <Plus size={16} aria-label="Add" />
          </GridListItem>
        )}
      </GridList>
      {unavailable.length > 0 && <Unavailable kinds={unavailable} />}
      {phone ? (
        <p className="se-note">Tap one to add it at the first free spot.</p>
      ) : (
        <>
          <p className="se-note se-foot se-hint-keys">
            Drag one onto Home, or press Enter to put it in the first free spot.
          </p>
          <p className="se-note se-foot se-hint-touch">Tap one to put it in the first free spot.</p>
        </>
      )}
    </>
  );
};
