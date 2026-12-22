import type { KeyEvent, TextareaRenderable } from '@opentui/core';
import { useToast } from '@visor/cli-shared/components/Toast';
import { MAX_MESSAGE_LENGTH } from '@visor/shared/chats/messages';
import type { FileMention } from '@visor/shared/code/file-mentions';
import { mentionedFiles } from '@visor/shared/composer/mention-options';
import { IMAGE_PROBLEMS, MAX_IMAGES } from '@visor/shared/images/attachments';
import type { RefObject } from 'react';
import { useState } from 'react';

import { useRun } from '../conversation/useRun';
import { withoutLast } from '../images/draft-image';
import { imageAttacher } from '../images/image-attacher';
import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { imagesWith } from '../screen/drafts';
import { useChat, useChatStore } from '../screen/store';
import type { SuggestionSources } from '../suggestions/suggestions';
import type { Offer } from '../suggestions/useOffer';
import { useSuggestMenu } from '../suggestions/useSuggestMenu';
import { cursorIndex, formatDraft, placeDraft } from './draft-edits';
import type { DraftEdit } from './draft-edits';
import { isShell } from './shell-mode';
import { TOO_LONG } from './usePaste';
import { createVimKeys } from './vim-keys';

type ComposerKeysOptions = {
  box: RefObject<TextareaRenderable | null>;
  draftKey: string;
  text: string;
  cursor: number;
  sources: SuggestionSources;
  offer?: Offer;
  blank?: boolean;
  takesImages?: boolean;
  onSend: (text: string, files: FileMention[]) => boolean | void;
  onLeave: () => void;
  onUp: () => void;
};

const nextReply = (replies: readonly string[], text: string) =>
  replies[(replies.indexOf(text) + 1) % replies.length] ?? '';

const isModified = ({ ctrl, meta, name }: KeyEvent) => (ctrl || meta) && name !== 'r';

type NormalKeysOptions = Pick<ComposerKeysOptions, 'box' | 'onLeave' | 'onUp'> & {
  place: (next: DraftEdit) => void;
  send: () => void;
};

const useNormalKeys = ({ box, place, send, onLeave, onUp }: NormalKeysOptions) => {
  const store = useChatStore();
  const [vim] = useState(createVimKeys);

  return (event: KeyEvent, key: string) => {
    if (isModified(event)) return false;

    const { setMode, setLeader } = store.getState();

    if (key === 'escape') onLeave();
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

type ReplyKeysOptions = Pick<ComposerKeysOptions, 'draftKey' | 'offer'>;

const useReplyKeys = ({ draftKey, offer }: ReplyKeysOptions, place: (next: DraftEdit) => void) => {
  const store = useChatStore();

  return (key: string, typed: string) => {
    if (key === 'alt+s') store.getState().stash(draftKey);
    else if (key === 'ctrl+x' && offer) offer.dismiss();
    else if (key === 'tab' && offer) {
      const reply = nextReply(offer.replies, typed);

      place({ content: reply, cursor: reply.length });
    } else return false;

    return true;
  };
};

type InsertKeysOptions = Pick<ComposerKeysOptions, 'box' | 'onLeave' | 'onUp'> & {
  place: (next: DraftEdit) => void;
  send: () => void;
};

const useInsertKeys = ({ box, place, send, onLeave, onUp }: InsertKeysOptions) => {
  const store = useChatStore();

  const format = (key: string) => {
    const next = box.current && formatDraft(box.current, key);

    if (next) place(next);

    return Boolean(next);
  };

  return (key: string) => {
    const { vim, setMode } = store.getState();

    if (key === 'escape') {
      if (vim) setMode('normal');
      else onLeave();
    } else if (key === 'return') send();
    else if (key === 'up' && !box.current?.plainText) onUp();
    else return format(key);

    return true;
  };
};

type ImageKeysOptions = Pick<ComposerKeysOptions, 'box' | 'draftKey' | 'takesImages'>;

const useImageKeys = ({ box, draftKey, takesImages }: ImageKeysOptions) => {
  const store = useChatStore();
  const run = useRun();

  return (key: string) => {
    const current = box.current;

    if (!takesImages || !current || isShell(current.plainText)) return false;

    if (key === 'ctrl+v') {
      run(imageAttacher(store, draftKey).clipboard);

      return true;
    }

    const { images, changeImages } = store.getState();
    const atStart = cursorIndex(current) === 0 && !current.hasSelection();

    if (key !== 'backspace' || !atStart || !images[draftKey]?.length) return false;

    changeImages(draftKey, withoutLast);

    return true;
  };
};

const useSendDraft = (
  { box, draftKey, blank, onSend }: ComposerKeysOptions,
  place: (next: DraftEdit) => void,
) => {
  const store = useChatStore();
  const { toast } = useToast();

  return () => {
    const { files, images } = store.getState();
    const content = box.current?.plainText.trim() ?? '';
    const attached = imagesWith(content, images[draftKey]).length;

    if (!content && !blank && !attached) return;

    if (content.length > MAX_MESSAGE_LENGTH) return toast(TOO_LONG, 'error');

    if (attached > MAX_IMAGES) return toast(IMAGE_PROBLEMS.count, 'error');

    place({ content: '', cursor: 0 });

    const kept = onSend(content, mentionedFiles(content, files[draftKey] ?? []));

    if (kept === false) place({ content, cursor: content.length });
  };
};

export const useComposerKeys = (options: ComposerKeysOptions) => {
  const { box, draftKey, text, cursor, sources, onLeave, onUp } = options;
  const store = useChatStore();

  const place = (next: DraftEdit) => {
    if (box.current) placeDraft(box.current, next);

    store.getState().draft(draftKey, next.content);
  };

  const send = useSendDraft(options, place);
  const replyKey = useReplyKeys(options, place);
  const imageKey = useImageKeys(options);
  const typing = useChat((state) => state.mode === 'insert');
  const menu = useSuggestMenu({ draftKey, text, cursor, typing, sources, place });

  const normalKey = useNormalKeys({ box, place, send, onLeave, onUp });
  const insertKey = useInsertKeys({ box, place, send, onLeave, onUp });

  usePaneKeys('composer', (event) => {
    const key = keyName(event);
    const typed = box.current?.plainText ?? '';

    if (typed === text && menu.onKey(key)) return true;

    if (replyKey(key, typed)) return true;

    if (imageKey(key)) return true;

    return store.getState().mode === 'normal' ? normalKey(event, key) : insertKey(key);
  });

  return { items: menu.items, selected: menu.selected, pick: menu.pick, send };
};
