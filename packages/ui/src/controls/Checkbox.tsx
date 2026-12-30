import { Check } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { CheckboxButton, CheckboxField } from 'react-aria-components';
import type { CheckboxFieldProps } from 'react-aria-components';

import './assets/checkbox.css';

type CheckboxProps = Omit<CheckboxFieldProps, 'children' | 'className'> & {
  className?: string;
  children: ReactNode;
};

export const Checkbox: FC<CheckboxProps> = ({ className, children, ...field }) => (
  <CheckboxField {...field}>
    <CheckboxButton className={className ? `checkbox ${className}` : 'checkbox'}>
      <span className="checkbox-indicator" aria-hidden="true">
        <Check size={14} />
      </span>
      {children}
    </CheckboxButton>
  </CheckboxField>
);
