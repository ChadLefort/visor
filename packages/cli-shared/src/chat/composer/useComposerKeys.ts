import type { KeyEvent, TextareaRenderable } from '@opentui/core';
import type { FileMention } from '@visor/shared/code/file-mentions';
import { mentionedFiles } from '@visor/shared/composer/mention-options';
import type { RefObject } from 'react';
import { useState } from 'react';

import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { useChat, useChatStore } from '../screen/store';
import type { SuggestionSources } from '../suggestions/suggestions';
import { useSuggestMenu } from '../suggestions/useSuggestMenu';
import { formatDraft, placeDraft } from './draft-edits';
import type { DraftEdit } from './draft-edits';
import { createVimKeys } from './vim-keys';

type ComposerKeysOptions = {
  box: RefObject<TextareaRenderable | null>;
  draftKey: string;
  text: string;
  cursor: number;
  sources: SuggestionSources;
  replies: readonly string[];
  blank: boolean;
  onSend: (text: string, files: FileMention[]) => boolean | void;
  onEscape: () => void;
  onUp: () => void;
};

const nextReply = (replies: readonly string[], text: string) =>
  replies[(replies.indexOf(text) + 1) % replies.length] ?? '';

const isModified = ({ ctrl, meta, name }: KeyEvent) => (ctrl || meta) && name !== 'r';

type NormalKeysOptions = Pick<ComposerKeysOptions, 'box' | 'onEscape' | 'onUp'> & {
  place: (next: DraftEdit) => void;
  send: () => void;
};

const useNormalKeys = ({ box, place, send, onEscape, onUp }: NormalKeysOptions) => {
  const store = useChatStore();
  const [vim] = useState(createVimKeys);

  return (event: KeyEvent, key: string) => {
    if (isModified(event)) return false;

    const { setMode, setLeader } = store.getState();

    if (key === 'escape') onEscape();
    else if (key === 'return') send();
    else if (key === 'space') setLeader(true);
    else if (key === '/' && !box.current?.plainText) {
      setMode('insert');
      place({ content: '/', cursor: 1 });
    } else if (box.current) {
      vim(key, box.current, { insert: () => setMode('insert'), leave: onUp });
    }

    return true;
  };
};

export const useComposerKeys = ({
  box,
  draftKey,
  text,
  cursor,
  sources,
  replies,
  blank,
  onSend,
  onEscape,
  onUp,
}: ComposerKeysOptions) => {
  const store = useChatStore();

  const place = (next: DraftEdit) => {
    if (box.current) placeDraft(box.current, next);

    store.getState().draft(draftKey, next.content);
  };

  const send = () => {
    const content = box.current?.plainText.trim() ?? '';

    if (!content && !blank) return;

    place({ content: '', cursor: 0 });

    const kept = onSend(content, mentionedFiles(content, store.getState().files[draftKey] ?? []));

    if (kept === false) place({ content, cursor: content.length });
  };

  const typing = useChat((state) => state.mode === 'insert');
  const menu = useSuggestMenu({ draftKey, text, cursor, typing, sources, place });

  const normalKey = useNormalKeys({ box, place, send, onEscape, onUp });

  const format = (key: string) => {
    const next = box.current && formatDraft(box.current, key);

    if (next) place(next);

    return Boolean(next);
  };

  usePaneKeys('composer', (event) => {
    const key = keyName(event);
    const typed = box.current?.plainText ?? '';

    if (typed === text && menu.onKey(key)) return true;

    if (key === 'alt+s') {
      store.getState().stash(draftKey);

      return true;
    }

    if (key === 'tab' && replies.length) {
      const reply = nextReply(replies, typed);

      place({ content: reply, cursor: reply.length });

      return true;
    }

    if (store.getState().mode === 'normal') return normalKey(event, key);

    if (key === 'escape') store.getState().setMode('normal');
    else if (key === 'return') send();
    else if (key === 'up' && !typed) onUp();
    else return format(key);

    return true;
  });

  return { items: menu.items, selected: menu.selected, pick: menu.pick, send };
};
