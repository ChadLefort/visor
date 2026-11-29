import { closestVimPane, KEY_OVERLAY, lightNode, MODAL, VIM_SELECTOR } from '@visor/ui/vim/dom';
import { visible } from '@visor/ui/vim/regions';

const TABS = `[role="tablist"], ${VIM_SELECTOR.tabs}`;

const TAB = '[role="tab"], [role="radio"], a[href], button';

const CURRENT =
  '[aria-selected="true"], [aria-current="page"], [aria-checked="true"], [aria-pressed="true"], [data-selected]';

const tabsFor = (target: Element) => {
  const light = lightNode(target);
  const dialog = light instanceof Element ? light.closest(MODAL) : null;
  const pane = light instanceof Element ? closestVimPane(light) : undefined;

  const rows = [...(dialog ?? document).querySelectorAll<HTMLElement>(TABS)].filter(
    (row) => visible(row) && (dialog ? row.closest(MODAL) === dialog : !row.closest(KEY_OVERLAY)),
  );

  return (
    rows.find((row) => row.contains(target)) ??
    rows.find((row) => pane && closestVimPane(row) === pane) ??
    rows.toSorted((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0]
  );
};

export const switchTab = (target: Element, step: 1 | -1) => {
  const row = tabsFor(target);

  if (!row) return false;

  const tabs = [...row.querySelectorAll<HTMLElement>(TAB)].filter(
    (tab) => visible(tab) && !tab.matches(':disabled, [aria-disabled="true"]'),
  );

  const at = tabs.findIndex((tab) => tab.matches(CURRENT));
  const next = tabs.at((at + step) % tabs.length);

  if (!next || tabs.length < 2) return false;

  const focused = row.contains(target);

  next.click();

  if (focused) next.focus();

  return true;
};
