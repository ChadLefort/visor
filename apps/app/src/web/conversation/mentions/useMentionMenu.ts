import { useDebouncedState } from '@tanstack/react-pacer/debouncer';
import { useQuery } from '@tanstack/react-query';
import { codeSearchOptions } from '@visor/editor/queries';
import { type FileMention, MAX_FILE_MENTIONS } from '@visor/shared/code/file-mentions';
import { findMentions, type Mention, type MentionSources } from '@visor/shared/mentions';
import { MENTION_SEARCH_WAIT } from '@visor/shared/search';
import { matchesAction } from '@visor/ui/keys/keymap';
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import type { ComposerField } from '../composer/ComposerEditor';
import { agentBefore, type MentionOption, mentionOptions, rankFiles } from './mention-options';
import { bareMention, type MentionQuery, mentionQuery, replaceMentionQuery } from './mention-query';

export type ComposerMentions = {
  folder?: string;
  value: FileMention[];
  onChange: Dispatch<SetStateAction<FileMention[]>>;
};

/** A row of the @ menu: an instance, a model or one of the project's files. */
export type MentionItem = MentionOption | Extract<Mention, { kind: 'file' }>;

/** A file past the limit, or a council whose file has a mistake, shows but can't be picked. */
export const unavailable = (item: MentionItem, limitReached: boolean) =>
  (item.kind === 'file' && limitReached) ||
  (item.kind === 'council' && Boolean(item.council.problem));

const NO_SOURCES: MentionSources = { instances: [], models: [] };

/** The attached files a message still mentions; deleting a file's chip drops the file. */
export const mentionedFiles = (content: string, files: FileMention[]) => {
  const named = new Set(
    findMentions(content, { ...NO_SOURCES, files: files.map((file) => file.path) }).map(
      ({ mention }) => (mention.kind === 'file' ? mention.path : ''),
    ),
  );

  return files.filter((file) => named.has(file.path));
};

const useMentionSearch = (folder: string | undefined, query: string | undefined, open: boolean) => {
  const search = JSON.stringify([folder, query]);

  // Closing drops a search still waiting, as it's no longer what's being looked for.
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
    ...codeSearchOptions(folder ?? '', 'files', query ?? ''),
    enabled: open && settled === search,
    // Never select results for a previous query, even within the same folder.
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
  // Only a mention being typed needs the draft's identity, not every keystroke.
  const identity = mention && JSON.stringify([content, selection.start, selection.end]);
  const active = mention && dismissed !== identity ? mention : undefined;

  return { mention: active, dismiss: () => setDismissed(identity), selection, setSelection };
};

type Selection = { start: number; end: number };

/**
 * The model step after picking a subagent: menu state anchored just after its chip rather than
 * text, so typing the assignment straight away closes it and goes into the text as usual.
 */
const useModelStep = (content: string, typing: boolean, selection: Selection) => {
  const [anchor, setAnchor] = useState<{ content: string; at: number }>();

  // Any edit closes it for good, and the caret anywhere else hides it.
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

// What the menu offers at the query: after picking a model or a subagent, only what comes next,
// without the project's files.
const offeredAt = (content: string, mention: MentionQuery | undefined, sources: MentionSources) => {
  if (!mention) return { options: [], step: false };

  const agent = agentBefore(content, mention.from, sources);
  const offered = mentionOptions(mention.query, sources, agent);

  return { ...offered, step: Boolean(offered.levelsOf || offered.modelsFor) };
};

// Puts a pick in place of the query, with the caret after it.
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

    // Its own model after a picked subagent changes nothing.
    if (next.content === content) return next;

    restoreCaret(next);
    onChange(next.content);

    return next;
  };
};

type MentionMenuOptions = {
  files?: ComposerMentions;
  /** Instances and models to mention; without them, only the project's files. */
  sources?: MentionSources;
  content: string;
  field: RefObject<ComposerField | null>;
  onChange: (content: string) => void;
  /** False in Vim's normal mode, where the cursor resting after an @ isn't typing a mention. */
  typing: boolean;
};

/**
 * The @ menu: linked instances, models and the project's files, each chosen into the text as a
 * mention. A model leaves the menu open on its thinking levels.
 */
export const useMentionMenu = ({
  files: attachments,
  sources = NO_SOURCES,
  content,
  field,
  onChange,
  typing,
}: MentionMenuOptions) => {
  const menuId = useId();
  const folder = attachments?.folder;
  const trigger = useMentionTrigger(content, typing);
  const modelStep = useModelStep(content, typing, trigger.selection);
  const mention = trigger.mention ?? modelStep.query;
  const offered = offeredAt(content, mention, sources);
  const { step } = offered;
  const open = Boolean(mention && (folder || offered.options.length));
  const search = useMentionSearch(folder, mention?.query, open && !step);
  const files = step || !mention ? [] : rankFiles(mention.query, search.files);
  // Read over the whole draft, so only while the menu shows the limit.
  const attached = open && attachments ? mentionedFiles(content, attachments.value) : [];
  const limitReached = attached.length >= MAX_FILE_MENTIONS;

  const items: MentionItem[] = [
    ...offered.options,
    ...files.map((file) => ({ kind: 'file' as const, path: file.path })),
  ];

  const insert = useMentionInsert(content, mention, field, onChange);

  const dismiss = () => {
    modelStep.close();
    trigger.dismiss();
  };

  const choose = (index: number) => {
    const item = items[index];

    if (!item || unavailable(item, limitReached)) return;

    modelStep.close();

    if (item.kind !== 'file') {
      const next = insert(item.insert);

      // A subagent goes on to the model it runs on.
      if (next && (item.kind === 'definition' || item.kind === 'new-agent')) modelStep.open(next);

      return;
    }

    if (!folder) return;

    // Files whose chips were deleted go, so they don't count against the limit.
    attachments?.onChange((current) => [
      ...mentionedFiles(content, current).filter((file) => file.path !== item.path),
      { folder, path: item.path },
    ]);
    insert(`@${item.path} `);
  };

  // Esc on a subagent's models keeps its own, as choosing it does, without a bare `@` left over;
  // on the start of a token already there it only closes.
  const keepsOwn = !trigger.mention || bareMention(content, trigger.mention);
  const own = items.findIndex((item) => item.kind === 'own-model');
  const escape = () => (offered.modelsFor && keepsOwn && own >= 0 ? choose(own) : dismiss());
  const navigation = useMentionNavigation(open, items.length, choose, escape);

  const onSelectionChange = (start: number, end: number) => {
    trigger.setSelection({ start, end });
    navigation.setHighlighted(0);
  };

  const active = open ? items[navigation.activeIndex] : undefined;

  return {
    menuId,
    open,
    items,
    levelsOf: offered.levelsOf,
    modelsFor: offered.modelsFor,
    files: Boolean(folder) && !step,
    loading: search.loading && !step,
    error: search.error,
    active,
    popup: open
      ? { id: menuId, active: active && `${menuId}-${navigation.activeIndex}` }
      : undefined,
    activeIndex: navigation.activeIndex,
    limitReached,
    choose,
    dismiss,
    onKeyDown: navigation.onKeyDown,
    onSelectionChange,
  };
};
