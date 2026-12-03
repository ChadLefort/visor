# PasswordField

Storybook: [`packages/ui/src/forms/PasswordField.stories.tsx`](../../../../packages/ui/src/forms/PasswordField.stories.tsx) (`bun run storybook`).

A labelled password input with a reveal toggle and an optional four-bar strength meter.

**Use it** for sign-in, setup and password change forms. `PasswordField` in `packages/ui/src/forms/PasswordField.tsx` composes React Aria's `TextField`, `Group`, `Input` and `ToggleIconButton` so the input and visibility switch share one border and one focus ring.

- Box: `.password-input` on `bg` with 1px `border`, `radius-sm` and `control-height` (40px). Invalid switches the border to `danger`; disabled drops opacity to 60%.
- Reveal switch: a `ToggleIconButton` positioned inside the trailing edge (`Eye` / `EyeOff`), keeping a constant accessible label ("Show password") and toggling `aria-pressed`.
- Strength meter (`showStrength`): React Aria `Meter` with four `4px` pill segments colored by level (1 `danger`, 2 `warning`, 3 `accent`, 4 `green`), with the level word and advisory status hint rendered outside `role="meter"` from `@visor/shared/auth/password-strength`.

**Focus.** Focus inside either the input or the reveal button draws one 2px `info` ring around `.password-input` (`[data-focus-within]`).

**The consumer provides** `label`, controlled `value` and `onChange`, `autoComplete` (`current-password` or `new-password`), optional `description`, `errorMessage`, `showStrength` and `disallow` terms for new passwords.

**Don't** pass `noPasswordManager` on login fields or hide the reveal button.
