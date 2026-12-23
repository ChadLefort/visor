import { INSTANCES_EVENT, LINK_EVENT, LINKED_NOW_EVENT } from '../link/instances';
import { SSE_EVENTS, VIEW_STREAMS } from './transport';

export const QUERY_ROOTS = {
  settings: ['settings'],
  extensionPairings: ['browser-extension', 'pairings'],
  link: ['link'],
  linkedNow: ['instances', 'now'],
} as const;

export const DASHBOARD_NOTICES = [
  { event: VIEW_STREAMS.dashboard.notice, key: QUERY_ROOTS.extensionPairings },
  { event: INSTANCES_EVENT, key: QUERY_ROOTS.settings },
  { event: LINKED_NOW_EVENT, key: QUERY_ROOTS.linkedNow },
  { event: LINK_EVENT, key: QUERY_ROOTS.link },
  // A change from another device, or from Visor itself, reaches each open page.
  { event: SSE_EVENTS.settingsChanged, key: QUERY_ROOTS.settings },
] as const;
