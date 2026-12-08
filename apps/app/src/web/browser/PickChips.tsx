import { selectorName } from '@visor/shared/browser/browser-pick';
import type { BrowserPick } from '@visor/shared/browser/browser-pick';
import { IconButton } from '@visor/ui/controls/controls';
import { PenLine, X } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { removePick, usePendingPicks } from './picks';
import type { PendingPick } from './picks';
import './assets/picks.css';

// Drawing loads when it's first opened, outside the conversation's own bundle.
const PickMarkup = lazy(() =>
  import('./PickMarkup').then((module) => ({ default: module.PickMarkup })),
);

// The file and line when the framework gave one, else the element's own part of the selector.
const pickLabel = ({ kind, url, element }: BrowserPick) => {
  if (kind === 'view' || !element) return `Page · ${new URL(url).host}`;

  const file = element.source?.file?.split('/').pop();

  return file ?? selectorName(element.selector);
};

type PickChipProps = { ticketKey: string; item: PendingPick; onMarkUp: () => void };

const PickChip: FC<PickChipProps> = ({ ticketKey, item, onMarkUp }) => {
  const label = pickLabel(item.pick);

  return (
    <li className="image-chip pick-chip">
      <Button
        className="image-chip-open pick-chip-open"
        aria-label={`Mark up ${label}`}
        onPress={onMarkUp}
      >
        <img src={`data:image/png;base64,${item.pick.image}`} alt="" />
        <span>{label}</span>
        {item.marks.length > 0 && <PenLine size={13} aria-label="Marked up" />}
      </Button>
      <IconButton
        className="image-chip-remove"
        label={`Remove ${label}`}
        onPress={() => removePick(ticketKey, item.id)}
      >
        <X size={15} />
      </IconButton>
    </li>
  );
};

export const PickChips: FC<{ ticketKey: string }> = ({ ticketKey }) => {
  const picks = usePendingPicks(ticketKey);
  const [marking, setMarking] = useState<string>();
  const item = picks.find((pick) => pick.id === marking);

  if (!picks.length) return null;

  return (
    <>
      <ul className="image-chips pick-chips" aria-label="Picked from the browser">
        {picks.map((pick) => (
          <PickChip
            key={pick.id}
            ticketKey={ticketKey}
            item={pick}
            onMarkUp={() => setMarking(pick.id)}
          />
        ))}
      </ul>
      {item && (
        <Suspense fallback={null}>
          <PickMarkup
            key={item.id}
            ticketKey={ticketKey}
            item={item}
            onClose={() => setMarking(undefined)}
          />
        </Suspense>
      )}
    </>
  );
};
