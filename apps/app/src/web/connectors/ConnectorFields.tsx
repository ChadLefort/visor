import { Input } from '@visor/ui/controls/controls';
import { PasswordInput } from '@visor/ui/forms/PasswordField';
import type { FC } from 'react';
import { Label, Text, TextArea, TextField } from 'react-aria-components';

import type { ConnectorField } from './connector-forms';
import { InlineCode } from './InlineCode';

type FieldInputProps = { field: ConnectorField<never>; stored: boolean };

const FieldInput: FC<FieldInputProps> = ({ field, stored }) => {
  const placeholder = stored ? 'Saved. Paste a new one to replace it.' : field.words.prompt;

  if (field.kind === 'block') return <TextArea rows={4} placeholder={placeholder} />;

  if (field.kind === 'secret') return <PasswordInput noPasswordManager placeholder={placeholder} />;

  return (
    <Input
      placeholder={field.words.prompt}
      inputMode={field.key === 'url' ? 'url' : undefined}
      noPasswordManager
    />
  );
};

type ConnectorFieldInputProps = FieldInputProps & {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  autoFocus: boolean;
};

export const ConnectorFieldInput: FC<ConnectorFieldInputProps> = ({
  field,
  stored,
  value,
  onChange,
  disabled,
  autoFocus,
}) => (
  <TextField
    className="field field-mono"
    type={field.kind === 'secret' ? 'password' : 'text'}
    value={value}
    onChange={onChange}
    isDisabled={disabled}
    autoComplete="off"
    autoFocus={autoFocus}
  >
    <Label>{field.words.title}</Label>
    <FieldInput field={field} stored={stored} />
    <Text slot="description">
      <InlineCode text={field.words.note} />
    </Text>
  </TextField>
);
