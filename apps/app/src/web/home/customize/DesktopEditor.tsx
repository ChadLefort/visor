import { type FC, lazy, Suspense, useId } from 'react';

import { CardLibrary } from './CardLibrary';
import { CardSettings } from './CardSettings';
import { withBox } from './home-edit';
import type { Editor } from './HomeEditor';

// Home's cards and the drag code load in a chunk of their own: reached from this page directly,
// the icons they share with other pages would regroup into Settings' first load.
const GridPreview = lazy(() =>
  import('./GridPreview').then((module) => ({ default: module.GridPreview })),
);

// The picked card's settings, or what picking one does.
const PickedPanel: FC<{ editor: Editor }> = ({ editor }) => {
  const title = useId();
  const card = editor.cards.find((item) => item.id === editor.picked);

  if (!card)
    return (
      <aside className="se-panel se-picked" aria-label="Picked card">
        <p className="se-note">Pick a card on Home to change its size or remove it.</p>
      </aside>
    );

  return (
    <aside className="se-panel se-picked" aria-labelledby={title}>
      <h2 id={title}>{editor.name(card)}</h2>
      <CardSettings
        card={card}
        hidden={editor.hiddenBy(card)}
        systems={editor.sources.systems}
        changes={editor.changesTo(card)}
      />
    </aside>
  );
};

/**
 * Customize Home with room for the grid: the library, Home's grid to arrange the cards on, and the
 * picked card's panel.
 */
export const DesktopEditor: FC<{ editor: Editor }> = ({ editor }) => {
  const { cards, dashboard, edits } = editor;

  return (
    <div className="se-body">
      <aside className="se-panel se-add-panel" aria-label="Cards">
        <h2 className="hb-heading">Cards</h2>
        <CardLibrary missing={editor.sources.missing} onAdd={(kind) => edits.add(kind)} />
      </aside>
      <main className="se-center hb-center" aria-label="Home">
        {dashboard && (
          <Suspense fallback={<div className="hb-stage" aria-busy="true" />}>
            <GridPreview
              cards={cards}
              picked={editor.picked}
              name={editor.name}
              hiddenBy={editor.hiddenBy}
              dashboard={dashboard}
              onPick={editor.pick}
              onChange={(card) => edits.step(card.id, withBox(cards, card))}
              onRest={edits.flush}
              onRemove={edits.remove}
              onDrop={edits.drop}
            />
          </Suspense>
        )}
        {cards.length === 0 && (
          <p className="se-note hb-empty">Home shows no cards. Add one from Cards.</p>
        )}
        <p className="se-note se-hint-keys">
          Drag a card to move it, or its corner to resize it. Arrow keys move the picked card, Shift
          and arrows resize it, and Delete removes it.
        </p>
        <p className="se-note se-hint-touch">Drag a card to move it, or its corner to resize it.</p>
      </main>
      <PickedPanel editor={editor} />
    </div>
  );
};
