# Toast

Storybook: [`packages/ui/src/toasts/Toasts.stories.tsx`](../../../../packages/ui/src/toasts/Toasts.stories.tsx) (`bun run storybook`).

Brief news about something the owner just did, or that happened in the background, while the page stays put.

**Use it** through `toast` in `packages/ui/src/toasts/toast.ts`: `toast.show` (neutral), `toast.success`, `toast.info`, `toast.warning`, `toast.error`, and `toast.promise` for working that becomes a success or an error in place. `Toasts` in `packages/ui/src/toasts/Toasts.tsx` is the one React Aria toast region, mounted in the app's root.

- Fill `panel` for every kind, 1px `border`, `radius-lg`, `shadow-popover`, up to 420px wide. Padding 8px, 8px, 8px and 16px on one line; 12px top and bottom with a detail line.
- Icon at 18px: none for neutral, circle check in `green`, loading ring in `teal`, info in `info`, triangle alert in `warning`, circle alert in `danger`.
- Title `text-sm` at weight 500 in `text`; detail `text-sm` in `muted`. Text wraps and never truncates. With a detail line the icon, action and close line up with the title.
- One action at most, as a text button in `accent`, and a close icon button (`dim`) that is always there.
- Top right on a wide screen, 16px under the top bar and 24px from the edge; across the foot of a phone 12px above the home indicator, or above the bar pinned there (the composer or a save bar, which the app measures as `--toast-inset-bottom`), with 16px text and 44px targets, the action on its own row under a detail line. Newest nearest the edge, `space-2` apart, three at once.
- Neutral and success stay 5 seconds, info 8; warning and error stay until closed or their action is used. Timers wait while the pointer or focus is on any toast.
- A 150ms rise and fade in, none with reduced motion. Closing removes it at once.

**The consumer provides** the title as what happened ("Dismissed PROJ-1042", "Couldn't ask ada to review"), an optional detail with the reason or what still holds (the server's message for an error), and at most one action named as a verb: Undo, Try again, Resume, Open.

**Don't** tint the surface by kind, add an accent rail, use one for a page that failed to load or for field validation, or put links or long text in one.
