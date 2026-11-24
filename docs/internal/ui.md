# @visor/ui

Shared controls, overlays, keys, Vim, themes and styles. It uses [React Aria Components](https://react-spectrum.adobe.com/react-aria/components.html) and the tokens in [`DESIGN.md`](../../DESIGN.md), and may import only `@visor/brand`, `@visor/shared` and npm packages.

## Rules

- A component belongs here only when several features need it, and it must not depend on tickets, conversations or the dashboard.
- Import each file by its own path, like `@visor/ui/controls` or `@visor/ui/commands/registry`. Add a path to `package.json`'s `exports` only when another package imports it.
- Use color tokens, never hex. Global styles and fonts live in `packages/ui/src/assets/`; feature CSS stays with its feature.
- `api.ts` has `call` for a feature's Hono client, and `request` and `post`, which check answers with a schema.
- Commands go in `commands/registry.ts`, which the palette, leader keys and which-key all read.

## Forms

Use TanStack Form with React Aria fields and the [draft helpers](../../packages/ui/src/form.ts).

- Bind controls through `form.Field` with `field.state.value` and `field.handleChange`. Other render-time reads use `useSelector(form.store, ...)`, not `form.state`.
- Spread `draftForm(defaults, check)` into `useForm` when a draft must pass a check. Shared rules go in that check so `canSubmit` is right on first render.
- Submit with `onDraftSubmit` or `submitDraft`, and reset with `resetDraft` so validation resets too.
- Await `mutateAsync` in `onSubmit`, disable fields while submitting, and keep the draft on failure. A refused save raises an error toast with the reason. `ErrorNotice` is for problems with the draft itself and errors inside a dialog.
- Keep React Aria validation and `FieldError`. Pass server field errors to `Form.validationErrors` by field `name`.
- In Settings, a switch or a small pick saves at once through `useSettingChanges` (`apps/app/src/web/settings/setting-changes.ts`), which rolls back with a toast if refused. Anything typed or edited as a set stays in the draft and the Save bar. Jira intake confirms before it turns on, since it starts agents by itself.
- Defaults follow their source until the first edit. Copy them into state only when the draft must keep its first defaults.

## Toasts

Raise one with `toast` from [`toast.ts`](../../packages/ui/src/toast.ts). The app root mounts `Toasts` once, so a toast outlives its component.

- Kinds are `show`, `success`, `info`, `warning` and `error`; warnings and errors stay until closed.
- Text is plain. Pass `error` to show a failure through `errorText`, or `detail` for your own words. At most one action; `retry` is shorthand for Try again.
- Repeating the same plain toast refreshes it. A toast with an action never merges, so each Undo keeps its row; pass `id` to refresh one on purpose.
- Three show at once, and timers pause on hover, focus or a hidden page. F6 reaches the region. It sits above popovers and dialogs, and `--toast-inset-top` keeps it below the top bar.
- `useOptimisticChanges` takes `failed`, like `move PROJ-1 to Done`, and rolls back a refused change with "Couldn't move PROJ-1 to Done". `retry: true` adds Try again, for changes that are safe to repeat.

## Client state and persistence

- TanStack Query holds server data and Router search params hold linkable state. Client state uses one Zustand store per feature, with per-item values in a map. Use plain `createStore` when state also lives outside React.
- Persist through [`persistedStore`](../../packages/ui/src/state/persisted.ts). Never touch browser storage directly or use session storage.
- Keys are `visor:<feature>:<name>`. Validate stored data in `accept`; a value that fails gives the defaults, so a shape change needs no migration.
- Local storage is for first-paint preferences, `storage: 'indexeddb'` for large or growing data.
- Read with selectors (`useStore(store, state => state.x)`) or `subscribeTo`. Read through `latest(store)` before computing an update from a stored value, so a cross-window update isn't lost.
- Changing a key must not reset preferences. Carry values over, mark the carry-over code, and remove it once every install has migrated.
- Head scripts that run before modules read stores through `storedStateScript`. The review-baseline IndexedDB store is the only other direct storage. Don't build custom listener sets or `useSyncExternalStore` containers.
- A skeleton whose rows vary in height draws the shape the page last showed: `useRememberHeights` and `useRememberedHeights` in [`remembered-heights.ts`](../../apps/app/src/web/shared/remembered-heights.ts). Pass the list only once its rows are real. Richer shapes keep a store beside their feature, like `runs/run-shape.ts`. The bench's [layout shift](bench.md#layout-shift) group measures these.

## Keyboard navigation

Editable bindings live in [the shared keymap](../../packages/shared/src/keybindings.ts). Match keys through `keys/keymap.ts`, not `event.key`.

### How Vim finds panes

With Vim on, one capture-phase handler (`apps/app/src/web/vim/useVimNavigation.ts`) reads every key nobody else claimed. `packages/ui/src/vim` finds panes from page structure:

- Always: `aside`, `#main-content` and `data-vim-pane`.
- By structure: `main`, `nav`, `header`, `footer`, `[role="toolbar"]`, `[role="region"]`, and a `section` or `article` with an `h1` to `h3` or `aria-labelledby`.
- In a dialog: standalone tab lists, listboxes, grids and trees. An open dialog's panes are the only ones.
- A dialog marked `data-vim-window`, like the Git window, is a window of its own: its panes dim as the page's do, and it takes the leader keys and which-key.
- Never inside a marked pane, `data-vim-list`, control, scroll or scope view, widget, `article` or `li`.

Moves start in the innermost pane holding focus. A pane that holds others is their frame and lands only on its own content. Menus and listboxes in non-modal popovers keep every key.

### Keys

- `Ctrl+H/J/K/L` move to the nearest pane by layout, even one scrolled off screen, and land where focus last was or on `data-vim-pane-focus`. A pane in parts is as near as its nearest part.
- `Space w` and a letter jump to an area registered with `usePaneJump` (`apps/app/src/web/vim/usePaneJump.ts`); Code keeps `Space w` for its splits, apart from `Space w g` for Git. A command the jump `replaces` can show a hidden area first and call `jumpOnceShown`, and the jump lands once the area mounts. The landed pane is marked `data-vim-landed` and the rest dims until the next input (`liftPane` in `packages/ui/src/vim/regions.ts`).
- Inside a pane, `j`/`k` move through rows, `h`/`l` through controls, `gg`/`G` to the ends and `{`/`}` between sections. Enter presses. Space starts the leader on buttons, links, tabs and rows, and keeps its meaning on checkboxes, switches, radios, sliders and options. `H`/`L` switch tabs, or go back and forward when there are none.
- Vim text boxes and one-line fields take pane keys in normal mode. A picker prompt keeps `Ctrl+J`/`Ctrl+K` for its results unless it's a pane of its own. A focused `data-vim-scope` view gets every key but the pane keys.
- The shared `Input` gives one-line fields picker-style Vim through `useTextFieldVim`. Esc or `insert.leave` (`jj` by default) enters normal mode and sets `data-vim="normal"`. Fields where Esc closes something (in a dialog or popover, a combo box, a scope view) skip it. Pass `vim={false}` when keys mean something else.

### Overrides

Use these only when structure can't say it:

- `data-vim-pane` makes a pane; a name merges parts into one (`data-vim-pane="run-header"`); `"off"` folds an area into its parent.
- `data-vim-controls` makes a pane's controls a row for `h` and `l`.
- `data-vim-pane-focus` is the landing spot.
- `data-vim-list` and `data-vim-item` mark rows; `data-vim-list="controls"` makes a list's controls its rows. Grids, listboxes, trees and menus count without marking.
- `data-vim-stop` marks a control between rows, like Show more; `data-vim-section` a section's heading toggle. Leave icon buttons in rows unmarked.
- `data-vim-columns` and `data-vim-column` mark lanes; `data-vim-tabs` marks links or buttons that act as tabs.
- `data-vim-scroll` marks a view that scrolls itself; `data-vim-scope` a view that owns all its keys, like the editor. `data-vim-scope="off"` returns an area inside one to the page's keys, like Git beside Code.

### New pages and sections

- Use `header`, `nav`, `aside` and `footer` for what they are, and give sections a heading or `aria-labelledby`.
- Build from shared pieces that carry their markup, like `FilterBar`, `BoardColumn`, `FeedComposer` and React Aria tab lists.
- Add a browser test with Vim on that `Ctrl+J`/`Ctrl+K` reach each area and `j`/`k` move through its rows.

## Phone layout

- A bar pinned to the bottom of a phone layout spreads `PINNED_BAR` (`apps/app/src/web/shared/layout/pinned-bar.ts`). While the keyboard is up for a field outside it, the bar hides but stays mounted, so code that focuses into a bar calls `showPinnedBar` first.
- Phone composer chips show while it's in use (`data-typing`). Focus can't hold them, because iOS doesn't focus a tapped button, and they only hide, so the model picker stays mounted.

See [the monorepo guide](monorepo.md) for the package map.
