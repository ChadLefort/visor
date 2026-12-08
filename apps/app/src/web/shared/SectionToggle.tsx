import { toggleSection } from '@visor/ui/controls/disclosure-motion';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

type SectionToggleProps = {
  label: string;
  count?: number;
  collapsed: boolean;
  controls: string;
  onToggle: () => void;
};

export const SectionToggle: FC<SectionToggleProps> = ({
  label,
  count,
  collapsed,
  controls,
  onToggle,
}) => (
  <Button
    className="nav-heading ticket-heading-toggle"
    data-list-toggle
    aria-expanded={!collapsed}
    aria-controls={controls}
    onPress={() => toggleSection(() => document.getElementById(controls), !collapsed, onToggle)}
    {...{ [VIM.section]: true }}
  >
    <ChevronRight size={14} className="ticket-heading-chevron" aria-hidden="true" />
    {label}
    {count !== undefined && <span className="subtle-count">{count}</span>}
  </Button>
);
