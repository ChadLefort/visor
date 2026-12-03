import { useDebouncedState } from '@tanstack/react-pacer/debouncer';
import { useQuery } from '@tanstack/react-query';
import { codeSearchOptions } from '@visor/editor/queries';
import { MAX_FILE_MENTIONS } from '@visor/shared/code/file-mentions';
import type { FileMention } from '@visor/shared/code/file-mentions';
import { findMentions } from '@visor/shared/composer/mentions';
import type { Mention, MentionSources } from '@visor/shared/composer/mentions';
import { MENTION_SEARCH_WAIT } from '@visor/shared/search';
import { matchesAction } from '@visor/ui/keys/keymap';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';

import type { ComposerField } from '../composer/ComposerEditor';
import { agentBefore, mentionOptions, rankFiles } from './mention-options';
import type { MentionOption } from './mention-options';
import { bareMention, mentionQuery, replaceMentionQuery } from './mention-query';
import type { MentionQuery } from './mention-query';

export type ComposerMentions = {
  folder?: string;
  value: FileMention[];
  onChange: Dispatch<SetStateAction<FileMention[]>>;
};

export type MentionItem = MentionOption | Extract<Mention, { kind: 'file' }>;

export const unavailable = (item: MentionItem, limitReached: boolean) =>
  (item.kind === 'file' && limitReached) ||
  (item.kind === 'council' && Boolean(item.council.problem));

const NO_SOURCES: MentionSources = { instances: [], models: [] };

export const mentionedFiles = (content: string, files: FileMention[]) => {
  const named = new Set(
    findMentions(content, { ...NO_SOURCES, files: files.map((file) => file.path) }).map(
      ({ mention }) => (mention.kind === 'file' ? mention.path : ''),
    ),
  );

  return files.filter((file) => named.has(file.path));
};

const useMentionSearch = (
  directory: string | undefined,
  query: string | undefined,
  open: boolean,
) => {
  const search = JSON.stringify([directory, query]);

  const [settled, settle] = useDebouncedState<string | undefined>(undefined, {
    // Only the devtools read a key, and each keyed instance keeps a listener for them.
    key: import.meta.env.DEV ? 'file-mention-search' : undefined,
    wait: MENTION_SEARCH_WAIT,
    enabled: open,
  });

  useEffect(() => {
    if (open) settle(search);
  }, [search, open, settle]);

  const result = useQuery({
    ...codeSearchOptions(directory ?? '', 'files', query ?? ''),
    enabled: open && settled === search,
    placeholderData: undefined,
  });

  const ready = open && settled === search;

  return {
    files: ready && result.data?.mode === 'files' ? result.data.files.slice(0, 20) : [],
    loading: open && (!ready || result.isFetching),
    error: ready ? result.error : null,
  };
};

const useMentionCaret = (content: string, field: RefObject<ComposerField | null>) => {
  const pending = useRef<{ content: string; cursor: number } | undefined>(undefined);

  useLayoutEffect(() => {
    const next = pending.current;

    if (!next || next.content !== content) return;

    pending.current = undefined;
    field.current?.setSelectionRange(next.cursor, next.cursor);
  }, [content, field]);

  return (next: { content: string; cursor: number }) => {
    pending.current = next;
  };
};

const useMentionNavigation = (
  open: boolean,
  count: number,
  choose: (index: number) => void,
  dismiss: () => void,
) => {
  const [highlighted, setHighlighted] = useState(0);
  const activeIndex = Math.min(highlighted, count - 1);

  const onKeyDown = (event: KeyboardEvent) => {
    if (!open || event.isComposing) return false;

    const bare = !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
    const next = (bare && event.key === 'ArrowDown') || matchesAction(event, 'picker.next');
    const previous = (bare && event.key === 'ArrowUp') || matchesAction(event, 'picker.previous');

    if (next || previous) {
      setHighlighted((index) => {
        if (!count) return 0;

        return (Math.min(index, count - 1) + (next ? 1 : -1) + count) % count;
      });
    } else if ((bare && event.key === 'Escape') || matchesAction(event, 'picker.close')) {
      dismiss();
    } else if (bare && (event.key === 'Enter' || event.key === 'Tab')) {
      if (activeIndex >= 0) choose(activeIndex);
    } else return false;

    event.preventDefault();

    return true;
  };

  return { activeIndex, onKeyDown, setHighlighted };
};

const useMentionTrigger = (content: string, typing: boolean) => {
  const [selection, setSelection] = useState({ start: content.length, end: content.length });
  const [dismissed, setDismissed] = useState<string>();
  const mention = typing ? mentionQuery(content, selection.start, selection.end) : undefined;
  const identity = mention && JSON.stringify([content, selection.start, selection.end]);
  const active = mention && dismissed !== identity ? mention : undefined;

  return { mention: active, dismiss: () => setDismissed(identity), selection, setSelection };
};

type Selection = { start: number; end: number };

const useModelStep = (content: string, typing: boolean, selection: Selection) => {
  const [anchor, setAnchor] = useState<{ content: string; at: number }>();

  if (anchor && anchor.content !== content) setAnchor(undefined);

  const shown =
    typing &&
    anchor?.content === content &&
    selection.start === anchor.at &&
    selection.end === anchor.at;

  return {
    query: shown ? { from: anchor.at, to: anchor.at, query: '' } : undefined,
    open: (next: { content: string; cursor: number }) =>
      setAnchor({ content: next.content, at: next.cursor }),
    close: () => setAnchor(undefined),
  };
};

const offeredAt = (content: string, mention: MentionQuery | undefined, sources: MentionSources) => {
  if (!mention) return { options: [], step: false };

  const agent = agentBefore(content, mention.from, sources);
  const offered = mentionOptions(mention.query, sources, agent);

  return { ...offered, step: Boolean(offered.levelsOf || offered.modelsFor) };
};

const useMentionInsert = (
  content: string,
  mention: MentionQuery | undefined,
  field: RefObject<ComposerField | null>,
  onChange: (content: string) => void,
) => {
  const restoreCaret = useMentionCaret(content, field);

  return (text: string) => {
    if (!mention) return;

    const next = replaceMentionQuery(content, mention, text);

    field.current?.focus();

    if (next.content === content) return next;

    restoreCaret(next);
    onChange(next.content);

    return next;
  };
};

const useMentionItems = (
  content: string,
  mention: MentionQuery | undefined,
  sources: MentionSources,
  attachments: ComposerMentions | undefined,
) => {
  const directory = attachments?.folder;
  const offered = offeredAt(content, mention, sources);
  const { step } = offered;
  const open = Boolean(mention && (directory || offered.options.length));
  const search = useMentionSearch(directory, mention?.query, open && !step);
  const files = step || !mention ? [] : rankFiles(mention.query, search.files);
  const attached = open && attachments ? mentionedFiles(content, attachments.value) : [];
  const limitReached = attached.length >= MAX_FILE_MENTIONS;

  const items: MentionItem[] = [
    ...offered.options,
    ...files.map((file) => ({ kind: 'file' as const, path: file.path })),
  ];

  return {
    open,
    items,
    levelsOf: offered.levelsOf,
    modelsFor: offered.modelsFor,
    files: Boolean(directory) && !step,
    loading: search.loading && !step,
    error: search.error,
    limitReached,
  };
};

type PickMentionContext = {
  content: string;
  folder: string | undefined;
  limitReached: boolean;
  attachments: ComposerMentions | undefined;
  insert: ReturnType<typeof useMentionInsert>;
  modelStep: ReturnType<typeof useModelStep>;
};

const pickMentionItem = (item: MentionItem | undefined, context: PickMentionContext) => {
  const { content, folder: directory, limitReached, attachments, insert, modelStep } = context;

  if (!item || unavailable(item, limitReached)) return;

  modelStep.close();

  if (item.kind !== 'file') {
    const next = insert(item.insert);

    if (next && (item.kind === 'definition' || item.kind === 'new-agent')) modelStep.open(next);

    return;
  }

  if (!directory) return;

  attachments?.onChange((current) => [
    ...mentionedFiles(content, current).filter((file) => file.path !== item.path),
    { folder: directory, path: item.path },
  ]);
  insert(`@${item.path} `);
};

// Esc on a subagent's models keeps its own, as choosing it does, without a bare `@` left over;
// on the start of a token already there it only closes.
const escapeModelIndex = (
  items: readonly MentionItem[],
  content: string,
  triggerMention: MentionQuery | undefined,
  modelsFor: string | undefined,
) => {
  if (!modelsFor || (triggerMention && !bareMention(content, triggerMention))) return -1;

  return items.findIndex((item) => item.kind === 'own-model');
};

type MentionMenuOptions = {
  files?: ComposerMentions;
  sources?: MentionSources;
  content: string;
  field: RefObject<ComposerField | null>;
  onChange: (content: string) => void;
  typing: boolean;
};

export const useMentionMenu = (options: MentionMenuOptions) => {
  const { files: attachments, sources = NO_SOURCES, content, field, onChange, typing } = options;
  const menuId = useId();
  const directory = attachments?.folder;
  const trigger = useMentionTrigger(content, typing);
  const modelStep = useModelStep(content, typing, trigger.selection);
  const mention = trigger.mention ?? modelStep.query;
  const listed = useMentionItems(content, mention, sources, attachments);
  const { open, items, limitReached } = listed;
  const insert = useMentionInsert(content, mention, field, onChange);

  const dismiss = () => {
    modelStep.close();
    trigger.dismiss();
  };

  const choose = (index: number) =>
    pickMentionItem(items[index], {
      content,
      folder: directory,
      limitReached,
      attachments,
      insert,
      modelStep,
    });

  const own = escapeModelIndex(items, content, trigger.mention, listed.modelsFor);
  const escape = () => (own >= 0 ? choose(own) : dismiss());
  const navigation = useMentionNavigation(open, items.length, choose, escape);

  const onSelectionChange = (start: number, end: number) => {
    trigger.setSelection({ start, end });
    navigation.setHighlighted(0);
  };

  const active = open ? items[navigation.activeIndex] : undefined;

  return {
    menuId,
    ...listed,
    active,
    popup: open
      ? { id: menuId, active: active && `${menuId}-${navigation.activeIndex}` }
      : undefined,
    activeIndex: navigation.activeIndex,
    choose,
    dismiss,
    onKeyDown: navigation.onKeyDown,
    onSelectionChange,
  };
};
