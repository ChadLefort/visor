import { Input, TextArea } from '@visor/ui/controls';
import type { FC, ReactNode } from 'react';
import { TextField } from 'react-aria-components';

import './assets/planning.css';

type ItemTitleProps = {
  /** What the dialog edits, like "To-do", which names the field. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  isDisabled?: boolean;
  /** A new item's dialog opens on its title. */
  isNew?: boolean;
  /** Before the title, like a to-do's checkbox. */
  children?: ReactNode;
};

/** A to-do's or event's title, edited in place at the top of its dialog. */
export const ItemTitle: FC<ItemTitleProps> = ({
  label,
  value,
  onChange,
  placeholder,
  isDisabled,
  isNew,
  children,
}) => (
  <div className="item-title">
    {children}
    <TextField
      aria-label={`${label} title`}
      name="title"
      value={value}
      onChange={onChange}
      isDisabled={isDisabled}
      isRequired
      maxLength={300}
      autoFocus={isNew}
    >
      <Input placeholder={placeholder} />
    </TextField>
  </div>
);

type ItemNotesProps = {
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  isDisabled?: boolean;
};

/** Notes as plain text that grows with what's written. */
export const ItemNotes: FC<ItemNotesProps> = ({ value, onChange, maxLength, isDisabled }) => (
  <TextField
    className="item-notes"
    aria-label="Notes"
    name="notes"
    value={value}
    onChange={onChange}
    isDisabled={isDisabled}
    maxLength={maxLength}
  >
    <TextArea placeholder="Notes" rows={2} />
  </TextField>
);
