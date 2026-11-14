import { IconButton, Input } from '@visor/ui/controls';
import { Eye, EyeOff } from 'lucide-react';
import { type FC, useState } from 'react';
import type { InputProps } from 'react-aria-components';

type PasswordInputProps = Omit<InputProps, 'type'> & { isDisabled?: boolean };

export const PasswordInput: FC<PasswordInputProps> = ({ isDisabled, ...props }) => {
  const [visible, setVisible] = useState(false);

  return (
    <div className="password-input">
      <Input {...props} type={visible ? 'text' : 'password'} />
      <IconButton
        className="password-toggle"
        type="button"
        label={visible ? 'Hide password' : 'Show password'}
        isDisabled={isDisabled}
        onPress={() => setVisible((value) => !value)}
      >
        {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </IconButton>
    </div>
  );
};
