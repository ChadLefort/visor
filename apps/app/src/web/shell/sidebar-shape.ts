import { NEEDS_YOU_SHOWN } from '@visor/shared/needs-you';
import { hasFields, isBoolean, isRecordOf, persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import { useStore } from 'zustand';

/** Needs you as it last settled: the rows it showed before Show more, and the buttons under them. */
export type NeedsShape = { rows: number; more: boolean; dismissed: boolean };

/** One of the lists under Needs you as it last showed: its heading, then the room its rows took. */
export type SectionShape = {
  /** Its heading, or empty for anything above the first one. */
  heading: string;
  /** Buttons beside the heading, like Recent's new chat, which make it taller. */
  action: boolean;
  open: boolean;
  rows: number;
  /** The room under the heading, in CSS pixels. */
  height: number;
};

/** What the shell held when it last had everything, so its skeleton takes the same room. */
type SidebarShape = {
  needs: NeedsShape;
  /** Each view's lists under Needs you, by the view's id. */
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

/** Remembers whether the top bar's project opens a menu, once the dashboard has named it. */
export const useRememberProjectMenu = (menu: boolean | undefined) => {
  useEffect(() => {
    if (menu !== undefined && shape.getState().projectMenu !== menu)
      shape.setState({ projectMenu: menu });
  }, [menu]);
};

/** Remembers how Needs you settled, once every read it lists from has answered. */
export const useRememberNeeds = (settled: NeedsShape | undefined) => {
  const rows = settled?.rows;
  const more = settled?.more;
  const dismissed = settled?.dismissed;

  useEffect(() => {
    if (rows === undefined || more === undefined || dismissed === undefined) return;

    const { needs } = shape.getState();

    if (needs.rows !== rows || needs.more !== more || needs.dismissed !== dismissed)
      shape.setState({ needs: { rows, more, dismissed } });
  }, [rows, more, dismissed]);
};

// A hidden element, like a folded list or a sidebar a phone doesn't show, takes no room.
const shown = (element: Element) => element.getClientRects().length > 0;

const room = (element: Element) => {
  if (!shown(element)) return 0;

  const { marginTop, marginBottom } = getComputedStyle(element);

  return element.getBoundingClientRect().height + parseFloat(marginTop) + parseFloat(marginBottom);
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

// A list's rows, and a project's in Projects, but not the chats listed inside a project's row.
const ROW = '[role="row"], .project-row';

/** The lists' sections as they lie in `content`, each heading with the room and rows under it. */
export const readSections = (content: Element) => {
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
      ? heading.getBoundingClientRect().bottom + parseFloat(getComputedStyle(heading).marginBottom)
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

/**
 * Remembers the view's lists from `content`, the lists' scrolling box, whenever they change while
 * it's given: only once the dashboard has landed, and only while it's in sight.
 */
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

        if (!sameSections(shape.getState().lists[view], sections))
          shape.setState(({ lists }) => ({ lists: { ...lists, [view]: sections } }));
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
