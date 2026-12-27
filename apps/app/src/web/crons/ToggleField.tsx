import type { FC, ReactNode } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';

type ToggleFieldProps = {
  label: string;
  isSelected: boolean;
  onChange: (isSelected: boolean) => void;
  isDisabled: boolean;
  children?: ReactNode;
};

export const ToggleField: FC<ToggleFieldProps> = ({ label, children, ...props }) => (
  <SwitchField {...props}>
    <SwitchButton className="switch">
      <span className="field-label">{label}</span>
      <span className="switch-track" aria-hidden="true" />
    </SwitchButton>
    {children}
  </SwitchField>
);
