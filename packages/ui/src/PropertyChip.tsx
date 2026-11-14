import { Plus } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { DialogTrigger } from 'react-aria-components';

import { Button } from './controls';
import { ResponsivePopover } from './ResponsivePopover';
import './assets/property-chip.css';

type PropertyChipProps = {
  /** What the chip sets, like "Due date". */
  label: string;
  /** What's set, like "Nov 7, 1:00 PM". Without one the chip is a faint offer to add it. */
  value?: string;
  /** What applies while nothing is set, like a default, shown faintly in place of the offer. */
  placeholder?: string;
  icon: ReactNode;
  /** Shown for a set value that needs a look, like an overdue date. */
  tone?: 'warning';
  isDisabled?: boolean;
  /** The small editor the chip opens, for this one property. */
  children: ReactNode;
};

/** One property of an item as a chip, which opens its own editor in a popover, or a sheet on phones. */
export const PropertyChip: FC<PropertyChipProps> = ({
  label,
  value,
  placeholder,
  icon,
  tone,
  isDisabled,
  children,
}) => (
  <DialogTrigger>
    <Button
      className="filter-chip property-chip"
      aria-label={
        (value ?? placeholder) ? `${label}: ${value ?? placeholder}` : `Add ${label.toLowerCase()}`
      }
      data-empty={value ? undefined : true}
      data-tone={tone}
      isDisabled={isDisabled}
    >
      {value || placeholder ? icon : <Plus size={14} aria-hidden="true" />}
      <span>{value ?? placeholder ?? label}</span>
    </Button>
    <ResponsivePopover
      title={label}
      className="popover property-popover"
      dialogClassName="property-editor"
      placement="bottom start"
    >
      {children}
    </ResponsivePopover>
  </DialogTrigger>
);

/** A wrapping row of property chips, under an item's title. */
export const PropertyChips: FC<{ label: string; children: ReactNode }> = ({ label, children }) => (
  <div className="filter-chips property-chips" role="group" aria-label={label}>
    {children}
  </div>
);
