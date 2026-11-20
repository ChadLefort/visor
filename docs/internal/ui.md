# @visor/ui

Shared controls, overlays, keys, Vim behavior, themes and styles, for contributors. The package uses [React Aria Components](https://react-spectrum.adobe.com/react-aria/components.html) and the tokens in [`DESIGN.md`](../../DESIGN.md). It's TypeScript source with no build step. It can import `@visor/brand`, `@visor/shared` and npm packages, and never the editor or the app.

## Where things are

Paths are under `packages/ui/src/`.

| Path                                                   | Holds                                                                                                        |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `controls.tsx`, `ui.tsx`, `ErrorNotice`                | Buttons, inputs, tooltips, the error notice and the small pieces everything's made of                        |
| `ConfirmDialog`, `ResponsivePopover`, `Skeleton`       | A confirmation, a popover that's a sheet on phones, and loading shapes                                       |
| `toast`, `Toasts`                                      | Raising a toast from anywhere, and the one region the app's root mounts to show them                         |
| `FormModal`                                            | The create and edit form over the page, full screen on phones, with the save shortcut and fixed actions      |
| `PropertyChip`, `DatePickerField`, `TimeZoneField`     | A chip that edits one property in a popover, and the date, calendar and time zone fields                     |
| `UnitNumberField`                                      | A number in a box sized to its range, with its unit inside and optional steppers                             |
| `bottom-sheet/`                                        | The bottom sheet phones use                                                                                  |
| `context-menu/`                                        | The right-click menu, with long press on touch and Shift+F10 or the menu key on the focused item             |
| `commands/registry.ts`                                 | Commands, which the palette, leader keys and which-key all read                                              |
| `keys/`                                                | The keymap: reading the owner's bindings and matching key presses against them                               |
| `vim/`                                                 | Picker prompts' Vim keys, motions, list and picker keys, which-key, and finding the panes                    |
| `themes/`                                              | The syntax theme's state and cache                                                                           |
| `pets/`                                                | Clawd and the Codex buddy, the animated pets `StatusIcon` shows in place of a working conversation's spinner |
| `assets/`                                              | Global styles, tokens and fonts                                                                              |
| `api.ts`                                               | `call` for a feature's Hono client, `request` and `post`, which check answers with a schema, and `ApiError`  |
| `form.ts`                                              | Drafts on TanStack Form: the save check, submitting and starting over                                        |
| `testing/`                                             | The Playwright browser test harness and its helpers, and the happy-dom render fixture                        |
| `BrandIcons`, `display-time`, `useCopy`, `useIsMobile` | Small things more than one feature wants                                                                     |

## Using it

Each file is imported by its own path, so a page only pulls in what it uses:

```tsx
import { useCommands } from '@visor/ui/commands/registry';
import { Button, IconButton } from '@visor/ui/controls';
import { keyLabel } from '@visor/ui/keys/keymap';
import '@visor/ui/assets/styles/tokens.css';
```

## Forms

Use TanStack Form with React Aria fields and the shared [draft helpers](../../packages/ui/src/form.ts):

- Bind controls through `form.Field`, using `field.state.value` and `field.handleChange`. Other render-time reads use `useSelector(form.store, ...)`, not `form.state`.
- Spread `draftForm(defaults, check)` into `useForm` when a draft must pass a check before saving. Put shared validation rules in that check so `canSubmit` is correct on the first render, not only after an edit.
- Submit with `onDraftSubmit` or `submitDraft`. Reset with `resetDraft` to restore validation too.
- Await the mutation's `mutateAsync` in `onSubmit`. Disable fields while submitting and retain the draft on failure. A save the service refuses raises an error toast with its reason; `ErrorNotice` is for what's wrong with the draft itself, and for errors inside a dialog.
- Keep React Aria validation and `FieldError`. Pass server field errors to `Form.validationErrors`, keyed by each field's `name`.
- In Settings, a switch or a pick of a few applies the moment it changes: it goes through `useSettingChanges` (`apps/app/src/web/settings/setting-changes.ts`), which saves that one setting onto the latest saved revision, shows it at once, flips it back with a toast if refused, and leaves the page's draft to rebase onto the new revision. Anything typed or edited as a set stays in the draft and the Save bar, and a switch inside such a set, like a stage's rules, saves with it. Jira intake, which starts agents on its own, confirms before it turns on; other switches don't ask.
- Defaults follow their source until the first edit. Capture them in state only when the draft must retain its initial defaults.

## Toasts

Raise a toast with `toast` from [`toast.ts`](../../packages/ui/src/toast.ts); the app's root mounts `Toasts` once, so a toast outlives the component that raised it:

```tsx
toast.error(`Couldn't ask ${login} to review`, {
  error,
  action: { label: 'Try again', onPress: retry },
});
toast.show('Dismissed PROJ-1', { action: { label: 'Undo', onPress: undo } });
toast.promise(save(), {
  working: 'Importing',
  success: 'Workflow imported',
  error: "Couldn't import it",
});
```

- `show` (neutral, no icon), `success`, `info`, `warning` and `error` each return a key for `toast.update` and `toast.close`. The kind sets the icon, how long it stays (neutral and success 5 seconds, info 8, warning and error until closed) and whether a screen reader hears it at once (errors and warnings) or politely.
- Titles and details are plain text. Pass `error` to show a failure's message through `errorText`, or `detail` for your own words. At most one action, which closes the toast when pressed; `retry` is the shorthand for Try again.
- `promise` shows a working toast until the promise settles, then turns it into its success or error in place; `retry` adds Try again to the error.
- The same plain news again (kind, title and detail, no action) while it shows refreshes that toast rather than stacking a copy. A toast with an action never merges, so each Undo keeps its own row; pass `id`, like a dismissal's key, to refresh one in place on purpose. Working toasts never merge.
- Three show at once and the rest wait. Timers run only while a toast shows, and wait while the pointer or focus is on any toast or the page is hidden. F6 reaches the region and F6 again goes back; Escape closes the focused toast. Vim leaves the region out of its panes, as it does other overlays, and keeps its keys away from a focused toast.
- The region sits above popovers and dialogs, so a toast raised from a dialog shows and can be used without closing it. The app keeps it below its top bar with `--toast-inset-top`.
- A control that goes through `useOptimisticChanges` names its change with `failed`, like `move PROJ-1 to Done`. A refused change rolls back and raises "Couldn't move PROJ-1 to Done" with the service's reason; `retry: true` adds Try again, for a change that sets a value so asking twice lands the same.

## Client state and persistence

Server data belongs in TanStack Query and linkable state in Router search params. For client state, use one Zustand store per feature, with per-item values in a map. Add settings to their feature's store, not a store per setting. Use plain `createStore` when the state also lives outside React.

Use [`persistedStore`](../../packages/ui/src/state/persisted.ts) for device-local persistence:

- Name keys `visor:<feature>:<name>`. Validate stored data in `accept`, with helpers such as `hasFields`. A stored value that fails it, like an older shape, gives the defaults, so a shape change needs no migration.
- Local storage serves first-paint preferences; `storage: 'indexeddb'` serves large or growing data. The wrapper handles cross-window updates. Don't access browser storage directly or use session storage.
- Read with selectors such as `useStore(store, state => state.x)`, or `subscribeTo` outside React.
- Before computing an update from a stored value, read through `latest(store)` so a pending cross-window update isn't overwritten.
- Preserve values when changing storage keys. Mark temporary key carry-over code and remove it once every installation has migrated; changing a key must not silently reset preferences.

A skeleton whose rows' heights vary, with words that wrap on a phone or parts that come and go, draws the shape the page last showed on this device: `useRememberHeights` in [`remembered-heights.ts`](../../apps/app/src/web/shared/remembered-heights.ts) keeps each row's height once the real rows show, and the skeleton sizes its bones with `useRememberedHeights` and `heightOf`. Give it the list only once its rows are the real ones, not while it's empty or filtered. Shapes richer than a list of heights keep their own store beside their feature, like a run's (`runs/run-shape.ts`) or a pull request's (`github/pull-shape.ts`). The bench's `shift` group measures a return visit for these; see [the bench](bench.md#layout-shift).

A head script that runs before any module, like the pre-paint theme or the standalone offline page, reads a store through `storedStateScript`. Keep the review-baseline IndexedDB store the only other direct-storage exception. Don't build custom listener sets or `useSyncExternalStore` state containers; subscriptions to browser APIs, the desktop bridge or an open file's session are different.

## Keyboard navigation

Editable bindings live in [the shared keymap](../../packages/shared/src/keybindings.ts). Match them through `keys/keymap.ts`, not `event.key`.

### How Vim navigation works

With Vim on, one window key handler (the app's `apps/app/src/web/vim/useVimNavigation.ts`) reads every key nobody else claimed, in the capture phase, and moves through a pane's rows, controls and tabs with the modules beside it. The screen is a set of panes, as Neovim's windows are, and `src/vim` finds them from the page's structure:

- Always: `aside`, `#main-content`, and anything marked `data-vim-pane`.
- By structure: `main`, `nav`, `header`, `footer`, `[role="toolbar"]`, `[role="region"]`, and a `section` or `article` with an `h1` to `h3` (directly or in its `header`) or `aria-labelledby`.
- In a dialog: tab lists, listboxes, grids and trees that stand on their own.
- Not inside a marked pane, a `data-vim-list`, controls, a scroll or scope view, a widget, an `article` or an `li`. Those own their insides, so a card's header or a list's sections stay part of the pane around them.

The innermost pane holding focus is where moves start. A pane that holds others, like `#main-content` around a page's header, is their frame: it lands only on what's outside them, and comes after a pane it holds as near. A frame entered from outside with nothing of its own passes the move on to the nearest pane it holds, level with focus or not, so a page narrower than the top bar is still below all of it. While a dialog is open its panes are the only ones and the dialog is their frame; menus and listboxes in non-modal popovers keep every key. A list whose rows take only virtual focus, like the palette's results, is reached through the field that drives it: focus lands there in normal mode, `j` and `k` move the highlight, and `Ctrl+K` goes on up from the list.

`Space w` and a letter, like `Space w c` for the conversation, go straight to an area and land as a pane key would. An area offers its key with `usePaneJump` (`apps/app/src/web/vim/usePaneJump.ts`), which registers the leader command while the area is mounted and returns the `data-vim-jump` props to spread on it. Parts of one named pane can each have their own key, like the run header and the conversation's heading. Code keeps `Space w` for its splits. A pane key or `Space w` sets `data-vim-landed` on the pane, or the parts of it, that it lands in, and `vim.css` dims everything else in the page around it, outside dialogs and the phone layout. Overlays opened beside the page, like menus and which-key, stay as they are. The next pane key or `Space w` moves the dim; any other key, a click, a wheel scroll or focus leaving the pane lifts it (`liftPane` in `packages/ui/src/vim/regions.ts`). When the move focuses a pane's own view rather than a row or control in it, like the transcript, that view gets `data-vim-quiet` until it loses focus, which hides its focus ring.

`Ctrl+H/J/K/L` move to the nearest pane in that direction by layout, preferring the one level with focus and the pane just left when going back, unless a pane has come between them since, like a sidebar shown again. A pane in a view that scrolls, like a board's columns or a page in the main content, counts even off screen, and focus scrolls it in. Focus lands where it last was in the pane, else on its `data-vim-pane-focus` spot, its scrolling view, its open row, its first row, a widget's focusable row or its first button or link, looking into shadow roots like the diff's file tree. A text field that's a pane's first control, like a filter row's, is where it lands, in normal mode.

Inside a pane, `j` and `k` move through its rows, `h` and `l` through a row of controls, `gg` and `G` to the ends, and `{` and `}` between sections. Headers, navs, footers and toolbars found as panes are panes of controls. Enter presses a control; Space starts the leader on buttons, links, tabs and rows, and keeps its own meaning on checkboxes, switches, radios, sliders and options. `H` and `L` pick the previous and next tab, wrapping, of the tabs in the focused pane or else the topmost on screen, and go back and forward outside dialogs when there are none. A Vim box like the composer, or a one-line text field with Vim, takes pane keys in normal mode, and a picker's prompt takes tab keys too; other text fields keep their keys. A picker's prompt keeps `Ctrl+J` and `Ctrl+K` for its results unless it's a pane of its own, like the palette's. A view marked `data-vim-scope` that has focus itself, like a device's screen, gets every key but the pane keys.

### One-line text fields

The shared `Input` gives a one-line text field the picker prompts' Vim, `useTextFieldVim` over `prompt-keys`, so pane keys can leave it as they leave the composer. Focus types in insert mode, and a pane key landing there starts in normal mode. Esc or the keymap's `insert.leave`, `jj` by default, goes to normal mode, where the input carries `data-vim="normal"` as a Vim box does, so Vim navigation takes the pane keys and the leader takes Space. Normal mode's motions and operators edit the line, `j`, `k`, `gg` and `G` stay on it, and `i`, `a`, `I` and `A` type again. Enter and an Esc with nothing half typed go on, so a form submits and a search field clears on the second Esc.

Fields where Esc closes something keep their keys without Vim: inside a dialog or popover, a combo box, or a `data-vim-scope` view. Pass `vim={false}` for a field whose keys mean something else, like Vim mapping keys, and pass the field's own `useTextFieldVim()` to show its mode in a `VimMode` beside it, as quick capture does.

### Overrides

Use these only when structure can't say it:

- `data-vim-pane` makes an area a pane, like a feed `div` or the composer: `<div data-vim-pane>`. A name merges parts that read as one: `data-vim-pane="run-header"`. A folded pane keeps it, so `Ctrl+J` lands on its toggle. `data-vim-pane="off"` folds an area into the pane around it, like a Markdown field's toolbar and tabs.
- `data-vim-controls` makes a pane's controls a row for `h` and `l`, like a `div` toolbar: `<div data-vim-pane data-vim-controls>`. Esc in one inside another pane, like the composer's toolbar, goes back to that pane's Vim box.
- `data-vim-pane-focus` is a pane's landing spot, like the composer's Vim box, which starts in normal mode; `i` types.
- `data-vim-list` and `data-vim-item` mark lists and rows: `<ul data-vim-list>`. `j`, `k`, `gg`, `G`, `{` and `}` step through a pane's rows in page order, across lists and sections. Rows of grids, listboxes, trees and menus count without marking. `data-vim-list="controls"` makes a list's links, buttons and disclosures its rows, like Chat details or a list of cards. A standalone list outside any pane is a pane.
- `data-vim-stop` marks a control between rows, like Show more, and `data-vim-section` a section's heading toggle, which starts a section for `{` and `}`. Rows in a separate list, `section` or `details` start one too. Leave icon buttons inside rows unmarked.
- `data-vim-columns` and `data-vim-column` mark lanes for `h` and `l`, like a board's card lists.
- `data-vim-tabs` marks a row of links or buttons that act as tabs for `H` and `L`: `<nav data-vim-tabs>`. Tab lists count without it.
- `data-vim-scroll` marks a view that scrolls itself; its scroll keys belong to it. `data-vim-scope` marks a view that owns all its keys, like the code editor.

### New pages and sections

- Use `header`, `nav`, `aside` and `footer` for what they are, and give sections a heading or `aria-labelledby`.
- Build from the shared pieces that carry their own markup, like `FilterBar`, `BoardColumn`, `FeedComposer` and React Aria tab lists, so their panes come for free.
- Add an override only when the layout is unusual, like a pane that's a plain `div`.
- Add a browser test with Vim on that `Ctrl+J` and `Ctrl+K` reach each area and `j` and `k` move through its rows.

## Pinned bars on phones

A bar pinned to the bottom of a phone layout, like the composer or a save bar, spreads the app's `PINNED_BAR` (`apps/app/src/web/shared/layout/pinned-bar.ts`) on its root. While the on-screen keyboard is up (`data-keyboard`, from `useVisualViewport`) for a field outside it on a touch phone, the bar steps aside with `display: none`, staying mounted, and the field is scrolled above the keyboard; code that focuses into a bar goes through `showPinnedBar` first, since a hidden bar can't take focus.

On a phone the composer is always one row (`data-compact` on `.composer-wrap`, styled in `composer.css`): a + menu, the field, the mic and Send. The + menu holds attaching, linking, a new chat's folder and shell mode. The field grows to four lines, then scrolls. One thin row of chips above it shows the model, its effort, a ring for how full the context is and a ring for the account's fullest usage window, each ring opening the status line's details for it. The row shows while the composer is in use (`data-typing`): while it holds a draft, an attachment, a mode or a send, or once a tap or focus lands in it. They stay through its own menus, sheets and dialogs, which React passes events up from through their portals, until a tap or focus lands outside them all or a message is sent. Focus alone can't hold them, since iOS doesn't focus a tapped button. A new chat shows them at rest (`data-chips`), and so does a composer whose model can't run or whose model list failed. The chips only hide, so the model picker stays mounted for a blocked send to open.

A phone's conversation heading is a slim bar over the transcript that slides away as the owner scrolls down and comes back as they scroll up or reach the top (`data-heading-hidden`, from `useHidingHeading`), and while focus is in it. Only the owner's own scrolls move it, not a reply the transcript follows. Its title opens the navigation sheet to switch chats, and says how many other chats have news.

## Working on it

- Keep components here only when several features need them. They must not depend on tickets, conversations or the dashboard.
- Use color tokens, never hex. Global styles and fonts belong in `assets/`; feature CSS stays with its feature.
- Add a file to `package.json`'s `exports` when another package imports it. Keep unused paths private.

The rest of the structure is in [the monorepo guide](monorepo.md).
