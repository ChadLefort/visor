# BottomSheet

Storybook: [`packages/ui/src/bottom-sheet/BottomSheet.stories.tsx`](../../../../packages/ui/src/bottom-sheet/BottomSheet.stories.tsx) (`bun run storybook`).

A modal sheet rising from the bottom edge of the screen, paired with `ResponsivePopover` so desktop popovers become sheets on phones.

**Use it** for mobile menus, filters and secondary editors. `BottomSheet` in `packages/ui/src/bottom-sheet/BottomSheet.tsx` wraps React Aria's `SheetOverlay`, `SheetBackdrop`, `Sheet` and `SheetContent`; `ResponsivePopover` and `ResponsiveSelectPopover` in `packages/ui/src/responsive/ResponsivePopover.tsx` render a `Popover` on wide viewports and switch to `BottomSheet` below the phone breakpoint.

- Surface: `panel` fill marked `data-popup` so it stays solid over translucent Mac windows, over the same faint `overlay-tint` and 6px `overlay-blur` as dialogs.
- Header: `.bottom-sheet-heading` with the sheet `Heading` and a right-aligned close button labelled `"Close <title>"`.
- Entrance and focus: content stays `inert` while the sheet enters so autofocus never interrupts the native entrance scroll, then moves focus to the first enabled input or menu item once settled. `keepAtRest` keeps the sheet aligned if the keyboard hides or late data resizes it.

**The consumer provides** `title`, `isOpen`, `onOpenChange`, optional `describedBy`, `contentClassName`, and children (or dialog render function). For triggers that work on both desktop and phones, prefer `ResponsivePopover`.

**Don't** stack multiple sheets at once or force autofocus during the entrance transition.
