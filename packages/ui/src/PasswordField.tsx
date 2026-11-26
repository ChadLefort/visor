import { scorePassword } from '@visor/shared/password-strength';
import { Eye, EyeOff } from 'lucide-react';
import { type FC, type ReactNode, type Ref, useState } from 'react';
import {
  FieldError,
  Group,
  type InputProps,
  Label,
  Meter,
  Text,
  TextField,
  type TextFieldProps,
} from 'react-aria-components';

import { Input, ToggleIconButton } from './controls';

type PasswordInputProps = Omit<InputProps, 'type'> & {
  ref?: Ref<HTMLInputElement>;
  isDisabled?: boolean;
  isInvalid?: boolean;
  showLabel?: string;
  hideLabel?: string;
};

/**
 * React Aria Group wrapping a password input and a ToggleIconButton visibility switch so both share
 * a single focus ring and inherit disabled/invalid state from an enclosing TextField.
 */
export const PasswordInput: FC<PasswordInputProps> = ({
  ref,
  isDisabled,
  isInvalid,
  showLabel = 'Show password',
  hideLabel = 'Hide password',
  ...props
}) => {
  const [visible, setVisible] = useState(false);

  return (
    <Group className="password-input" isDisabled={isDisabled} isInvalid={isInvalid}>
      <Input ref={ref} {...props} type={visible ? 'text' : 'password'} />
      <ToggleIconButton
        className="password-toggle"
        label={visible ? hideLabel : showLabel}
        isSelected={visible}
        isDisabled={isDisabled}
        onChange={setVisible}
      >
        {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </ToggleIconButton>
    </Group>
  );
};

type PasswordStrengthMeterProps = {
  password: string;
  disallow?: readonly string[];
};

const SEGMENTS = [1, 2, 3, 4] as const;

export const PasswordStrengthMeter: FC<PasswordStrengthMeterProps> = ({ password, disallow }) => {
  const { level, label, hint } = scorePassword(password, disallow);

  return (
    <Meter
      className="password-strength"
      aria-label="Password strength"
      value={level}
      minValue={0}
      maxValue={4}
      valueLabel={label}
      data-level={level}
    >
      <div className="password-strength-bars" aria-hidden="true">
        {SEGMENTS.map((segment) => (
          <span
            key={segment}
            className="password-strength-bar"
            data-filled={level >= segment || undefined}
          />
        ))}
      </div>
      <div className="password-strength-meta">
        <span className="password-strength-label">{label}</span>
        {hint && <span>{hint}</span>}
      </div>
    </Meter>
  );
};

type PasswordFieldProps = Omit<TextFieldProps, 'type' | 'children'> & {
  label: ReactNode;
  description?: ReactNode;
  errorMessage?: ReactNode;
  placeholder?: string;
  inputRef?: Ref<HTMLInputElement>;
  showStrength?: boolean;
  disallow?: readonly string[];
  showLabel?: string;
  hideLabel?: string;
  'data-setting-field'?: boolean;
};

export const PasswordField: FC<PasswordFieldProps> = ({
  label,
  description,
  errorMessage,
  placeholder,
  inputRef,
  showStrength = false,
  disallow,
  showLabel,
  hideLabel,
  className,
  value,
  isDisabled,
  isInvalid,
  ...props
}) => (
  <TextField
    {...props}
    value={value}
    isDisabled={isDisabled}
    isInvalid={isInvalid}
    className={className ? `field ${className}` : 'field'}
  >
    <Label>{label}</Label>
    <PasswordInput
      ref={inputRef}
      placeholder={placeholder}
      isDisabled={isDisabled}
      isInvalid={isInvalid}
      showLabel={showLabel}
      hideLabel={hideLabel}
    />
    {showStrength && Boolean(value) && (
      <PasswordStrengthMeter password={value ?? ''} disallow={disallow} />
    )}
    {description && <Text slot="description">{description}</Text>}
    <FieldError>{errorMessage}</FieldError>
  </TextField>
);
