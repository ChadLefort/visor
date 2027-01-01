# TextField

Storybook: [`packages/ui/src/controls/controls.TextField.stories.tsx`](../../../../packages/ui/src/controls/controls.TextField.stories.tsx) (`bun run storybook`).

A labelled text input: label above, a 28px field on `bg`, optional description and error below.

**Use it** for every single-line or multi-line text entry. Text fields, number fields and selects share the one `.field` shape.

- Label: `text-sm` at 500 in `text`, `space-2` above the input.
- Input: `control-height`, `space-3` side padding, `border`, `radius-sm`, fill `bg`, value in `text` at 14px on desktop and 16px on phones (`--input-text`), placeholder in `dim`.
- Description (`slot="description"`): `muted` at `text-sm`.
- Invalid: border `danger`, error text in `danger` at `text-sm`.
- `field-mono` sets the value in JetBrains Mono for paths, branches and commands.

**Focus.** A field rings only when Tab brought focus there (`data-tab-focus` on the root, from `packages/ui/src/controls/tab-focus.ts`). A clicked field, or one a popover, menu or dialog focused, shows just its caret. A Vim-mode field always rings, in its mode's color. A field made of several parts (search with an icon) rings once around the whole field.

**The consumer provides** a visible label, the value and `onChange` through TanStack Form, an optional description and validation message. Render React Aria's `TextField` with the shared `Input` from `controls.tsx` or React Aria's `TextArea`. Give `Input` `noPasswordManager` to keep password managers off a field that isn't a login; `TextArea` takes no such guard.

**Don't** shrink the text below 16px on phones (iOS zooms), or repeat the label as placeholder text.
