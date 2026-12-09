import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, GridList, GridListItem, useDragAndDrop } from 'react-aria-components';

type LibraryCard<K extends string> = { id: K; title: string; hint: string; icon: ReactNode };

type CardLibraryProps<K extends string> = {
  cards: readonly LibraryCard<K>[];
  dragType: string;
  target: string;
  onAdd: (id: K) => void;
  phone?: boolean;
  children?: ReactNode;
};

export const CardLibrary = <K extends string>({
  cards,
  dragType,
  target,
  onAdd,
  phone = false,
  children,
}: CardLibraryProps<K>) => {
  const { dragAndDropHooks } = useDragAndDrop({
    getItems: (keys) =>
      [...keys].map((key) => ({ [dragType]: String(key), 'text/plain': String(key) })),
    getAllowedDropOperations: () => ['copy'],
  });

  return (
    <>
      <GridList
        className="se-kinds"
        aria-label="Cards to add"
        items={cards}
        onAction={(key) => {
          const card = cards.find(({ id }) => id === key);

          if (card) onAdd(card.id);
        }}
        {...(phone ? {} : { dragAndDropHooks })}
      >
        {({ id, title, hint, icon }) => (
          <GridListItem id={id} textValue={title} className="se-kind se-device">
            {phone ? (
              <span className="se-kind-icon">{icon}</span>
            ) : (
              <Button slot="drag" className="se-kind-icon" aria-label={`Drag ${title}`}>
                {icon}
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
      {children}
      {phone ? (
        <p className="se-note">Tap one to add it at the first free spot.</p>
      ) : (
        <>
          <p className="se-note se-foot se-hint-keys">
            Drag one onto {target}, or press Enter to put it in the first free spot.
          </p>
          <p className="se-note se-foot se-hint-touch">Tap one to put it in the first free spot.</p>
        </>
      )}
    </>
  );
};
