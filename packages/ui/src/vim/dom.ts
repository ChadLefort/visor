export const VIM_ATTRIBUTE = {
  pane: 'data-vim-pane',
  tile: 'data-vim-tile',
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
  jump: 'data-vim-jump',
  landed: 'data-vim-landed',
  window: 'data-vim-window',
  dimmed: 'data-vim-dimmed',
  quiet: 'data-vim-quiet',
  fileEditor: 'data-file-editor',
  composer: 'data-composer',
  markdownEditor: 'data-markdown-editor',
  terminal: 'data-terminal-host',
} as const;

const SCOPE_OFF = `[${VIM_ATTRIBUTE.scope}="off"]`;

export const VIM_SELECTOR = {
  pane: `[${VIM_ATTRIBUTE.pane}]`,
  tile: `[${VIM_ATTRIBUTE.tile}]`,
  controls: `[${VIM_ATTRIBUTE.controls}]`,
  paneFocus: `[${VIM_ATTRIBUTE.paneFocus}]`,
  list: `[${VIM_ATTRIBUTE.list}]`,
  item: `[${VIM_ATTRIBUTE.item}]`,
  stop: `[${VIM_ATTRIBUTE.stop}]`,
  section: `[${VIM_ATTRIBUTE.section}]`,
  tabs: `[${VIM_ATTRIBUTE.tabs}]`,
  columns: `[${VIM_ATTRIBUTE.columns}]`,
  column: `[${VIM_ATTRIBUTE.column}]`,
  scroll: `[${VIM_ATTRIBUTE.scroll}]`,
  scope: `[${VIM_ATTRIBUTE.scope}]:not(${SCOPE_OFF})`,
  editor: `[${VIM_ATTRIBUTE.editor}]`,
  pending: `[${VIM_ATTRIBUTE.pending}]`,
  mode: `[${VIM_ATTRIBUTE.mode}]`,
  prompt: `[${VIM_ATTRIBUTE.prompt}]`,
  jump: `[${VIM_ATTRIBUTE.jump}]`,
  landed: `[${VIM_ATTRIBUTE.landed}]`,
  window: `[${VIM_ATTRIBUTE.window}]`,
  dimmed: `[${VIM_ATTRIBUTE.dimmed}]`,
  quiet: `[${VIM_ATTRIBUTE.quiet}]`,
  fileEditor: `[${VIM_ATTRIBUTE.fileEditor}]`,
  composer: `[${VIM_ATTRIBUTE.composer}]`,
  markdownEditor: `[${VIM_ATTRIBUTE.markdownEditor}]`,
  terminal: `[${VIM_ATTRIBUTE.terminal}]`,
} satisfies Record<keyof typeof VIM_ATTRIBUTE, string>;

export const COLLECTION = ['listbox', 'menu', 'tree', 'grid', 'treegrid', 'tablist', 'radiogroup']
  .map((role) => `[role="${role}"]`)
  .join(',');

export const MODAL = '[role="dialog"], [role="alertdialog"]';

const MARKED = `aside, #main-content, ${VIM_SELECTOR.pane}`;

const OFF = `[${VIM_ATTRIBUTE.pane}="off"]`;

const HEADING = ':is(h1, h2, h3)';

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

const WIDGET = '[role="tablist"], [role="listbox"], [role="grid"], [role="tree"]';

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

const opaqueAround = (parent: Element | null) =>
  parent?.closest(`${OPAQUE}, ${SCOPE_OFF}`)?.matches(SCOPE_OFF) === false;

export const PANE_SELECTOR = `${MARKED}, ${VIM_SELECTOR.list}, ${AREA}, ${WIDGET}`;

export const isVimPane = (element: Element): boolean => {
  const parent = element.parentElement;

  if (element.matches(OFF)) return false;

  if (element.matches(MARKED)) return true;

  if (element.matches(VIM_SELECTOR.list)) {
    return !parent?.closest(`${MARKED}, ${VIM_SELECTOR.list}`);
  }

  if (!element.matches(`${AREA}, ${WIDGET}`) || opaqueAround(parent)) return false;

  if (element.matches(AREA)) return true;

  return Boolean(parent?.closest(`${AREA}, ${MODAL}`)?.matches(MODAL));
};

const CONTROL_AREA = 'header, nav, footer, [role="toolbar"]';

export const isControlsPane = (element: Element) =>
  element.matches(VIM_SELECTOR.controls) || (element.matches(CONTROL_AREA) && isVimPane(element));

export const inBar = (element: Element) =>
  Boolean(element.closest(`${VIM_SELECTOR.controls}, ${CONTROL_AREA}`));

export const closestVimPane = (element: Element): HTMLElement | undefined => {
  const pane = element.closest<HTMLElement>(PANE_SELECTOR);

  if (!pane) return;

  return isVimPane(pane)
    ? pane
    : pane.parentElement
      ? closestVimPane(pane.parentElement)
      : undefined;
};

// React Aria marks non-modal popovers with data-trigger and modal ones with role="dialog";
// data-vim-window dialogs keep page and leader keys.
export const KEY_OVERLAY = `[role="dialog"]:not(${VIM_SELECTOR.window}), [role="alertdialog"], [data-trigger] [role="menu"], [data-trigger] [role="listbox"]`;

export const POPOVER_LIST = '[data-trigger] [role="menu"], [data-trigger] [role="listbox"]';

export const lightNode = (node: Node) => {
  let light = node;

  for (let root = light.getRootNode(); root instanceof ShadowRoot; root = light.getRootNode()) {
    light = root.host;
  }

  return light;
};

export const queryDeep = (root: Element | ShadowRoot, selector: string): HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>(selector),
  ...[...root.querySelectorAll('*')].flatMap((element) =>
    element.shadowRoot ? queryDeep(element.shadowRoot, selector) : [],
  ),
];

export const vimKeyOwner = (target: Element): Element | undefined => {
  for (let element: Element | null = target; element;) {
    if (
      element.matches(
        `${KEY_OVERLAY}, ${VIM_SELECTOR.scope}, ${VIM_SELECTOR.scroll}, ${VIM_SELECTOR.controls}, ${COLLECTION}`,
      ) ||
      isVimPane(element)
    ) {
      return element;
    }

    const root = element.getRootNode();

    element = element.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
  }

  return undefined;
};
