import { Plus } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { DialogTrigger } from 'react-aria-components';

import { ResponsivePopover } from '../responsive/ResponsivePopover';
import { Button } from './controls';
import './assets/property-chip.css';

type PropertyChipProps = {
  label: string;
  value?: string;
  placeholder?: string;
  icon: ReactNode;
  tone?: 'warning';
  isDisabled?: boolean;
  children: ReactNode;
};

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

export const PropertyChips: FC<{ label: string; children: ReactNode }> = ({ label, children }) => (
  <div className="filter-chips property-chips" role="group" aria-label={label}>
    {children}
  </div>
);
