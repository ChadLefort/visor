# ErrorNotice

Storybook: [`packages/ui/src/feedback/ErrorNotice.stories.tsx`](../../../../packages/ui/src/feedback/ErrorNotice.stories.tsx) (`bun run storybook`).

An inline alert banner for failed loads, failed saves and blockers that must stay visible where the user is working.

**Use it** inside pages, cards, forms and dialogs when an operation fails and the error should remain on screen. `ErrorNotice` in `packages/ui/src/feedback/ErrorNotice.tsx` renders a `role="alert"` `.notice.notice-error` container with an `AlertCircle` icon and an optional `Try again` action.

- Surface: soft red tint (`color-mix(in srgb, var(--red) 3%, transparent)`) with a 1px red border (`22%`), `radius-sm` and 12px padding.
- Content: 17px `AlertCircle` icon aligned with the first line, `red` message text wrapping cleanly (`overflow-wrap: anywhere`), and an optional trailing `text-button` ("Try again" with an arrow) when `retry` is passed.
- Placement: inline above form actions (as in `FormModal`), inside `ConfirmDialog`, or in place of a failed query section (`QueryErrorNotice`).

**The consumer provides** a plain sentence explaining what failed and what still holds (consequences, not apologies), and an optional `retry` callback when the user can immediately re-attempt the request.

**Don't** use a toast for a failed page load or form validation error, and don't add an accent rail down the left edge.
