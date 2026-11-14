import {
  COLLECTION,
  isControlsPane,
  KEY_OVERLAY,
  VIM_ATTRIBUTE,
  VIM_SELECTOR,
  vimKeyOwner,
} from '@visor/ui/vim/dom';
import { isEditable } from '@visor/ui/vim/keys';
import type { MotionKey } from '@visor/ui/vim/motions';
import { clamp, paneName, visible } from '@visor/ui/vim/regions';

const CONTROL = 'button, a[href], select, [tabindex]:not([tabindex="-1"])';

type Placed = { control: HTMLElement; rect: DOMRect };

// Its controls, and those of the other parts of its pane, like a header's second row.
const barsOf = (bar: Element) => {
  const name = paneName(bar);

  return name
    ? [
        ...document.querySelectorAll(
          `${VIM_SELECTOR.controls}[${VIM_ATTRIBUTE.pane}="${CSS.escape(name)}"]`,
        ),
      ]
    : [bar];
};

// Text fields keep typing, so h and l step past them; Tab still reaches them.
const controlsOf = (bars: readonly Element[]) =>
  bars
    .flatMap((bar) => [...bar.querySelectorAll<HTMLElement>(CONTROL)])
    .filter(
      (control) =>
        visible(control) &&
        bars.some((bar) => bar === vimKeyOwner(control)) &&
        !control.matches(':disabled, [aria-disabled="true"]') &&
        !isEditable(control) &&
        !control.parentElement?.closest(CONTROL),
    );

// Reading order: rows from the top, each from the left. A control starts a row below the others'.
const visualRows = (controls: readonly HTMLElement[]) => {
  const placed = controls
    .map((control) => ({ control, rect: control.getBoundingClientRect() }))
    .sort((a, b) => a.rect.top - b.rect.top);

  const rows: Placed[][] = [];

  for (const item of placed) {
    const row = rows.at(-1);
    const middle = (item.rect.top + item.rect.bottom) / 2;

    if (row && row.some(({ rect }) => middle < rect.bottom)) row.push(item);
    else rows.push([item]);
  }

  return rows.map((row) => row.toSorted((a, b) => a.rect.left - b.rect.left));
};

const centerX = (rect: DOMRect) => (rect.left + rect.right) / 2;

const nearestIn = (row: readonly Placed[], from: DOMRect) =>
  row.toSorted(
    (a, b) => Math.abs(centerX(a.rect) - centerX(from)) - Math.abs(centerX(b.rect) - centerX(from)),
  )[0];

/**
 * In a pane of controls, like a top bar or a page's header: h and l step through
 * them in reading order, j and k to the nearest one a row down or up, and gg and G to the first
 * and last. A collection inside, like tabs, keeps its keys.
 */
export const moveInControls = (target: Element, { motion, count = 1 }: MotionKey) => {
  const owner = vimKeyOwner(target);
  const bar = owner && isControlsPane(owner) ? owner : undefined;

  if (!bar || target.closest(`${KEY_OVERLAY}, ${COLLECTION}`)) return false;

  const rows = visualRows(controlsOf(barsOf(bar)));
  const order = rows.flat();
  const at = order.findIndex(({ control }) => control.contains(target));
  const row = rows.findIndex((items) => items.some(({ control }) => control.contains(target)));
  const vertical = motion === 'down' || motion === 'up';
  const step = motion === 'down' || motion === 'right' ? count : -count;

  if (!order.length) return false;

  let next: Placed | undefined;

  if (motion === 'first' || motion === 'last') next = motion === 'first' ? order[0] : order.at(-1);
  else if (vertical && at >= 0) {
    const current = order[at];
    const other = rows[clamp(row + step, rows.length)];

    next = current && other && nearestIn(other, current.rect);
  } else if (vertical || motion === 'left' || motion === 'right')
    next = order[clamp(at + step, order.length)];
  else return false;

  next?.control.focus();

  return true;
};

/**
 * Esc in a row of controls inside another pane, like the composer's toolbar, goes back to that
 * pane's Vim box, which starts in normal mode.
 */
export const leaveControls = (target: Element) => {
  const outer = target.closest(VIM_SELECTOR.controls)?.parentElement?.closest(VIM_SELECTOR.pane);
  const box = outer?.querySelector<HTMLElement>(VIM_SELECTOR.paneFocus);

  if (!box) return false;

  box.focus();
  box.dispatchEvent(new Event('vimpanefocus', { bubbles: true }));

  return true;
};
