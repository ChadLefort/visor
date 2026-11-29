import { NEEDS_YOU_SHOWN } from '@visor/shared/needs-you';
import { hasFields, isBoolean, isRecordOf, persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import { useStore } from 'zustand';

export type NeedsShape = { rows: number; more: boolean; dismissed: boolean };

export type SectionShape = {
  heading: string;
  action: boolean;
  open: boolean;
  rows: number;
  height: number;
};

type SidebarShape = {
  needs: NeedsShape;
  lists: Record<string, SectionShape[]>;
  /** Whether the top bar's project opened a menu of the others, which there are two or more for. */
  projectMenu: boolean;
};

const isCount = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

const isSize = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const isNeeds = (value: unknown): value is NeedsShape =>
  hasFields<NeedsShape>(value, { rows: isCount, more: isBoolean, dismissed: isBoolean });

const isSection = (value: unknown): value is SectionShape =>
  hasFields<SectionShape>(value, {
    heading: (field) => typeof field === 'string',
    action: isBoolean,
    open: isBoolean,
    rows: isCount,
    height: isSize,
  });

const isSections = (value: unknown): value is SectionShape[] =>
  Array.isArray(value) && value.every(isSection);

// Until it's seen once, Needs you is full, the usual case, no view has lists to remember and
// there's one project, as when the first is added.
const shape = persistedStore<SidebarShape>({
  key: 'visor:sidebar:shape',
  defaults: {
    needs: { rows: NEEDS_YOU_SHOWN, more: true, dismissed: false },
    lists: {},
    projectMenu: false,
  },
  accept: (value): value is SidebarShape =>
    hasFields<SidebarShape>(value, {
      needs: isNeeds,
      lists: (field) => isRecordOf(field, isSections),
      projectMenu: isBoolean,
    }),
});

export const useNeedsShape = () => useStore(shape, (state) => state.needs);

export const useListsShape = (view: string): SectionShape[] | undefined =>
  useStore(shape, (state) => state.lists[view]);

export const useProjectMenuShape = () => useStore(shape, (state) => state.projectMenu);

export const useRememberProjectMenu = (menu: boolean | undefined) => {
  useEffect(() => {
    if (menu !== undefined && shape.getState().projectMenu !== menu) {
      shape.setState({ projectMenu: menu });
    }
  }, [menu]);
};

export const useRememberNeeds = (settled: NeedsShape | undefined) => {
  const rows = settled?.rows;
  const more = settled?.more;
  const dismissed = settled?.dismissed;

  useEffect(() => {
    if (rows === undefined || more === undefined || dismissed === undefined) return;

    const { needs } = shape.getState();

    if (needs.rows !== rows || needs.more !== more || needs.dismissed !== dismissed) {
      shape.setState({ needs: { rows, more, dismissed } });
    }
  }, [rows, more, dismissed]);
};

// A hidden element, like a folded list or a sidebar a phone doesn't show, takes no room.
const shown = (element: Element) => element.getClientRects().length > 0;

const room = (element: Element) => {
  if (!shown(element)) return 0;

  const { marginTop, marginBottom } = getComputedStyle(element);

  return (
    element.getBoundingClientRect().height +
    Number.parseFloat(marginTop) +
    Number.parseFloat(marginBottom)
  );
};

// The heading's own words, without the count beside them, which can change by the next load.
const headed = (element: Element): SectionShape => {
  const toggle = element.querySelector('.ticket-heading-toggle') ?? element;

  return {
    heading: [...toggle.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent)
      .join('')
      .trim(),
    action: Boolean(element.querySelector('.ticket-heading-actions')),
    open: toggle.getAttribute('aria-expanded') !== 'false',
    rows: 0,
    height: 0,
  };
};

const ROW = '[role="row"], .project-row';

const readSections = (content: Element) => {
  const sections: SectionShape[] = [];

  for (const child of content.children) {
    if (child.classList.contains('ticket-heading')) {
      sections.push(headed(child));
      continue;
    }

    const last = sections.at(-1) ?? { heading: '', action: false, open: true, rows: 0, height: 0 };

    if (!sections.length) sections.push(last);

    last.rows += [...child.querySelectorAll(ROW)].filter(
      (row) => shown(row) && !row.parentElement?.closest(ROW),
    ).length;
    last.height = Math.round((last.height + room(child)) * 100) / 100;
  }

  return sections;
};

/**
 * A list of `section`s that each open on their own heading, like GitHub's repositories: the room and
 * rows under each heading, whose words are the list's data rather than fixed, so they aren't kept.
 * The room runs from under the heading's margin to the section's end, where the last row's margin
 * folds into the next heading's.
 */
export const readHeadedSections = (list: Element) =>
  [...list.querySelectorAll(':scope > section')].map((section): SectionShape => {
    const heading = section.querySelector(':scope > .ticket-heading');

    const below = heading
      ? heading.getBoundingClientRect().bottom +
        Number.parseFloat(getComputedStyle(heading).marginBottom)
      : section.getBoundingClientRect().top;

    return {
      heading: '',
      action: false,
      open: true,
      rows: [...section.querySelectorAll('.ticket-item')].filter(shown).length,
      height: Math.round((section.getBoundingClientRect().bottom - below) * 100) / 100,
    };
  });

const sameSections = (a: SectionShape[] | undefined, b: SectionShape[]) =>
  a?.length === b.length &&
  a.every((section, index) =>
    (Object.keys(section) as (keyof SectionShape)[]).every(
      (key) => section[key] === b[index]?.[key],
    ),
  );

export const useRememberLists = (
  content: HTMLElement | null,
  view: string,
  read: (content: Element) => SectionShape[] = readSections,
) => {
  useEffect(() => {
    if (!content) return;

    let frame = 0;

    const record = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!shown(content)) return;

        const sections = read(content);

        if (!sameSections(shape.getState().lists[view], sections)) {
          shape.setState(({ lists }) => ({ lists: { ...lists, [view]: sections } }));
        }
      });
    };

    const observer = new MutationObserver(record);

    observer.observe(content, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'aria-expanded'],
    });
    record();

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [content, view, read]);
};
