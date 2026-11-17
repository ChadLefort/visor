import { TextArea } from '@visor/ui/controls';
import type { FC, ReactNode } from 'react';
import { TextField } from 'react-aria-components';

import './assets/planning.css';

type ItemTitleProps = {
  /** What the dialog edits, like "Todo", which names the field. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  isDisabled?: boolean;
  /** A new item's dialog opens on its title. */
  isNew?: boolean;
  /** Before the title, like a todo's checkbox. */
  children?: ReactNode;
};

/** A todo's or event's title, edited in place at the top of its dialog. */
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
      onChange={(next) => onChange(next.replaceAll(/\r?\n/g, ' '))}
      isDisabled={isDisabled}
      isRequired
      maxLength={300}
      autoFocus={isNew}
    >
      {/* As many lines as the title takes, never cut off; it's still one line of text, so Enter
          saves as an input's would and a pasted line break reads as a space. */}
      <TextArea
        placeholder={placeholder}
        rows={1}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;

          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
      />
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
