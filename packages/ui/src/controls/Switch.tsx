import type { FC, ReactNode } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';
import type { SwitchFieldProps } from 'react-aria-components';

type SwitchProps = Omit<SwitchFieldProps, 'children' | 'className'> & {
  className?: string;
  children?: ReactNode;
};

export const Switch: FC<SwitchProps> = ({ className, children, ...field }) => (
  <SwitchField {...field}>
    <SwitchButton className={className ? `switch ${className}` : 'switch'}>
      {children}
      <span className="switch-track" aria-hidden="true" />
    </SwitchButton>
  </SwitchField>
);
