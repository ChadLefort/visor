const FOCUSABLE =
  ':is(input:not([type="hidden"]), button, select, textarea, a[href], [tabindex]):not([tabindex="-1"], [disabled])';

const focusable = (element: Element | null | undefined) =>
  element instanceof HTMLElement && element.matches(FOCUSABLE) ? element : undefined;

const reveal = (element: HTMLElement) => {
  for (let at = element.parentElement; at; at = at.parentElement) {
    if (at instanceof HTMLDetailsElement && !at.open) at.open = true;

    if (at.hidden && at.id) {
      document
        .querySelector<HTMLElement>(`[aria-controls="${CSS.escape(at.id)}"][aria-expanded="false"]`)
        ?.click();
    }
  }
};

export const focusSetting = (root: HTMLElement, id: string) => {
  const found = root.querySelector(`[data-setting-id="${CSS.escape(id)}"]`);

  if (!(found instanceof HTMLElement)) return false;

  reveal(found);

  const target = focusable(found) ?? found.querySelector<HTMLElement>(FOCUSABLE);

  // A control that's off while its data loads gets focus once it's on.
  if (!found.checkVisibility() || (!target && found.matches(':disabled, :has(:disabled)'))) {
    return false;
  }

  // Shown is done, even with nothing to focus, so a later change can't take focus away.
  found.scrollIntoView({ block: 'center' });
  target?.focus({ preventScroll: true });

  return true;
};
