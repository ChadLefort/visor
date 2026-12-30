import type { ReactNode } from 'react';
import { Label, ListBoxItem, Select, SelectValue, Text } from 'react-aria-components';
import type { SelectProps } from 'react-aria-components';

import { Bone } from '../feedback/Skeleton';
import { SelectMenu } from './SelectMenu';

type SelectChoice<T extends string> = {
  id: T;
  name: string;
  detail?: string;
  isDisabled?: boolean;
};

type SelectFieldProps<T extends string> = Omit<
  SelectProps<SelectChoice<T>>,
  'children' | 'value' | 'onChange'
> & {
  label?: string;
  labelClassName?: string;
  items: readonly SelectChoice<T>[];
  value: NoInfer<T> | null;
  onChange: (id: T) => void;
  description?: ReactNode;
  loading?: boolean;
};

export const SelectField = <T extends string>({
  label,
  labelClassName = 'react-aria-Label',
  items,
  onChange,
  description,
  loading = false,
  ...select
}: SelectFieldProps<T>) => (
  <Select
    className="field"
    {...select}
    onChange={(key) => {
      const choice = items.find(({ id }) => id === key);

      if (choice) onChange(choice.id);
    }}
  >
    {label && <Label className={labelClassName}>{label}</Label>}
    <SelectMenu items={items} shown={loading ? <Bone width="40%" /> : <SelectValue />}>
      {({ id, name, detail, isDisabled }) => (
        <ListBoxItem id={id} textValue={name} isDisabled={isDisabled}>
          {detail ? (
            <>
              <span className="option-label">{name}</span>
              <span className="option-detail">{detail}</span>
            </>
          ) : (
            name
          )}
        </ListBoxItem>
      )}
    </SelectMenu>
    {description && <Text slot="description">{description}</Text>}
  </Select>
);
