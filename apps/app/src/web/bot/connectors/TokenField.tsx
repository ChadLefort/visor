import { Button } from '@visor/ui/controls';
import type { FC } from 'react';
import { Label, Text, TextField } from 'react-aria-components';

import { PasswordInput } from '@/web/shared/PasswordInput';

type TokenDraft = { token: string; removeToken: boolean };

type TokenFieldProps = {
  label: string;
  description: string;
  /** Whether a token is stored; it's never sent back, so the field starts empty. */
  saved: boolean;
  value: TokenDraft;
  onChange: (patch: Partial<TokenDraft>) => void;
  disabled: boolean;
  /** Whether it offers its own Remove; off when the connector disconnects as a whole. */
  removable?: boolean;
};

const placeholder = (saved: boolean, removing: boolean) => {
  if (removing) return 'Removed when you save.';

  return saved ? 'Saved. Paste a new one to replace it.' : '';
};

export const TokenField: FC<TokenFieldProps> = ({
  label,
  description,
  saved,
  value,
  onChange,
  disabled,
  removable = true,
}) => (
  <TextField
    className="field field-mono"
    type="password"
    value={value.token}
    onChange={(token) => onChange({ token })}
    isDisabled={disabled || value.removeToken}
    autoComplete="off"
    data-setting-field
  >
    <Label>{label}</Label>
    <div className="token-input">
      <PasswordInput
        placeholder={placeholder(saved, value.removeToken)}
        isDisabled={disabled || value.removeToken}
      />
      {saved && removable && (
        <Button
          className="button button-quiet token-remove"
          isDisabled={disabled}
          onPress={() => onChange({ token: '', removeToken: !value.removeToken })}
        >
          {value.removeToken ? 'Keep' : 'Remove'}
        </Button>
      )}
    </div>
    <Text slot="description">{description}</Text>
  </TextField>
);
