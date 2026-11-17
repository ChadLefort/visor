import { Link } from '@tanstack/react-router';
import { HOME_CARD_KINDS, type HomeCardKind } from '@visor/shared/home-cards';
import { Plus } from 'lucide-react';
import type { FC } from 'react';
import { GridList, GridListItem, useDragAndDrop } from 'react-aria-components';

import { HOME_CARD_INFO } from '@/web/home/home-card-kinds';

import type { MissingSource } from './card-sources';
import { HOME_CARD_DRAG } from './home-edit';

type CardLibraryProps = {
  /** What a kind's card reads that isn't set up, if anything. */
  missing: (kind: HomeCardKind) => MissingSource | undefined;
  /** Adds a card of a kind in the first free spot. */
  onAdd: (kind: HomeCardKind) => void;
  /** On a phone, which adds with a tap and drags nothing. */
  phone?: boolean;
};

const KINDS = HOME_CARD_KINDS.map((kind) => ({ id: kind, ...HOME_CARD_INFO[kind] }));

// A kind whose source isn't set up: its name, what it needs, and where to set that up.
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

/**
 * Every kind of card Home can show. Drag one onto Home, or press it to put it in the first free
 * spot; a kind may show more than once. Kinds whose data isn't set up say what they need instead.
 */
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
            <span className="se-kind-icon">
              <Icon size={16} aria-hidden="true" />
            </span>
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
