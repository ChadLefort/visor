import { Button, Input } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { ChevronDown } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { Autocomplete, DialogTrigger, SearchField } from 'react-aria-components';

import '@/web/runs/assets/toolbar.css';

type GraphPickerProps = {
  label: string;
  summary: string;
  active: boolean;
  search: string;
  onSearch: (search: string) => void;
  onClear: () => void;
  footer?: ReactNode;
  children: ReactNode;
};

export const GraphPicker: FC<GraphPickerProps> = ({
  label,
  summary,
  active,
  search,
  onSearch,
  onClear,
  footer,
  children,
}) => (
  <DialogTrigger>
    <Button className="button button-quiet filter-menu-trigger" data-active={active || undefined}>
      <span>{summary}</span>
      <ChevronDown size={15} aria-hidden="true" />
    </Button>
    <ResponsivePopover
      title={label}
      className="run-actions-popover git-picker"
      placement="bottom start"
      dialogClassName="picker-dialog"
    >
      <Autocomplete inputValue={search} onInputChange={onSearch}>
        <SearchField
          className="picker-search field-ring"
          aria-label={`Search ${label.toLowerCase()}`}
          autoFocus
        >
          <Input placeholder={`Search ${label.toLowerCase()}`} />
        </SearchField>
        {children}
      </Autocomplete>
      {(active || footer) && (
        <div className="git-picker-footer">
          {footer}
          {active && (
            <Button className="button button-quiet" onPress={onClear}>
              Clear
            </Button>
          )}
        </div>
      )}
    </ResponsivePopover>
  </DialogTrigger>
);
