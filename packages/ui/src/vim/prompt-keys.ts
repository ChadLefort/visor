// Lightweight one-line Vim key handler to avoid pulling CodeMirror's Vim into the initial bundle.

import { PROMPT_KEYS } from '@visor/shared/vim/prompt-vim';
import type { PromptMode } from '@visor/shared/vim/prompt-vim';

export type PromptKind = 'picker' | 'field';

export type PromptState = {
  text: string;
  cursor: number;
  mode: PromptMode;
  pending: string;
  anchor?: number;
};

export type PromptAction =
  | { kind: 'move'; motion: 'down' | 'up' | 'first' | 'last'; count?: number }
  | { kind: 'close' }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'yank'; text: string };

export type PromptKeyResult = {
  state: PromptState;
  claim: boolean;
  action?: PromptAction;
};

const LEAVE_INSERT = new Set<string>([PROMPT_KEYS.escape, PROMPT_KEYS.leave]);

const RESULT_MOVES: Record<string, 'down' | 'up' | 'last'> = {
  j: 'down',
  k: 'up',
  [PROMPT_KEYS.down]: 'down',
  [PROMPT_KEYS.up]: 'up',
  G: 'last',
};

const kindOf = (character: string | undefined) => {
  if (character === undefined || /\s/.test(character)) return 0;

  return /\w/.test(character) ? 1 : 2;
};

const nextWord = (text: string, at: number) => {
  let index = at;
  const kind = kindOf(text[index]);

  if (kind) while (index < text.length && kindOf(text[index]) === kind) index += 1;

  while (index < text.length && kindOf(text[index]) === 0) index += 1;

  return index;
};

const previousWord = (text: string, at: number) => {
  let index = at;

  while (index > 0 && kindOf(text[index - 1]) === 0) index -= 1;

  const kind = kindOf(text[index - 1]);

  while (index > 0 && kind && kindOf(text[index - 1]) === kind) index -= 1;

  return index;
};

const wordEnd = (text: string, at: number) => {
  let index = at + 1;

  while (index < text.length && kindOf(text[index]) === 0) index += 1;

  const kind = kindOf(text[index]);

  while (index + 1 < text.length && kindOf(text[index + 1]) === kind) index += 1;

  return Math.min(index, Math.max(0, text.length - 1));
};

const repeat = (count: number, at: number, step: (at: number) => number) => {
  let index = at;

  for (let time = 0; time < count; time += 1) index = step(index);

  return index;
};

const motionTo = (text: string, cursor: number, key: string, count: number) => {
  switch (key) {
    case 'h':
    case PROMPT_KEYS.left:
    case PROMPT_KEYS.backspace:
      return { to: Math.max(0, cursor - count) };
    case 'l':
    case PROMPT_KEYS.right:
      return { to: Math.min(text.length, cursor + count) };
    case '0':
    case '^':
      return { to: 0 };
    case '$':
      return { to: text.length, inclusive: true };
    case 'w':
      return { to: repeat(count, cursor, (at) => nextWord(text, at)) };
    case 'b':
      return { to: repeat(count, cursor, (at) => previousWord(text, at)) };
    case 'e':
      return { to: repeat(count, cursor, (at) => wordEnd(text, at)), inclusive: true };
    default:
      return undefined;
  }
};

const wordObject = (text: string, cursor: number, around: boolean) => {
  const kind = kindOf(text[cursor]);
  let from = cursor;
  let to = cursor;

  while (from > 0 && kindOf(text[from - 1]) === kind) from -= 1;

  while (to < text.length && kindOf(text[to]) === kind) to += 1;

  if (!around) return { from, to };

  const after = to;

  while (to < text.length && kindOf(text[to]) === 0) to += 1;

  if (to === after) while (from > 0 && kindOf(text[from - 1]) === 0) from -= 1;

  return { from, to };
};

const normalCursor = (text: string, at: number) => Math.max(0, Math.min(at, text.length - 1));

const done = (state: PromptState, next: Partial<PromptState>, action?: PromptAction) => {
  const merged = { ...state, pending: '', ...next };

  const cursor =
    merged.mode === 'insert' ? merged.cursor : normalCursor(merged.text, merged.cursor);

  return { state: { ...merged, cursor }, claim: true, ...(action ? { action } : {}) };
};

const remove = (state: PromptState, from: number, to: number, insert: boolean) =>
  done(state, {
    text: state.text.slice(0, from) + state.text.slice(to),
    cursor: from,
    mode: insert ? 'insert' : 'normal',
  });

const operate = (state: PromptState, operator: string, target: string, count: number) => {
  const { text, cursor } = state;
  const insert = operator === 'c';

  if (target === operator) return remove(state, 0, text.length, insert);

  const object = /^([ia])w$/.exec(target);

  if (object) {
    const { from, to } = wordObject(text, cursor, object[1] === 'a');

    return remove(state, from, to, insert);
  }

  // cw changes to the end of the word, as Vim's does, rather than up to the next.
  const key = insert && target === 'w' && kindOf(text[cursor]) ? 'e' : target;
  const motion = motionTo(text, cursor, key, count);

  if (!motion) return undefined;

  const end = motion.inclusive ? Math.min(text.length, motion.to + 1) : motion.to;

  return remove(state, Math.min(cursor, end), Math.max(cursor, end), insert);
};

const command = (state: PromptState, key: string, count: number) => {
  const { text, cursor } = state;

  switch (key) {
    case 'i':
      return done(state, { mode: 'insert' });
    case 'a':
      return done(state, { mode: 'insert', cursor: Math.min(text.length, cursor + 1) });
    case 'I':
      return done(state, { mode: 'insert', cursor: 0 });
    case 'A':
      return done(state, { mode: 'insert', cursor: text.length });
    case 'x':
      return remove(state, cursor, Math.min(text.length, cursor + count), false);
    case 'X':
      return remove(state, Math.max(0, cursor - count), cursor, false);
    case 's':
      return remove(state, cursor, Math.min(text.length, cursor + count), true);
    case 'S':
      return remove(state, 0, text.length, true);
    case 'D':
      return remove(state, cursor, text.length, false);
    case 'C':
      return remove(state, cursor, text.length, true);
    case 'v':
      return done(state, { mode: 'visual', anchor: cursor });
    case 'V':
      return done(state, { mode: 'visual-line', anchor: cursor });
    case 'u':
      return done(state, {}, { kind: 'undo' });
    case PROMPT_KEYS.redo:
      return done(state, {}, { kind: 'redo' });
    default:
      return undefined;
  }
};

const COMMAND = /^(?<count>[1-9]\d*)?(?:(?<operator>[dc])(?<inner>[1-9]\d*)?)?(?<rest>.*)$/;

const startsCommand = (operator: string | undefined, rest: string) =>
  rest === '' || (!operator && rest === 'g') || (Boolean(operator) && /^[ia]$/.test(rest));

const resultKey = (state: PromptState, key: string, count: number | undefined) => {
  const quiet = !state.pending;

  if (quiet && (key === PROMPT_KEYS.escape || key === 'q')) {
    return done(state, {}, { kind: 'close' });
  }

  // Enter opens the highlighted row, which Autocomplete does on its own.
  if (key === PROMPT_KEYS.enter) return { ...done(state, {}), claim: false };

  const move = RESULT_MOVES[key];

  if (move && (quiet || /^\d+$/.test(state.pending))) {
    return done(state, {}, { kind: 'move', motion: move, ...(count ? { count } : {}) });
  }

  return undefined;
};

const firstNonBlank = (text: string) => Math.max(0, text.search(/\S/));

const fieldKey = (state: PromptState, key: string) => {
  const quiet = !state.pending;

  if ((quiet && key === PROMPT_KEYS.escape) || key === PROMPT_KEYS.enter) {
    return { ...done(state, {}), claim: false };
  }

  if ((RESULT_MOVES[key] || key === 'q') && (quiet || /^\d+$/.test(state.pending))) {
    return done(state, key === 'G' ? { cursor: firstNonBlank(state.text) } : {});
  }

  return undefined;
};

const normalKey = (state: PromptState, key: string, kind: PromptKind): PromptKeyResult => {
  const typed = state.pending + key;
  const groups = COMMAND.exec(typed)?.groups ?? {};
  const { operator, rest = '' } = groups;
  const given = Number(groups.count ?? 1) * Number(groups.inner ?? 1);
  const count = groups.count || groups.inner ? given : undefined;

  const result =
    !operator && (kind === 'picker' ? resultKey(state, key, count) : fieldKey(state, key));

  if (result) return result;

  if (key === PROMPT_KEYS.escape) return done(state, {});

  if (!operator && rest === 'gg') {
    return kind === 'picker'
      ? done(state, {}, { kind: 'move', motion: 'first', ...(count ? { count } : {}) })
      : done(state, { cursor: firstNonBlank(state.text) });
  }

  if (startsCommand(operator, rest)) return { state: { ...state, pending: typed }, claim: true };

  if (operator) return operate(state, operator, rest, given) ?? done(state, {});

  const motion = motionTo(state.text, state.cursor, rest, given);

  if (motion) return done(state, { cursor: motion.to });

  return command(state, rest, given) ?? done(state, {});
};

const isVisual = (mode: PromptMode): mode is 'visual' | 'visual-line' => mode.startsWith('visual');

const selected = ({ text, cursor, anchor = cursor, mode }: PromptState) =>
  mode === 'visual-line'
    ? { from: 0, to: text.length }
    : { from: Math.min(cursor, anchor), to: Math.min(text.length, Math.max(cursor, anchor) + 1) };

const VISUAL_KEYS: Record<string, 'visual' | 'visual-line'> = { v: 'visual', V: 'visual-line' };

const VISUAL = /^(?<count>[1-9]\d*)?(?<rest>.*)$/;

const visualKey = (state: PromptState, key: string): PromptKeyResult => {
  const typed = state.pending + key;
  const { count, rest = '' } = VISUAL.exec(typed)?.groups ?? {};
  const { text, cursor, anchor = cursor, mode } = state;

  if (LEAVE_INSERT.has(key)) return done(state, { mode: 'normal' });

  if (rest === '') return { state: { ...state, pending: typed }, claim: true };

  const switched = VISUAL_KEYS[rest];

  if (switched) return done(state, { mode: switched === mode ? 'normal' : switched });

  const { from, to } = selected(state);

  switch (rest) {
    case 'o':
      return done(state, { cursor: anchor, anchor: cursor });
    case 'y':
      return done(
        state,
        { mode: 'normal', cursor: from },
        { kind: 'yank', text: text.slice(from, to) },
      );
    case 'd':
    case 'x':
      return remove(state, from, to, false);
    case 'c':
    case 's':
      return remove(state, from, to, true);
    default: {
      const motion = motionTo(text, cursor, rest, Number(count ?? 1));

      return done(state, motion ? { cursor: motion.to } : {});
    }
  }
};

export const promptKey = (
  state: PromptState,
  key: string,
  kind: PromptKind = 'picker',
): PromptKeyResult | undefined => {
  if (state.mode === 'normal') return normalKey(state, key, kind);

  if (isVisual(state.mode)) return visualKey(state, key);

  if (!LEAVE_INSERT.has(key)) return undefined;

  return done(state, { mode: 'normal', cursor: state.cursor - 1 });
};

export const promptSelection = (state: PromptState): [number, number, 'forward' | 'backward'] => {
  const { text, cursor, anchor = cursor, mode } = state;

  if (isVisual(mode)) {
    const { from, to } = selected(state);

    return [from, to, cursor < anchor ? 'backward' : 'forward'];
  }

  return mode === 'normal' && cursor < text.length
    ? [cursor, cursor + 1, 'forward']
    : [cursor, cursor, 'forward'];
};
