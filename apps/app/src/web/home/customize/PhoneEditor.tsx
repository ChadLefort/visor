import { BottomSheet } from '@visor/ui/bottom-sheet/BottomSheet';
import { type FC, useId, useState } from 'react';
import { Button, GridList, GridListItem, Switch, useDragAndDrop } from 'react-aria-components';

import { HOME_CARD_INFO } from '@/web/home/home-card-kinds';

import { CardLibrary } from './CardLibrary';
import { CardSettings } from './CardSettings';
import type { PlacedCard } from './home-edit';
import type { Editor } from './HomeEditor';

type Row = { card: PlacedCard; on: boolean };

// The cards turned off here, kept as rows until the page closes so a switch turns one back on.
const useRows = (editor: Editor) => {
  const [off, setOff] = useState<PlacedCard[]>([]);
  const ids = new Set(editor.cards.map((card) => card.id));

  const rows: Row[] = [
    ...editor.cards.map((card) => ({ card, on: true })),
    ...off.filter((card) => !ids.has(card.id)).map((card) => ({ card, on: false })),
  ];

  const toggle = ({ card, on }: Row) => {
    if (on) {
      setOff((cards) => [...cards.filter((item) => item.id !== card.id), card]);
      editor.edits.remove(card.id);
    } else editor.edits.restore(card);
  };

  return { rows, toggle };
};

const PhoneRow: FC<{ row: Row; name: string; onToggle: () => void }> = ({
  row,
  name,
  onToggle,
}) => {
  const { icon: Icon } = HOME_CARD_INFO[row.card.kind];

  return (
    <>
      {row.on ? (
        <Button slot="drag" className="icon-button hb-handle" aria-label={`Move ${name}`}>
          {/* Drawn in CSS: a new icon here regroups the icons other pages load first. */}
          <span className="hb-grip" aria-hidden="true" />
        </Button>
      ) : (
        <span className="hb-handle" aria-hidden="true" />
      )}
      <Icon size={18} className="hb-row-icon" aria-hidden="true" />
      <span className="hb-row-name">{name}</span>
      <Switch
        className="switch"
        aria-label={`Show ${name} on Home`}
        isSelected={row.on}
        onChange={onToggle}
      >
        <span className="switch-track" aria-hidden="true" />
      </Switch>
    </>
  );
};

const usePhoneReorder = (editor: Editor) =>
  useDragAndDrop({
    getItems: (keys) => [...keys].map((key) => ({ 'text/plain': String(key) })),
    // Where the card ends up once it's out of its old place; rows turned off don't move.
    onReorder: ({ keys, target }) => {
      const id = String([...keys][0]);
      const from = editor.cards.findIndex((card) => card.id === id);
      const to = editor.cards.findIndex((card) => card.id === target.key);

      if (from < 0 || to < 0) return;

      const after = target.dropPosition === 'after';

      editor.edits.reorder(id, after ? to + Number(from > to) : to - Number(from < to));
    },
  });

type CardSettingsSheetProps = {
  editor: Editor;
  card?: PlacedCard;
  onClose: () => void;
  onRemove: (card: PlacedCard) => void;
};

const CardSettingsSheet: FC<CardSettingsSheetProps> = ({ editor, card, onClose, onRemove }) => (
  <BottomSheet
    title={card ? editor.name(card) : ''}
    isOpen={card !== undefined}
    onOpenChange={(isOpen) => {
      if (!isOpen) onClose();
    }}
  >
    {card && (
      <div className="hb-sheet">
        <CardSettings
          card={card}
          hidden={editor.hiddenBy(card)}
          systems={editor.sources.systems}
          changes={{
            ...editor.changesTo(card),
            remove: () => onRemove(card),
          }}
        />
      </div>
    )}
  </BottomSheet>
);

/**
 * Customize Home on a phone: Home's cards as a phone shows them, one per row in reading order.
 * Drag a row's handle to reorder them, which repacks the wide grid to read the same way; its
 * switch takes a card off Home or puts it back, and pressing it opens the card's settings.
 */
export const PhoneEditor: FC<{ editor: Editor }> = ({ editor }) => {
  const { rows, toggle } = useRows(editor);
  const [open, setOpen] = useState<string>();
  const opened = editor.cards.find((card) => card.id === open);
  const addTitle = useId();
  const { dragAndDropHooks } = usePhoneReorder(editor);

  return (
    <main className="hb-phone" aria-label="Home">
      <GridList
        className="hb-rows"
        aria-label="Cards on Home"
        items={rows.map((row) => ({ id: row.card.id, ...row }))}
        dragAndDropHooks={dragAndDropHooks}
        // A row turned off has no settings to open.
        onAction={(key) => {
          if (editor.cards.some((card) => card.id === key)) setOpen(String(key));
        }}
      >
        {(row) => (
          <GridListItem
            id={row.id}
            textValue={editor.name(row.card)}
            className="hb-row"
            data-off={row.on ? undefined : ''}
          >
            <PhoneRow row={row} name={editor.name(row.card)} onToggle={() => toggle(row)} />
          </GridListItem>
        )}
      </GridList>
      <p className="se-note">
        Drag a card to change its order. A phone shows one card per row; sizes apply on wider
        screens.
      </p>
      <section className="hb-phone-add" aria-labelledby={addTitle}>
        <h2 id={addTitle} className="hb-heading">
          Add a card
        </h2>
        <CardLibrary
          missing={editor.sources.missing}
          onAdd={(kind) => editor.edits.add(kind)}
          phone
        />
      </section>
      <CardSettingsSheet
        editor={editor}
        card={opened}
        onClose={() => setOpen(undefined)}
        onRemove={(card) => {
          setOpen(undefined);
          toggle({ card, on: true });
        }}
      />
    </main>
  );
};
