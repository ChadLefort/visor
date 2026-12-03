# FormModal

Storybook: [`packages/ui/src/dialogs/FormModal.stories.tsx`](../../../../packages/ui/src/dialogs/FormModal.stories.tsx) (`bun run storybook`).

A create or edit form over the page with a pinned header, a scrolling body and a pinned footer rule. Full screen on phones.

**Use it** for multi-field create and edit flows such as tasks, crons and settings drafts. `FormModal` in `packages/ui/src/dialogs/FormModal.tsx` wraps React Aria's `ModalOverlay`, `Modal`, `Dialog` and `Form` (isolating `FormContext` so a nested dialog never submits an outer form).

- Overlay: `overlay-tint` under `overlay-blur` (6px). Panel on `panel`, 1px `border`, `radius-xl`, up to `1080px` wide (configurable via `--form-modal-width`), no shadow.
- Header: `bar-height` tall with `border-subtle` below, `text-lg` weight 600 title (or custom `heading`), optional `actions`, and a Close `IconButton` on the right.
- Body: `.form-modal-body` scrolls independently; compose `.form-modal-main` beside an optional `.form-modal-details` column on `panel-dark`.
- Footer: `border-subtle` above, optional leading `footer` actions (such as Delete) and a right-aligned `button-approve` submit button. Save errors appear above the footer in an `ErrorNotice`; draft blockers appear in a `status` line.
- Dismissal: Escape, backdrop click and Close leave without saving, and are disabled while `pending` is true. The delegated save shortcut (`edit.save`, Cmd+Enter / Ctrl+Enter) works from any field inside the body.

**The consumer provides** `title`, `form` (`DraftForm`), `pending`, `canSave`, `saveLabel`, `onClose`, field children, and optional `error`, `problem`, `validationErrors`, `heading`, `actions` and `footer`.

**Don't** use `FormModal` for a simple yes/no confirmation (use `ConfirmDialog`), or allow dismissal while a save request is in flight.
