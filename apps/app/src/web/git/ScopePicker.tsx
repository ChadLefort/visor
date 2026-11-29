import { commitScope, scopeOptions } from '@visor/shared/diff-scopes';
import type { DiffScope } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { ChevronDown } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FC } from 'react';
import { ListBox, ListBoxItem, Popover, Select, SelectValue } from 'react-aria-components';

import { scopeLabels } from '~/web/diff/scopes';

import { CommitPicker } from './CommitPicker';

type ScopePickerProps = {
  ticketKey: string;
  scope: DiffScope;
  onScope: (scope: DiffScope) => void;
};

const PICK_COMMIT = 'pick-commit';

export const ScopePicker: FC<ScopePickerProps> = ({ ticketKey, scope, onScope }) => {
  const trigger = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  const options = scopeOptions(scope);

  return (
    <>
      <Select
        aria-label="Compare"
        className="git-scope"
        selectedKey={scope}
        onSelectionChange={(key) => {
          if (key === PICK_COMMIT) return setPicking(true);

          const next = options.find((item) => item === key);

          if (next) onScope(next);
        }}
      >
        <Button ref={trigger} className="button">
          <SelectValue />
          <ChevronDown size={14} aria-hidden="true" />
        </Button>
        <Popover className="popover">
          <ListBox className="menu">
            {options.map((id) => (
              <ListBoxItem key={id} id={id}>
                {scopeLabels(id).full}
              </ListBoxItem>
            ))}
            <ListBoxItem id={PICK_COMMIT}>Against a commit…</ListBoxItem>
          </ListBox>
        </Popover>
      </Select>
      <CommitPicker
        target={{ key: ticketKey }}
        triggerRef={trigger}
        isOpen={picking}
        onOpenChange={setPicking}
        onPick={(id) => {
          setPicking(false);
          onScope(commitScope(id));
        }}
      />
    </>
  );
};
