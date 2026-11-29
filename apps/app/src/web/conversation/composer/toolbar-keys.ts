import { focusPane } from '@visor/ui/vim/regions';
import type { KeyboardEvent, RefObject } from 'react';

import type { ComposerField } from './ComposerEditor';

type ToolbarKeys = {
  mode: string | undefined;
  pending: string;
  field: RefObject<ComposerField | null>;
};

const plain = (event: KeyboardEvent) => !event.ctrlKey && !event.metaKey && !event.altKey;

export const toolbarKey = (
  event: KeyboardEvent<HTMLElement>,
  { mode, pending, field }: ToolbarKeys,
) => {
  const { target } = event;
  const text = field.current;
  const lastLine = text && !text.value.slice(text.selectionEnd).includes('\n');

  if (
    mode === 'normal' &&
    !pending &&
    event.key === 'j' &&
    plain(event) &&
    lastLine &&
    target instanceof Element &&
    target.matches('.cm-content') &&
    focusPane(target, 'down')
  ) {
    event.preventDefault();
    event.stopPropagation();
  }
};
