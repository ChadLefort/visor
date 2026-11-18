import { Button } from '@visor/ui/controls';
import { growOpen, shrinkClosed } from '@visor/ui/disclosure-motion';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight } from 'lucide-react';
import type { FC } from 'react';

type SectionToggleProps = {
  label: string;
  count?: number;
  collapsed: boolean;
  controls: string;
  onToggle: () => void;
};

/** A sidebar section's heading that folds the section away, like Tickets, Pinned and Assigned. */
export const SectionToggle: FC<SectionToggleProps> = ({
  label,
  count,
  collapsed,
  controls,
  onToggle,
}) => (
  <Button
    className="nav-heading ticket-heading-toggle"
    aria-expanded={!collapsed}
    aria-controls={controls}
    onPress={() => {
      const list = document.getElementById(controls);

      if (!list) {
        onToggle();

        return;
      }

      // Closing, the list shrinks away before it hides; opening, it grows once it shows.
      if (collapsed) {
        onToggle();
        requestAnimationFrame(() => growOpen(list));
      } else shrinkClosed(list, onToggle);
    }}
    {...{ [VIM.section]: true }}
  >
    <ChevronRight size={14} className="ticket-heading-chevron" aria-hidden="true" />
    {label}
    {count !== undefined && <span className="subtle-count">{count}</span>}
  </Button>
);
