import { isArchived } from '@visor/shared/chats/archive';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { isRemote, itemNeed, listedNeeds, needsNow } from '@visor/shared/needs-you/listed-needs';
import type { Need } from '@visor/shared/needs-you/listed-needs';
import type { Needs } from '@visor/shared/needs-you/needs-you-rows';
import { priorityItems } from '@visor/shared/needs-you/priority';
import { listedProjects } from '@visor/shared/projects/listed-projects';
import { sectionItems } from '@visor/shared/sections/section-items';
import { projectSection, sectionOf } from '@visor/shared/sections/sections';
import type { SectionId } from '@visor/shared/sections/sections';
import { foldedRuns, runsOf, runsUnfolded } from '@visor/shared/workflow/run-rows';

import { isInPlace } from '../start/place';
import type { ChatPlace } from '../start/place';

export type ChatGroup = {
  id: 'needs-you' | 'pinned' | 'here' | 'snoozed' | SectionId;
  label: string;
  rows: readonly Need[];
  runs: ReadonlyMap<string, readonly Ticket[]>;
};

const latestFirst = (a: Ticket, b: Ticket) => b.updatedAt.localeCompare(a.updatedAt);

export const chatOf = (need: Need) =>
  need.kind === 'item' && !isRemote(need.item) ? need.item : undefined;

const needsShown = (dashboard: Dashboard, needs: Needs | undefined, now: number) => {
  const here = needsNow(dashboard, now);

  if (!needs) return here.waiting.map(itemNeed);

  const linked = needs.rows.flatMap(({ source }) => (source.kind === 'linked' ? source.item : []));

  return listedNeeds(needs.rows, { here, linked, now });
};

type Section = { id: ChatGroup['id']; label: string; items: Ticket[] };

const sectionGroups = (
  dashboard: Dashboard,
  place: ChatPlace | undefined,
  shown: ReadonlySet<string>,
): Section[] => {
  const home = place && projectSection(place.repository);

  const strays = conversationsOf<Ticket>(dashboard).filter(
    (item) => place && !shown.has(item.key) && sectionOf(item) !== home && isInPlace(item, place),
  );

  const placed = new Set([...shown, ...strays.map(({ key }) => key)]);
  const itemsIn = (id: SectionId) => sectionItems(dashboard, id, placed);

  const projects = listedProjects(dashboard.projects ?? [], dashboard.sections).map(
    ({ project }) => ({ id: projectSection(project.path), label: project.name }),
  );

  const own = projects.find(({ id }) => id === home);

  return [
    ...(home && place
      ? [
          {
            id: 'here' as const,
            label: own?.label ?? place.name,
            items: [...itemsIn(home), ...strays],
          },
        ]
      : []),
    { id: 'chats', label: 'Chats', items: itemsIn('chats') },
    { id: 'unsorted', label: 'Unsorted', items: itemsIn('unsorted') },
    ...projects
      .filter(({ id }) => id !== home)
      .map((project) => ({ ...project, items: itemsIn(project.id) })),
  ];
};

export const chatGroups = (
  dashboard: Dashboard | undefined,
  place: ChatPlace | undefined,
  needs?: Needs,
  now = Date.now(),
): ChatGroup[] => {
  if (!dashboard) return [];

  const hidden = new Set([
    ...foldedRuns(dashboard),
    ...conversationsOf(dashboard).flatMap((item) => (isArchived(item) ? [item.key] : [])),
  ]);

  const waiting = needsShown(dashboard, needs, now);
  const snoozed = priorityItems(dashboard, now).snoozed.filter(({ key }) => !hidden.has(key));

  for (const { id } of waiting) hidden.add(id);

  for (const { key } of snoozed) hidden.add(key);

  const pinned = (dashboard.pins ?? []).flatMap((pin) =>
    pin.kind === 'item' && !hidden.has(pin.key)
      ? conversationsOf<Ticket>(dashboard).filter(({ key }) => key === pin.key)
      : [],
  );

  const shown = new Set([...hidden, ...pinned.map(({ key }) => key)]);

  const chats = [
    { id: 'pinned' as const, label: 'Pinned', items: pinned },
    ...sectionGroups(dashboard, place, shown),
    { id: 'snoozed' as const, label: 'Snoozed', items: snoozed },
  ];

  return [
    { id: 'needs-you' as const, label: 'Needs you', rows: waiting },
    ...chats.map(({ items, ...group }) => ({ ...group, rows: items.map(itemNeed) })),
  ]
    .filter(({ rows }) => rows.length)
    .map((group) => ({
      ...group,
      runs: new Map(group.rows.map(({ id }) => [id, runsOf(dashboard, id)])),
    }));
};

export const recentGroups = (groups: readonly ChatGroup[], most: number) =>
  groups.flatMap((group) => {
    if (group.id === 'needs-you') return { ...group, rows: group.rows.slice(0, most) };

    if (group.id !== 'here') return [];

    const latest = group.rows.flatMap((row) => chatOf(row) ?? []).toSorted(latestFirst);

    return { ...group, rows: latest.slice(0, most).map(itemNeed) };
  });

export const groupChats = (groups: readonly ChatGroup[]) =>
  groups.flatMap(({ rows, runs }) =>
    rows.flatMap((row) => [chatOf(row) ?? [], runs.get(row.id) ?? []].flat()),
  );

export const showsRuns = (ticket: Ticket, runs: readonly Ticket[], open = '') => {
  const states = [
    ...runs.map(({ runOf }) => runOf?.state),
    ...(ticket.runs ?? []).map(({ state }) => state),
  ];

  const lively = states.some((state) => state === 'working' || state === 'waiting');

  return runsUnfolded({ waiting: lively || ticket.key === open, runs, open });
};

export const latestChat = (dashboard: Dashboard, place: ChatPlace) =>
  conversationsOf<Ticket>(dashboard)
    .filter((item) => !item.archivedAt && isInPlace(item, place))
    .sort(latestFirst)[0];
