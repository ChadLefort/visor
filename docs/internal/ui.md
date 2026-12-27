# @visor/ui

Shared controls, overlays, keybindings, Vim navigation, themes, and styles built on [React Aria Components](https://react-spectrum.adobe.com/react-aria/components.html) and [`DESIGN.md`](../../DESIGN.md) tokens. Its imports follow the [package table](monorepo.md#packages).

## Rules

- Add a component here only when multiple features need it. It may present shared types from `@visor/shared`, like `TicketStatus`, but never reads ticket, conversation or dashboard state or knows app routes.
- Import modules by subpath (`@visor/ui/controls/controls`, `@visor/ui/commands/registry`); expose paths in `package.json` `exports` only for cross-package consumers.
- Use design tokens, never raw hex colors. Global styles and fonts live in `packages/ui/src/assets/`; feature CSS stays with its feature.
- `api.ts` exports `call` for feature Hono clients, plus schema-validated `request` and `post`.
- Register commands in `commands/registry.ts` so the palette, leader keys, and which-key share one source.

## Forms

Build forms with TanStack Form, React Aria fields, and [`packages/ui/src/forms/form.ts`](../../packages/ui/src/forms/form.ts):

- Bind fields with `form.Field` (`field.state.value`, `field.handleChange`) and read other render state via `useSelector(form.store, ...)`, never `form.state`.
- Spread `draftForm(defaults, check)` into `useForm` so shared validation computes `canSubmit` on first render.
- Submit via `onDraftSubmit` or `submitDraft`; reset via `resetDraft` so validation clears too.
- Await `mutateAsync` in `onSubmit`, disable inputs while submitting, and preserve the draft on error. Show refused saves in an error toast; reserve `ErrorNotice` for draft-level or dialog errors.
- Keep React Aria validation and `FieldError`, mapping server field errors to `Form.validationErrors` by field `name`.
- In Settings, toggles and single picks save immediately via `useSettingChanges` (`apps/app/src/web/settings/setting-changes.ts`, rolling back with a toast on error). Text inputs and grouped edits stay in drafts with the Save bar. Jira intake requires confirmation because it auto-starts agents.
- Let defaults track their source until first edit; snapshot them into state only when initial defaults must stick.

## Toasts

Call `toast` from [`toast.ts`](../../packages/ui/src/toasts/toast.ts). The app root mounts `Toasts` once so notifications survive unmounts:

- Supports `show`, `success`, `info`, `warning`, and `error` (warnings and errors persist until dismissed). `toast.promise(work, { working, success, error, retry })` shows one toast that turns into the result, and `toast.update` and `toast.close` take the key each call returns.
- Plain text only. Pass `error` (formatted via `errorText`) or `detail`, and at most one action (`retry` adds "Try again").
- Duplicate plain toasts refresh in place; toasts with actions never auto-merge so Undo rows stay distinct (pass `id` to update explicitly).
- Up to 3 display at once, pausing timers on hover, focus, or hidden tabs. `F6` focuses the region, which sits above popovers/dialogs below `--toast-inset-top`.
- `useOptimisticChanges` takes a `failed` phrase (e.g. `move PROJ-1 to Done`), rolling back with "Couldn't move PROJ-1 to Done" and optionally adding `retry: true` for idempotent actions.

## Client state and persistence

- TanStack Query owns server data, Router search params own linkable state, and each feature uses one Zustand store (with maps for per-item data, or plain `createStore` when read outside React).
- Persist only via [`persistedStore`](../../packages/ui/src/state/persisted.ts) (never raw browser storage or `sessionStorage`, except the two narrow cases noted below). Use keys shaped `visor:<feature>:<name>` and validate with a Zod `schema` so invalid or outdated shapes fall back to defaults without migrations.
- Use local storage for first-paint preferences and `storage: 'indexeddb'` for large or growing data.
- Read with selectors (`useStore(store, state => state.x)`) or `subscribeTo`, calling `latest(store)` before deriving updates from stored values so cross-window writes aren't lost.
- When renaming a storage key, carry over old values, mark the migration code, and remove it once installs migrate.
- Pre-module head scripts read stores through `storedStateScript`. The only direct-storage exceptions are the review-baseline IndexedDB store and `apps/app/src/web/pwa/launch-intro.ts` (a pre-module head script using `sessionStorage` to suppress replaying the launch intro on switches). Avoid custom listener sets or `useSyncExternalStore` wrappers.
- Variable-height skeletons reuse last rendered heights via `useRememberHeights` / `useRememberedHeights` ([`remembered-heights.ts`](../../apps/app/src/web/shared/remembered-heights.ts), passed only real rows) or a feature store like `runs/run-shape.ts`, verified by [layout shift](bench.md#layout-shift).

## Keyboard navigation

Editable shortcuts live in [the shared keymap](../../packages/shared/src/navigation/keybindings.ts). Match them with `matchesAction` from `keys/keymap.ts`, never by reading `event.key`. A key a widget owns and nobody can rebind, like an arrow, Enter, Tab or Esc in a listbox, reads `event.key`. A modified key (Alt+Up to move a row, say) is a shortcut and belongs in the keymap.

### How Vim finds panes

When Vim is enabled, one capture-phase listener (`apps/app/src/web/vim/key-order.ts`) offers each key to the leader keys first, then to Vim navigation (`useVimNavigation.ts`), which intercepts unclaimed keys. `packages/ui/src/vim` detects panes from DOM structure:

- **Always panes.** `aside`, `#main-content`, and `[data-vim-pane]`.
- **Structural panes.** `main`, `nav`, `header`, `footer`, `[role="toolbar"]`, `[role="region"]`, and `section`/`article` with `aria-label`, `aria-labelledby`, or an `h1`-`h3` directly inside it or in its direct child `header`.
- **Dialogs.** Only an open dialog's panes (including standalone tab lists, listboxes, grids, and trees) are active. Dialogs marked `data-vim-window` (like Git) act as full windows with pane dimming, leader keys, and which-key.
- **Exclusions.** Never inside a marked pane, `data-vim-list`, control, scroll/scope view, widget, `article`, or `li`.

Navigation starts from the innermost focused pane; container panes land only on their direct content. Non-modal popover menus and listboxes keep all keys.

### Keys

- `Ctrl+H/J/K/L` jump to the nearest pane (including off-screen or multi-part panes), landing on last focus or `data-vim-pane-focus`.
- `Space w <key>` jumps to regions registered with `usePaneJump` (`apps/app/src/web/vim/usePaneJump.ts`; Code reserves `Space w` for splits except `Space w g` for Git). Commands using `replaces` can reveal hidden areas and call `jumpOnceShown`. The landed pane gets `data-vim-landed` and dims siblings until next input (`liftPane` in `packages/ui/src/vim/regions.ts`).
- Inside a pane, `j`/`k` step rows, `h`/`l` step controls, `gg`/`G` jump ends, `{`/`}` jump sections, `Enter` activates, and `H`/`L` switch tabs (or history). `Space` opens the leader on buttons, links, tabs and rows, and keeps its native behavior on checkboxes, switches, radios, sliders and options.
- Normal-mode text inputs accept pane keys. Picker prompts keep `Ctrl+J`/`Ctrl+K` for results unless marked as their own pane; `data-vim-scope` views keep all keys except pane jumps.
- Shared `Input` enables picker-style Vim via `useTextFieldVim` (`Esc` or `insert.leave`, default `jj` or `hh`, sets `data-vim="normal"`), skipping fields where `Esc` closes a dialog, popover, combo box, or scope view. Pass `vim={false}` to disable.
- One-line Vim (`prompt-keys.ts`, shared by these fields and picker prompts) has visual mode too. `v` and `V` select, motions and counts extend, `o` swaps ends, `y` yanks to the clipboard, `d`/`x` delete and `c`/`s` change. It stays separate from the composer's CodeMirror Vim to keep that out of the initial bundle. The field's ring takes its badge's mode color.

### Overrides

Use only when semantic markup isn't enough:

- `data-vim-pane` creates a pane (a shared value like `data-vim-pane="run-header"` merges parts; `"off"` folds into parent).
- `data-vim-controls` groups controls into an `h`/`l` row; `data-vim-pane-focus` sets the landing target.
- `data-vim-list` and `data-vim-item` mark rows (`data-vim-list="controls"` treats controls as rows; grids, listboxes, trees, and menus work automatically).
- `data-vim-stop` marks controls between rows (e.g. Show more); `data-vim-section` marks section toggles (leave row icon buttons unmarked).
- `data-vim-columns` / `data-vim-column` mark lanes; `data-vim-tabs` marks tab-like buttons or links.
- `data-vim-scroll` marks self-scrolling views; `data-vim-scope` owns all keys (like the editor), with `data-vim-scope="off"` re-enabling page keys inside a scope (like Git beside Code).

### New pages and sections

- Use semantic `header`, `nav`, `aside`, `footer`, and titled/labelled `section` elements, composing shared components like `FilterBar`, `FeedComposer`, and React Aria tab lists.
- Add a browser test with Vim enabled verifying `Ctrl+J`/`Ctrl+K` reach every pane and `j`/`k` step rows.

## Window panes

A split web window (`apps/app/src/web/panes`) draws each pane as its own small app shell, `.pane[data-pane]`, with its own router. The same page can show in two panes at once.

- No fixed ids in pages. Use `useId`.
- `useWindowLayout` puts `data-layout` on the pane, so select `:is(:root, .pane)[data-layout='…']`.
- Media queries measure the window. A tiled pane's `main` is the `pane` container, so lay out narrow panes with `@container pane (max-width: …)`.
- Each pane carries `data-vim-tile`. A shared `data-vim-pane` name joins parts only within one pane, and `Space w` jumps stay in the current one.
- Only the current page's pane registers commands.
- Each split of a Rex window is a `data-vim-pane` of its own, marked `data-rex-block`. The pane arrows walk the splits by the rules in `packages/shared/src/rex/rex-layout.ts`, which the Mac app matches through `rex-layout.fixtures.json`.

## Phone layout

- Bottom-pinned phone bars spread `PINNED_BAR` (`apps/app/src/web/shared/layout/pinned-bar.ts`). When the keyboard opens for an outside field, the bar hides without unmounting, so focus callers must invoke `showPinnedBar` first.
- Phone composer chips toggle via `data-typing` (hiding instead of unmounting so the model picker stays mounted) because iOS doesn't move focus to tapped buttons.

See [the monorepo guide](monorepo.md) for the package map.
