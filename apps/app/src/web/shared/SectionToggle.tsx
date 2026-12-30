import { toggleSection } from '@visor/ui/controls/disclosure-motion';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

type SectionToggleProps = {
  label: string;
  count?: number;
  collapsed: boolean;
  listId: string;
  onToggle: () => void;
};

export const SectionToggle: FC<SectionToggleProps> = ({
  label,
  count,
  collapsed,
  listId,
  onToggle,
}) => (
  <Button
    className="nav-heading ticket-heading-toggle"
    data-list-toggle
    aria-expanded={!collapsed}
    aria-controls={listId}
    onPress={() => toggleSection(() => document.getElementById(listId), !collapsed, onToggle)}
    {...{ [VIM.section]: true }}
  >
    <ChevronRight size={14} className="ticket-heading-chevron" aria-hidden="true" />
    {label}
    {count !== undefined && <span className="subtle-count">{count}</span>}
  </Button>
);

export const SectionHeading: FC<SectionToggleProps> = (props) => (
  <div className="ticket-heading" data-list-heading>
    <SectionToggle {...props} />
  </div>
);
