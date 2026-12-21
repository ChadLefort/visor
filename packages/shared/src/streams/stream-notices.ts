import { INSTANCES_EVENT } from '../link/instances';
import { SSE_EVENTS, VIEW_STREAMS } from './transport';

export const QUERY_ROOTS = {
  settings: ['settings'],
  extensionPairings: ['browser-extension', 'pairings'],
} as const;

export const DASHBOARD_NOTICES = [
  { event: VIEW_STREAMS.dashboard.notice, key: QUERY_ROOTS.extensionPairings },
  { event: INSTANCES_EVENT, key: QUERY_ROOTS.settings },
  // A change from another device, or from Visor itself, reaches each open page.
  { event: SSE_EVENTS.settingsChanged, key: QUERY_ROOTS.settings },
] as const;
