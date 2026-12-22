import { IconButton, Input } from '@visor/ui/controls/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Search, X } from 'lucide-react';
import type { FC, RefObject } from 'react';
import { Form, Text, TextField } from 'react-aria-components';

type StartFieldProps = {
  field: RefObject<HTMLInputElement | null>;
  query: string;
  says?: string;
  onQueryChange: (query: string) => void;
  onSubmit: () => void;
  onLeave: () => void;
};

export const StartField: FC<StartFieldProps> = ({
  field,
  query,
  says,
  onQueryChange,
  onSubmit,
  onLeave,
}) => {
  const clear = () => {
    onQueryChange('');
    field.current?.focus();
  };

  return (
    <Form
      className="new-tab-search"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      {...{ [VIM.pane]: true }}
    >
      <TextField aria-label="Search or enter an address" value={query} onChange={onQueryChange}>
        <div className="new-tab-field field-ring">
          <Search size={18} aria-hidden="true" />
          <Input
            ref={field}
            noPasswordManager
            placeholder="Search or enter an address"
            autoComplete="off"
            spellCheck={false}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                onLeave();
              } else if (event.key === 'Escape') {
                if (query) clear();
                else onLeave();
              }
            }}
          />
          {query && (
            <IconButton label="Clear" onPress={clear}>
              <X size={16} aria-hidden="true" />
            </IconButton>
          )}
        </div>
        <Text slot="description" className="new-tab-says">
          {says}
        </Text>
      </TextField>
    </Form>
  );
};
