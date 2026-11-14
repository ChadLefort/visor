import {
  closestVimPane,
  COLLECTION,
  KEY_OVERLAY,
  VIM_ATTRIBUTE,
  VIM_SELECTOR,
} from '@visor/ui/vim/dom';
import type { MotionKey } from '@visor/ui/vim/motions';
import { clamp, paneName, visible } from '@visor/ui/vim/regions';

/** What j and k step through in a pane, across its lists and sections, like Tab would. */
const STOP = [
  VIM_SELECTOR.item,
  VIM_SELECTOR.stop,
  VIM_SELECTOR.section,
  `[${VIM_ATTRIBUTE.list}="controls"] :is(button, a[href], summary)`,
  '[role="row"]:not(:has([role="columnheader"]))',
  '[role="option"]',
  '[role="treeitem"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
].join(',');

/** Where focus can be for j and k to step through the pane's rows. */
export const ROW_TARGET = `${STOP}, ${VIM_SELECTOR.list}`;

// Dialogs and menus keep their keys, the Board's lanes step their own way, and views that scroll
// themselves or own all their keys aren't rows.
const APART = `${KEY_OVERLAY}, ${VIM_SELECTOR.columns}, ${VIM_SELECTOR.scroll}, ${VIM_SELECTOR.scope}`;

const GROUP = `section, details, [role="group"], ${VIM_SELECTOR.list}, ${COLLECTION}`;
const JUMP = 8;

export type RowMotion = MotionKey | { motion: 'section-down' | 'section-up'; count?: number };

const closestPane = (element: Element) => closestVimPane(element) ?? document.body;

// The pane's elements: one, or all those sharing its name, like the sidebar's Needs you and lists.
const paneOf = (element: Element) => {
  const pane = closestPane(element);
  const name = paneName(pane);

  return name
    ? [...document.querySelectorAll<HTMLElement>(`[${VIM_ATTRIBUTE.pane}="${CSS.escape(name)}"]`)]
    : [pane];
};

const stopsIn = (pane: readonly HTMLElement[]) => {
  const parts = new Set(pane);

  return pane
    .flatMap((part) => [...part.querySelectorAll<HTMLElement>(STOP)])
    .filter(
      (stop) =>
        visible(stop) &&
        !stop.matches(':disabled, [aria-disabled="true"]') &&
        !stop.parentElement?.closest(STOP) &&
        !stop.closest(APART) &&
        parts.has(closestPane(stop)),
    );
};

const groupOf = (stop: Element, pane: readonly Element[]) => {
  const group = stop.parentElement?.closest(GROUP);

  return group && pane.some((part) => part.contains(group)) ? group : undefined;
};

const related = (a: Element, b: Element) => a.contains(b) || b.contains(a);

/**
 * Stops split into sections: a data-vim-section heading starts one, and so does a row in a list or
 * section apart from those already in this one, like the next repository's pull requests.
 */
const sectionsOf = (stops: readonly HTMLElement[], pane: readonly Element[]) => {
  const sections: number[][] = [];
  let groups: Element[] = [];

  stops.forEach((stop, index) => {
    const group = groupOf(stop, pane);
    const current = sections.at(-1);

    const starts =
      stop.hasAttribute(VIM_ATTRIBUTE.section) ||
      (group && groups.length > 0 && !groups.some((other) => related(other, group)));

    if (current && !starts) current.push(index);
    else {
      sections.push([index]);
      groups = [];
    }

    if (group) groups.push(group);
  });

  return sections;
};

// A section's first row, past its heading and controls like Show more, or its heading when it's
// folded away.
const landing = (stops: readonly HTMLElement[], section: readonly number[] = []) =>
  section.find(
    (index) => !stops[index]?.matches(`${VIM_SELECTOR.section}, ${VIM_SELECTOR.stop}`),
  ) ?? section[0];

const sectionIndex = (
  stops: readonly HTMLElement[],
  pane: readonly Element[],
  position: number,
  { motion, count = 1 }: RowMotion,
) => {
  const sections = sectionsOf(stops, pane);
  const current = sections.findIndex((section) => section.includes(position));
  const next = current + (motion === 'section-down' ? count : -count);

  return landing(stops, sections[clamp(next, sections.length)]);
};

const rowIndex = (index: number, length: number, { motion, count }: RowMotion) => {
  switch (motion) {
    case 'down':
      return index + (count ?? 1);
    case 'up':
      return index - (count ?? 1);
    case 'first':
      return (count ?? 1) - 1;
    case 'last':
      return count ? count - 1 : length - 1;
    case 'half-down':
    case 'page-down':
      return index + JUMP;
    case 'half-up':
    case 'page-up':
      return index - JUMP;
    default:
      return undefined;
  }
};

/**
 * Moves focus through the active pane's rows in page order: rows of every list and collection, and
 * the data-vim-stop controls between them, crossing from one list or section into the next. Focusing
 * a collection's own item keeps React Aria's focus and selection where it expects them.
 */
export const moveThroughPane = (target: Element, motion: RowMotion) => {
  if (target.closest(APART)) return false;

  const pane = paneOf(target);
  const stops = stopsIn(pane);
  const at = stops.findIndex((stop) => stop.contains(target));

  // A widget's own controls, like a list page's tabs, keep the widget's keys.
  if (
    !stops.length ||
    (at < 0 && (!target.closest(VIM_SELECTOR.list) || target.closest(COLLECTION)))
  )
    return false;

  // Off a row, like a list's heading button, j goes to the row after it and k to the one before.
  const before = stops.filter(
    (stop) => stop.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).length;

  const last = at < 0 ? before - 1 : at;

  const next =
    motion.motion === 'section-down' || motion.motion === 'section-up'
      ? sectionIndex(stops, pane, last, motion)
      : rowIndex(at < 0 && motion.motion === 'up' ? before : last, stops.length, motion);

  if (next === undefined) return false;

  stops[clamp(next, stops.length)]?.focus();

  return true;
};
