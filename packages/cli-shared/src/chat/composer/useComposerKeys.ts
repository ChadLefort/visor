import type { KeyEvent, TextareaRenderable } from '@opentui/core';
import type { RefObject } from 'react';
import { useState } from 'react';

import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { useChatStore } from '../screen/store';
import type { Suggestion, SuggestionSources } from '../suggestions/suggestions';
import { useSuggestMenu } from '../suggestions/useSuggestMenu';
import { createVimKeys } from './vim-keys';

type ComposerKeysOptions = {
  box: RefObject<TextareaRenderable | null>;
  draftKey: string;
  text: string;
  cursor: number;
  sources: SuggestionSources;
  replies: readonly string[];
  onSend: (text: string) => void;
  onEscape: () => void;
  onUp: () => void;
};

const nextReply = (replies: readonly string[], text: string) =>
  replies[(replies.indexOf(text) + 1) % replies.length] ?? '';

const isModified = ({ ctrl, meta, name }: KeyEvent) => (ctrl || meta) && name !== 'r';

export const useComposerKeys = ({
  box,
  draftKey,
  text,
  cursor,
  sources,
  replies,
  onSend,
  onEscape,
  onUp,
}: ComposerKeysOptions) => {
  const store = useChatStore();
  const [vim] = useState(createVimKeys);
  const setText = (next: string) => store.getState().draft(draftKey, next);

  const pick = ({ pick: picked }: Suggestion) => {
    if ('text' in picked) return setText(picked.text);

    setText('');
    picked.run();
  };

  const send = () => {
    if (!text.trim()) return;

    setText('');
    onSend(text.trim());
  };

  const menu = useSuggestMenu({ text, cursor, sources, onPick: pick });

  const normalKey = (event: KeyEvent, key: string) => {
    if (isModified(event)) return false;

    const { setMode, setLeader } = store.getState();

    if (key === 'escape') onEscape();
    else if (key === 'return') send();
    else if (key === 'space') setLeader(true);
    else if (key === '/' && !text) {
      setMode('insert');
      setText('/');
    } else if (box.current) {
      vim(key, box.current, { insert: () => setMode('insert'), leave: onUp });
    }

    return true;
  };

  usePaneKeys('composer', (event) => {
    const key = keyName(event);

    if (menu.onKey(key)) return true;

    if (key === 'tab' && replies.length) {
      setText(nextReply(replies, text));

      return true;
    }

    if (store.getState().mode === 'normal') return normalKey(event, key);

    if (key === 'escape') store.getState().setMode('normal');
    else if (key === 'return') send();
    else if (key === 'up' && !text) onUp();
    else return false;

    return true;
  });

  return { items: menu.items, selected: menu.selected, pick, send };
};
