import { syntaxTree } from '@codemirror/language';
import {
  EditorState,
  type Extension,
  StateEffect,
  StateField,
  type Transaction,
} from '@codemirror/state';
import { Vim } from '@replit/codemirror-vim';

type Range = { from: number; to: number };

/** The names of a tag and its partner, while an edit in one is being copied to the other. */
type TagPair = { open: Range; close: Range };

const TAG_NAME = /^(TagName|JSXIdentifier|JSXBuiltin|JSXNamespacedName|JSXMemberExpression)$/;
const TAG = /^(JSX)?(Open|Close)Tag$/;
const ELEMENT = /^(JSX)?Element$/;
// Anything else, like the space before an attribute, has stopped being the name.
const NAME_TEXT = /^[\w.:-]*$/;

const setPair = StateEffect.define<TagPair | null>();

const moved = (range: Range, tr: Transaction) => ({
  from: tr.changes.mapPos(range.from, -1),
  to: tr.changes.mapPos(range.to, 1),
});

const holdsCursor = ({ open, close }: TagPair, head: number) =>
  (open.from <= head && head <= open.to) || (close.from <= head && head <= close.to);

// Held across the edit so that a name taken down to nothing, as `ciw` does, still has its partner,
// and until the cursor leaves it.
const activePair = StateField.define<TagPair | null>({
  create: () => null,
  update: (value, tr) => {
    const set = tr.effects.find((effect) => effect.is(setPair));
    const pair: TagPair | null = set ? set.value : value;

    if (!pair) return null;

    const next = { open: moved(pair.open, tr), close: moved(pair.close, tr) };

    return holdsCursor(next, tr.newSelection.main.head) ? next : null;
  },
});

const tagAt = (state: EditorState, pos: number) => {
  for (const side of [1, -1] as const) {
    let node = syntaxTree(state).resolveInner(pos, side);

    while (node.parent && !TAG.test(node.name)) node = node.parent;

    if (TAG.test(node.name)) return node;
  }

  return undefined;
};

const nameIn = (tag: NonNullable<ReturnType<typeof tagAt>>) => {
  for (let child = tag.firstChild; child; child = child.nextSibling)
    if (TAG_NAME.test(child.name)) return child;

  return undefined;
};

const findPair = (state: EditorState, pos: number): TagPair | undefined => {
  const tag = tagAt(state, pos);
  const element = tag?.parent;

  if (!tag || !element || !ELEMENT.test(element.name)) return undefined;

  const openTag = element.firstChild;
  const closeTag = element.lastChild;
  const open = openTag && nameIn(openTag);
  const close = closeTag && closeTag.from !== openTag?.from ? nameIn(closeTag) : undefined;

  if (!open || !close) return undefined;

  const same = state.sliceDoc(open.from, open.to) === state.sliceDoc(close.from, close.to);

  return same
    ? { open: { from: open.from, to: open.to }, close: { from: close.from, to: close.to } }
    : undefined;
};

const onlyChange = (tr: Transaction) => {
  const changes: (Range & { insert: string })[] = [];

  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    changes.push({ from, to, insert: inserted.toString() });
  });

  return changes.length === 1 ? changes[0] : undefined;
};

const inside = (range: Range, { from, to }: Range) => range.from <= from && to <= range.to;

type Edit = Range & { insert: string };

// The same edit at the same place in the other name, which matches this one letter for letter.
const mirrorIn = (edited: Range, other: Range, edit: Edit): Edit => ({
  from: other.from + (edit.from - edited.from),
  to: other.from + (edit.to - edited.from),
  insert: edit.insert,
});

// Vim works out where the cursor goes from where it was, so an operator's edit to a closing tag
// can't shift the line it's on. Vim marks its own edits this way, and real typing is mapped through
// the change, which keeps it right.
const shiftsVimCursor = (state: EditorState, pair: TagPair, tr: Transaction, edit: Edit) =>
  tr.isUserEvent('input.type.compose') &&
  inside(pair.close, edit) &&
  state.doc.lineAt(pair.open.from).number === state.doc.lineAt(pair.close.from).number;

// Repeating an insert would otherwise type each letter twice, since Vim records both places.
const leaveMirrorOutOfRepeat = (edit: Edit) => {
  if (edit.insert) Vim.getVimGlobalState_().macroModeState.lastInsertModeChanges.ignoreCount = 2;
};

// In the one transaction, so it's a single step to undo, and only for one edit to a name: anything
// wider, like a rename from the language server or an undo, already says what it wants.
const copyToPartner = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || tr.isUserEvent('undo') || tr.isUserEvent('redo')) return tr;

  const edit = onlyChange(tr);
  const state = tr.startState;
  const held = state.field(activePair, false);
  const pair = edit && (held ?? findPair(state, edit.from));

  if (!edit || !pair || !NAME_TEXT.test(edit.insert))
    return held ? [tr, { effects: setPair.of(null) }] : tr;

  const edited = inside(pair.open, edit) ? pair.open : pair.close;
  const other = edited === pair.open ? pair.close : pair.open;

  if (!inside(edited, edit) || shiftsVimCursor(state, pair, tr, edit))
    return held ? [tr, { effects: setPair.of(null) }] : tr;

  leaveMirrorOutOfRepeat(edit);

  return [tr, { changes: mirrorIn(edited, other, edit), effects: setPair.of(pair) }];
});

// The language's own auto close adds the closing tag as a second step, which undo would stop at.
const closingTagJoins = EditorState.transactionFilter.of((tr) => {
  if (!tr.isUserEvent('input.complete')) return tr;

  const edit = onlyChange(tr);

  return edit && /^<\/[\w.:-]*>$/.test(edit.insert)
    ? {
        changes: tr.changes,
        selection: tr.selection,
        effects: tr.effects,
        scrollIntoView: tr.scrollIntoView,
      }
    : tr;
});

/** Renames a tag's partner as it's typed. Closing a new tag comes with the language itself. */
export const matchingTags: Extension = [activePair, copyToPartner, closingTagJoins];
