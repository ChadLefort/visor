import type { GitAction } from '@visor/shared/git/git';
import { IconButton } from '@visor/ui/controls/controls';
import { Minus, Plus, Undo2, X } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

type SelectionBarProps = {
  staged?: readonly string[];
  unstaged?: readonly string[];
  run: (action: GitAction) => unknown;
  onClear: () => void;
};

export const SelectionBar: FC<SelectionBarProps> = ({
  staged = [],
  unstaged = [],
  run,
  onClear,
}) => {
  const total = staged.length + unstaged.length;

  if (total < 2) return null;

  const mixed = staged.length > 0 && unstaged.length > 0;

  return (
    <div className="git-selection-bar" role="group" aria-label="Selected files">
      <span className="git-selection-count">{total} selected</span>
      <div className="git-selection-actions">
        {unstaged.length > 0 && (
          <Button
            className="button button-quiet git-change-stage"
            onPress={() => run({ kind: 'discard', selection: { paths: [...unstaged] } })}
          >
            <Undo2 size={13} aria-hidden="true" />
            {mixed ? `Discard ${unstaged.length}` : 'Discard'}
          </Button>
        )}
        {unstaged.length > 0 && (
          <Button
            className="button git-change-stage"
            onPress={() => run({ kind: 'stage', selection: { paths: [...unstaged] } })}
          >
            <Plus size={13} aria-hidden="true" />
            {mixed ? `Stage ${unstaged.length}` : 'Stage'}
          </Button>
        )}
        {staged.length > 0 && (
          <Button
            className="button git-change-stage"
            onPress={() => run({ kind: 'unstage', selection: { paths: [...staged] } })}
          >
            <Minus size={13} aria-hidden="true" />
            {mixed ? `Unstage ${staged.length}` : 'Unstage'}
          </Button>
        )}
        <IconButton label="Clear selection" onPress={onClear}>
          <X size={14} />
        </IconButton>
      </div>
    </div>
  );
};
