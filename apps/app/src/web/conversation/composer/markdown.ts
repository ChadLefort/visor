import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- The composer is on screen at once, so CodeMirror loads eagerly.
import { EditorSelection, type EditorState, type Range } from '@codemirror/state';
// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- The composer is on screen at once, so CodeMirror loads eagerly.
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import type { SyntaxNodeRef } from '@lezer/common';
import { tags } from '@lezer/highlight';

/**
 * The composer shows Slack's formatting as you type: bold, italic, strikethrough, inline code,
 * code blocks, quotes, lists and links. The text stays Markdown, since that's what gets sent, and
 * the markers hide until the cursor is inside what they format.
 */
// Code's colors from the theme's palette, close to Dark Plus in One Dark.
const DARK_PLUS = HighlightStyle.define([
  { tag: [tags.controlKeyword, tags.moduleKeyword], color: 'var(--purple)' },
  {
    tag: [tags.keyword, tags.definitionKeyword, tags.modifier, tags.bool, tags.null, tags.self],
    color: 'var(--blue)',
  },
  { tag: [tags.string, tags.special(tags.string), tags.character], color: 'var(--string)' },
  { tag: [tags.number, tags.integer, tags.float], color: 'var(--green)' },
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment],
    color: 'var(--dim)',
  },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    color: 'var(--yellow)',
  },
  {
    tag: [tags.variableName, tags.propertyName, tags.attributeName, tags.labelName],
    color: 'var(--cyan)',
  },
  { tag: [tags.typeName, tags.className, tags.namespace], color: 'var(--teal)' },
  {
    tag: [tags.constant(tags.variableName), tags.standard(tags.variableName)],
    color: 'var(--blue)',
  },
  { tag: [tags.tagName, tags.atom], color: 'var(--blue)' },
  { tag: tags.regexp, color: 'var(--red)' },
  { tag: tags.escape, color: 'var(--yellow)' },
  { tag: [tags.operator, tags.punctuation], color: 'var(--text)' },
  { tag: tags.invalid, color: 'var(--red)' },
  { tag: tags.strong, fontWeight: 'bold' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
]);

const hidden = Decoration.replace({});
const mark = Decoration.mark({ class: 'cm-md-mark' });
const code = Decoration.mark({ class: 'cm-md-code' });
const link = Decoration.mark({ class: 'cm-md-link' });
const listMark = Decoration.mark({ class: 'cm-md-list-mark' });

const line = (className: string) => Decoration.line({ class: className });

class Bullet extends WidgetType {
  eq() {
    return true;
  }

  toDOM() {
    const bullet = document.createElement('span');

    bullet.className = 'cm-md-bullet';
    bullet.textContent = '•';

    return bullet;
  }
}

const bullet = Decoration.replace({ widget: new Bullet() });

// Typing right after a closing marker counts as done, so `code` hides its backticks at once.
const inside = (state: EditorState, from: number, to: number) =>
  state.selection.ranges.some((range) => range.from < to && range.to > from);

const touching = (state: EditorState, from: number, to: number) =>
  state.selection.ranges.some((range) => range.from <= to && range.to >= from);

const onLine = (state: EditorState, position: number) => {
  const { from, to } = state.doc.lineAt(position);

  return touching(state, from, to);
};

type Decorate = (
  state: EditorState,
  node: SyntaxNodeRef,
  add: (range: Range<Decoration>) => void,
) => boolean | void;

// A plugin can only hide text within one line.
const hide = (
  state: EditorState,
  from: number,
  to: number,
  add: (range: Range<Decoration>) => void,
) => {
  if (from < to && state.doc.lineAt(from).number === state.doc.lineAt(to).number)
    add(hidden.range(from, to));
};

const marker: Decorate = (state, node, add) => {
  const owner = node.node.parent;

  if (owner && !inside(state, owner.from, owner.to)) hide(state, node.from, node.to, add);
  else add(mark.range(node.from, node.to));
};

const linkNode: Decorate = (state, node, add) => {
  const marks = node.node.getChildren('LinkMark');
  const close = marks[1];

  if (!close) return;

  add(link.range(node.from + 1, close.from));

  if (inside(state, node.from, node.to)) return;

  hide(state, node.from, node.from + 1, add);
  hide(state, close.from, node.to, add);

  return false;
};

const fencedCode: Decorate = (state, node, add) => {
  const first = state.doc.lineAt(node.from).number;
  const last = state.doc.lineAt(node.to).number;
  // While the block is being written, its fences and language stay visible.
  const editing = touching(state, node.from, node.to);

  for (let number = first; number <= last; number++) {
    const edge = [
      number === first && 'cm-md-codeblock-start',
      number === last && 'cm-md-codeblock-end',
    ];

    add(
      line(['cm-md-codeblock', ...edge].filter(Boolean).join(' ')).range(
        state.doc.line(number).from,
      ),
    );
  }

  for (const child of [...node.node.getChildren('CodeMark'), ...node.node.getChildren('CodeInfo')])
    if (editing) add(mark.range(child.from, child.to));
    else hide(state, child.from, child.to, add);

  return false;
};

const quoteMark: Decorate = (state, node, add) => {
  const after = state.doc.sliceString(node.to, node.to + 1) === ' ' ? node.to + 1 : node.to;

  add(line('cm-md-quote').range(state.doc.lineAt(node.from).from));

  if (onLine(state, node.from)) add(mark.range(node.from, after));
  else hide(state, node.from, after, add);
};

const listItemMark: Decorate = (state, node, add) => {
  const bulleted = node.node.parent?.parent?.name === 'BulletList';

  if (bulleted && !onLine(state, node.from)) add(bullet.range(node.from, node.to));
  else add(listMark.range(node.from, node.to));
};

const DECORATE: Record<string, Decorate> = {
  InlineCode: (_state, node, add) => {
    add(code.range(node.from, node.to));
  },
  CodeMark: (state, node, add) =>
    node.node.parent?.name === 'InlineCode' ? marker(state, node, add) : undefined,
  EmphasisMark: marker,
  StrikethroughMark: marker,
  Link: linkNode,
  URL: (_state, node, add) => {
    if (node.node.parent?.name !== 'Link') add(link.range(node.from, node.to));
  },
  FencedCode: fencedCode,
  QuoteMark: quoteMark,
  ListMark: listItemMark,
};

export const liveMarkdown = (state: EditorState): DecorationSet => {
  const ranges: Range<Decoration>[] = [];

  syntaxTree(state).iterate({
    enter: (node) => DECORATE[node.name]?.(state, node, (range) => ranges.push(range)),
  });

  return Decoration.set(ranges, true);
};

const livePlugin = ViewPlugin.define(
  (view) => ({
    decorations: liveMarkdown(view.state),
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.selectionSet ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      )
        this.decorations = liveMarkdown(update.state);
    },
  }),
  { decorations: (plugin) => plugin.decorations },
);

// A backtick typed over selected words makes them inline code, like in Slack.
const wrapInCode = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== '`' || from === to) return false;

  view.dispatch({
    changes: [
      { from, insert: '`' },
      { from: to, insert: '`' },
    ],
    selection: EditorSelection.range(from + 1, to + 1),
  });

  return true;
});

/** Markdown with code blocks highlighted in their language, drawn as it'll read once sent. */
export const composerMarkdown = () => [
  markdown({ base: markdownLanguage, codeLanguages: languages, addKeymap: false }),
  syntaxHighlighting(DARK_PLUS),
  livePlugin,
  wrapInCode,
];
