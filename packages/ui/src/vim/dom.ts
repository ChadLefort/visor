/** The DOM contract shared by Vim navigation, editors and their hosts. */
export const VIM_ATTRIBUTE = {
  pane: 'data-vim-pane',
  controls: 'data-vim-controls',
  paneFocus: 'data-vim-pane-focus',
  list: 'data-vim-list',
  item: 'data-vim-item',
  stop: 'data-vim-stop',
  section: 'data-vim-section',
  tabs: 'data-vim-tabs',
  columns: 'data-vim-columns',
  column: 'data-vim-column',
  scroll: 'data-vim-scroll',
  scope: 'data-vim-scope',
  editor: 'data-vim',
  pending: 'data-vim-pending',
  mode: 'data-vim-mode',
  prompt: 'data-vim-prompt',
  /** The leader action, like Space w c's, that goes to this pane or part of one. */
  jump: 'data-vim-jump',
  /** On the pane, or part of one, a pane key landed in; the panes around it dim until you act. */
  landed: 'data-vim-landed',
  /** On a dialog that covers the page as a window of its own, whose panes dim as the page's do. */
  window: 'data-vim-window',
  /** On the root while a pane has landed, so the dim's rule is skipped the rest of the time. */
  dimmed: 'data-vim-dimmed',
  /** On a pane's own view, like a transcript, while it has the focus a pane key gave it: no ring. */
  quiet: 'data-vim-quiet',
  /** The editing surfaces whose normal mode can take the leader: the file editor's, */
  fileEditor: 'data-file-editor',
  /** the message box's, */
  composer: 'data-composer',
  /** and a Markdown field's. */
  markdownEditor: 'data-markdown-editor',
} as const;

const SCOPE_OFF = `[${VIM_ATTRIBUTE.scope}="off"]`;

export const VIM_SELECTOR = {
  ...(Object.fromEntries(
    Object.entries(VIM_ATTRIBUTE).map(([key, attribute]) => [key, `[${attribute}]`]),
  ) as Record<keyof typeof VIM_ATTRIBUTE, string>),
  // A scope marked off is an area inside one that moves as the page does, like Git beside Code.
  scope: `[${VIM_ATTRIBUTE.scope}]:not(${SCOPE_OFF})`,
};

// Widgets already move with arrow keys, Home and End.
export const COLLECTION = ['listbox', 'menu', 'tree', 'grid', 'treegrid', 'tablist', 'radiogroup']
  .map((role) => `[role="${role}"]`)
  .join(',');

/** Dialogs, whose panes are the only ones while they're open. */
export const MODAL = '[role="dialog"], [role="alertdialog"]';

// Panes marked as such, and the page's frames.
const MARKED = `aside, #main-content, ${VIM_SELECTOR.pane}`;

// An area left out, folded into the pane around it.
const OFF = `[${VIM_ATTRIBUTE.pane}="off"]`;

const HEADING = ':is(h1, h2, h3)';

// Areas that are panes by their structure: landmarks, toolbars, regions, and sections or articles
// that are named or have a heading.
const AREA = [
  'main',
  'nav',
  'header',
  'footer',
  '[role="toolbar"]',
  '[role="region"]',
  ...['section', 'article'].flatMap((tag) => [
    `${tag}[aria-label]`,
    `${tag}[aria-labelledby]`,
    `${tag}:has(> ${HEADING}, > header ${HEADING})`,
  ]),
].join(', ');

// Widgets that are panes on their own in a dialog, like the palette's results.
const WIDGET = '[role="tablist"], [role="listbox"], [role="grid"], [role="tree"]';

// Nothing inside these is a pane of its own: marked panes, lists and views own their insides, as
// do widgets and cards, like a list item's header.
const OPAQUE = [
  OFF,
  VIM_SELECTOR.pane,
  VIM_SELECTOR.list,
  VIM_SELECTOR.controls,
  VIM_SELECTOR.scroll,
  VIM_SELECTOR.scope,
  COLLECTION,
  'article',
  'li',
].join(', ');

// Whether something holds an element so nothing in it is a pane, unless a scope marked off is nearer.
const opaqueAround = (parent: Element | null) =>
  parent?.closest(`${OPAQUE}, ${SCOPE_OFF}`)?.matches(SCOPE_OFF) === false;

export const PANE_SELECTOR = `${MARKED}, ${VIM_SELECTOR.list}, ${AREA}, ${WIDGET}`;

/**
 * Marked panes, and areas found by structure unless a marked pane, list, view, widget or card holds
 * them. A widget is one only on its own in a dialog. Lists inside a pane are rows of
 * that pane; only standalone lists are panes themselves.
 */
export const isVimPane = (element: Element): boolean => {
  const parent = element.parentElement;

  if (element.matches(OFF)) return false;

  if (element.matches(MARKED)) return true;

  if (element.matches(VIM_SELECTOR.list))
    return !parent?.closest(`${MARKED}, ${VIM_SELECTOR.list}`);

  if (!element.matches(`${AREA}, ${WIDGET}`) || opaqueAround(parent)) return false;

  if (element.matches(AREA)) return true;

  return Boolean(parent?.closest(`${AREA}, ${MODAL}`)?.matches(MODAL));
};

// Found areas whose controls h and l step through, as a marked data-vim-controls pane's.
const CONTROL_AREA = 'header, nav, footer, [role="toolbar"]';

/** A pane of controls: marked so, or a header, nav, footer or toolbar found as a pane. */
export const isControlsPane = (element: Element) =>
  element.matches(VIM_SELECTOR.controls) || (element.matches(CONTROL_AREA) && isVimPane(element));

export const closestVimPane = (element: Element): HTMLElement | undefined => {
  const pane = element.closest<HTMLElement>(PANE_SELECTOR);

  if (!pane) return;

  return isVimPane(pane)
    ? pane
    : pane.parentElement
      ? closestVimPane(pane.parentElement)
      : undefined;
};

// Dialogs and the menus and listboxes in popovers own their keys; React Aria's modal popovers are
// dialogs, and non-modal ones carry data-trigger. An inline listbox, like a question's, doesn't, nor
// does a window, which takes the page's keys, its leader keys too.
export const KEY_OVERLAY = `[role="dialog"]:not(${VIM_SELECTOR.window}), [role="alertdialog"], [data-trigger] [role="menu"], [data-trigger] [role="listbox"]`;

/** Menus and listboxes in non-modal popovers, which keep even the pane keys. */
export const POPOVER_LIST = '[data-trigger] [role="menu"], [data-trigger] [role="listbox"]';

/** The element in the page itself that holds node, which may be inside a component's shadow root. */
export const lightNode = (node: Node) => {
  let light = node;

  for (let root = light.getRootNode(); root instanceof ShadowRoot; root = light.getRootNode())
    light = root.host;

  return light;
};

/** Matches under root, including inside the open shadow roots of components like the file tree. */
export const queryDeep = (root: Element | ShadowRoot, selector: string): HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>(selector),
  ...[...root.querySelectorAll('*')].flatMap((element) =>
    element.shadowRoot ? queryDeep(element.shadowRoot, selector) : [],
  ),
];

/** The nearest area that owns motions, including across an editor's shadow root. */
export const vimKeyOwner = (target: Element): Element | undefined => {
  for (let element: Element | null = target; element;) {
    if (
      element.matches(
        `${KEY_OVERLAY}, ${VIM_SELECTOR.scope}, ${VIM_SELECTOR.scroll}, ${VIM_SELECTOR.controls}, ${COLLECTION}`,
      ) ||
      isVimPane(element)
    )
      return element;

    const root = element.getRootNode();

    element = element.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
  }

  return undefined;
};
