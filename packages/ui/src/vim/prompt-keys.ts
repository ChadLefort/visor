// Vim's keys for a one-line prompt, like Telescope's: normal mode edits the text with a few motions
// and operators, and in a picker moves through the results with j, k, gg and G. A plain text field
// has no results, so there those keys stay on its one line. A whole Vim, like the boxes' CodeMirror
// one, would put an editor in the first page load for one line.

export type PromptMode = 'insert' | 'normal';

/** A picker's prompt, over its results, or a plain text field. */
export type PromptKind = 'picker' | 'field';

export type PromptState = { text: string; cursor: number; mode: PromptMode; pending: string };

export type PromptAction =
  | { kind: 'move'; motion: 'down' | 'up' | 'first' | 'last'; count?: number }
  | { kind: 'close' }
  | { kind: 'undo' }
  | { kind: 'redo' };

export type PromptKeyResult = {
  state: PromptState;
  /** Whether the key stays here, rather than going on to the results, like Enter opening one. */
  claim: boolean;
  action?: PromptAction;
};

const LEAVE_INSERT = new Set(['Escape', '<C-[>']);

const RESULT_MOVES: Record<string, 'down' | 'up' | 'last'> = {
  j: 'down',
  k: 'up',
  ArrowDown: 'down',
  ArrowUp: 'up',
  G: 'last',
};

// Spaces, word characters and punctuation, which w, b and e treat as three kinds of run.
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

// Where a motion goes, and for an operator where its range ends: e takes its last character too.
const motionTo = (text: string, cursor: number, key: string, count: number) => {
  switch (key) {
    case 'h':
    case 'ArrowLeft':
    case 'Backspace':
      return { to: Math.max(0, cursor - count) };
    case 'l':
    case 'ArrowRight':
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

// The word under the cursor, and with `around` the spaces after it, or before it at the end.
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
    merged.mode === 'normal' ? normalCursor(merged.text, merged.cursor) : merged.cursor;

  return { state: { ...merged, cursor }, claim: true, ...(action ? { action } : {}) };
};

const remove = (state: PromptState, from: number, to: number, insert: boolean) =>
  done(state, {
    text: state.text.slice(0, from) + state.text.slice(to),
    cursor: from,
    mode: insert ? 'insert' : 'normal',
  });

// d or c with a motion, an object or itself, which takes the whole prompt.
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

// The commands that need no motion.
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
    case 'u':
      return done(state, {}, { kind: 'undo' });
    case '<C-r>':
      return done(state, {}, { kind: 'redo' });
    default:
      return undefined;
  }
};

const COMMAND = /^(?<count>[1-9]\d*)?(?:(?<operator>[dc])(?<inner>[1-9]\d*)?)?(?<rest>.*)$/;

// Keys that only start something: a count, an operator, g or an object's i or a.
const startsCommand = (operator: string | undefined, rest: string) =>
  rest === '' || (!operator && rest === 'g') || (Boolean(operator) && /^[ia]$/.test(rest));

const resultKey = (state: PromptState, key: string, count: number | undefined) => {
  const quiet = !state.pending;

  if (quiet && (key === 'Escape' || key === 'q')) return done(state, {}, { kind: 'close' });

  // Enter opens the highlighted row, which Autocomplete does on its own.
  if (key === 'Enter') return { ...done(state, {}), claim: false };

  const move = RESULT_MOVES[key];

  if (move && (quiet || /^\d+$/.test(state.pending)))
    return done(state, {}, { kind: 'move', motion: move, ...(count ? { count } : {}) });

  return undefined;
};

const firstNonBlank = (text: string) => Math.max(0, text.search(/\S/));

// A plain field's: Esc with nothing half typed and Enter go on, so a search field still clears and
// a form submits, and the keys that would move through results stay on the line.
const fieldKey = (state: PromptState, key: string) => {
  const quiet = !state.pending;

  if ((quiet && key === 'Escape') || key === 'Enter') return { ...done(state, {}), claim: false };

  if ((RESULT_MOVES[key] || key === 'q') && (quiet || /^\d+$/.test(state.pending)))
    return done(state, key === 'G' ? { cursor: firstNonBlank(state.text) } : {});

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

  if (key === 'Escape') return done(state, {});

  if (!operator && rest === 'gg')
    return kind === 'picker'
      ? done(state, {}, { kind: 'move', motion: 'first', ...(count ? { count } : {}) })
      : done(state, { cursor: firstNonBlank(state.text) });

  if (startsCommand(operator, rest)) return { state: { ...state, pending: typed }, claim: true };

  if (operator) return operate(state, operator, rest, given) ?? done(state, {});

  const motion = motionTo(state.text, state.cursor, rest, given);

  if (motion) return done(state, { cursor: motion.to });

  // Anything else is nothing in a prompt, and only clears what was half typed.
  return command(state, rest, given) ?? done(state, {});
};

/** One key in a prompt with Vim on. Nothing comes back for what's typed in insert mode. */
export const promptKey = (
  state: PromptState,
  key: string,
  kind: PromptKind = 'picker',
): PromptKeyResult | undefined => {
  if (state.mode === 'normal') return normalKey(state, key, kind);

  if (!LEAVE_INSERT.has(key)) return undefined;

  return done(state, { mode: 'normal', cursor: state.cursor - 1 });
};

/** The selection that draws the cursor: a character's block in normal mode, a caret in insert. */
export const promptSelection = ({ text, cursor, mode }: PromptState): [number, number] =>
  mode === 'normal' && cursor < text.length ? [cursor, cursor + 1] : [cursor, cursor];
