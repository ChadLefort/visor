import { Button, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { type FC, useEffect, useRef, useState } from 'react';

import type { OutlineItem } from './outline';
import './assets/outline.css';

type OutlineMarkProps = {
  kind: OutlineItem['kind'] | 'earlier';
  label: string;
  /** The message it scrolls to. */
  anchor?: string;
  current?: boolean;
  pending?: boolean;
  onPress: () => void;
};

/** `dismissed` once a tick is pressed: its preview stays away until the pointer leaves. */
type Preview = 'closed' | 'hover' | 'focus' | 'dismissed';

const nextPreview = (previous: Preview, open: boolean): Preview => {
  // Focusing an offscreen tick scrolls the rail, which must not dismiss its preview.
  if (previous === 'focus') return previous;

  if (previous === 'dismissed') return open ? previous : 'closed';

  return open ? 'hover' : 'closed';
};

const OutlineMark: FC<OutlineMarkProps> = ({ kind, label, anchor, current, pending, onPress }) => {
  const [preview, setPreview] = useState<Preview>('closed');

  return (
    <TooltipTrigger
      isOpen={preview === 'hover' || preview === 'focus'}
      onOpenChange={(open) => setPreview((previous) => nextPreview(previous, open))}
    >
      <Button
        className={`outline-mark outline-mark-${kind}`}
        aria-label={label}
        aria-controls={anchor}
        aria-current={current ? 'location' : undefined}
        isPending={pending}
        onFocus={() => setPreview((previous) => (previous === 'dismissed' ? previous : 'focus'))}
        onBlur={() => setPreview('closed')}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setPreview('closed');
        }}
        onPressStart={() => setPreview('dismissed')}
        onHoverEnd={() =>
          setPreview((previous) => (previous === 'dismissed' ? 'closed' : previous))
        }
        onPress={onPress}
      >
        <span aria-hidden="true" />
      </Button>
      <Tooltip className="outline-preview" placement="left" offset={8}>
        {label}
      </Tooltip>
    </TooltipTrigger>
  );
};

type ConversationOutlineProps = {
  items: OutlineItem[];
  anchorPrefix: string;
  active: string;
  onNavigate: (id: string) => void;
  /** Set while older messages wait to be read: its mark goes to the top and brings them in. */
  earlier?: { loading: boolean; show: () => void };
};

export const ConversationOutline: FC<ConversationOutlineProps> = ({
  items,
  anchorPrefix,
  active,
  onNavigate,
  earlier,
}) => {
  const rail = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = rail.current;
    const current = element?.querySelector<HTMLElement>('[aria-current="location"]');

    if (!element || !current) return;

    element.scrollTop = current.offsetTop - (element.clientHeight - current.offsetHeight) / 2;
  }, [active]);

  if (items.length === 0 && !earlier) return null;

  return (
    <nav
      ref={rail}
      className="conversation-outline"
      aria-label="Conversation outline (current snapshot)"
    >
      <ol>
        {earlier && (
          <li>
            <OutlineMark
              kind="earlier"
              label="Show earlier messages"
              pending={earlier.loading}
              onPress={earlier.show}
            />
          </li>
        )}
        {items.map((item) => {
          const anchor = `${anchorPrefix}-${item.index}`;

          return (
            <li key={anchor}>
              <OutlineMark
                kind={item.kind}
                label={item.label}
                anchor={anchor}
                current={active === anchor}
                onPress={() => onNavigate(anchor)}
              />
            </li>
          );
        })}
      </ol>
    </nav>
  );
};
