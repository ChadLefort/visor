import { scorePassword } from '@visor/shared/auth/password-strength';
import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode, Ref } from 'react';
import { FieldError, Group, Label, Meter, Text, TextField } from 'react-aria-components';
import type { InputProps, TextFieldProps } from 'react-aria-components';

import { Input, ToggleIconButton } from '../controls/controls';

type PasswordInputProps = Omit<InputProps, 'type'> & {
  ref?: Ref<HTMLInputElement>;
  isDisabled?: boolean;
  isInvalid?: boolean;
  showLabel?: string;
  noPasswordManager?: boolean;
};

export const PasswordInput: FC<PasswordInputProps> = ({
  ref,
  isDisabled,
  isInvalid,
  showLabel = 'Show password',
  ...props
}) => {
  const [visible, setVisible] = useState(false);

  return (
    <Group className="password-input" isDisabled={isDisabled} isInvalid={isInvalid}>
      <Input ref={ref} {...props} type={visible ? 'text' : 'password'} />
      <ToggleIconButton
        className="password-toggle"
        label={showLabel}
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

const PasswordStrengthMeter: FC<PasswordStrengthMeterProps> = ({ password, disallow }) => {
  const { level, label, hint } = scorePassword(password, disallow);

  return (
    <div className="password-strength" data-level={level}>
      <Meter
        className="password-strength-bars"
        aria-label="Password strength"
        value={level}
        minValue={0}
        maxValue={4}
        valueLabel={label}
      >
        {SEGMENTS.map((segment) => (
          <span
            key={segment}
            className="password-strength-bar"
            aria-hidden="true"
            data-filled={level >= segment || undefined}
          />
        ))}
      </Meter>
      {/* Keep the advisory hint outside role="meter", whose children are presentational in ARIA. */}
      <div className="password-strength-meta">
        <span className="password-strength-label">{label}</span>
        {hint && <span role="status">{hint}</span>}
      </div>
    </div>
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
  noPasswordManager?: boolean;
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
  noPasswordManager,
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
    className={
      typeof className === 'function'
        ? (renderProps) => {
            const resolved = className(renderProps);

            return resolved ? `field ${resolved}` : 'field';
          }
        : className
          ? `field ${className}`
          : 'field'
    }
  >
    <Label>{label}</Label>
    <PasswordInput
      ref={inputRef}
      placeholder={placeholder}
      isDisabled={isDisabled}
      isInvalid={isInvalid}
      showLabel={showLabel}
      noPasswordManager={noPasswordManager}
    />
    {showStrength && Boolean(value) && (
      <PasswordStrengthMeter password={value ?? ''} disallow={disallow} />
    )}
    {description && <Text slot="description">{description}</Text>}
    <FieldError>{errorMessage}</FieldError>
  </TextField>
);
