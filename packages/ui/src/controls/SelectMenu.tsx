import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, ListBox, Popover, SelectValue } from 'react-aria-components';
import type { ListBoxProps } from 'react-aria-components';

type SelectMenuProps<T> = Pick<ListBoxProps<T>, 'items' | 'children'> & { shown?: ReactNode };

export const SelectMenu = <T extends object>({ items, children, shown }: SelectMenuProps<T>) => (
  <>
    <Button className="select-trigger">
      {shown ?? <SelectValue />}
      <ChevronDown size={16} aria-hidden="true" />
    </Button>
    <Popover className="popover">
      <ListBox items={items}>{children}</ListBox>
    </Popover>
  </>
);
