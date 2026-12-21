import { INSTANCES_EVENT } from '../link/instances';
import { VIEW_STREAMS } from './transport';

export const QUERY_ROOTS = {
  settings: ['settings'],
  extensionPairings: ['browser-extension', 'pairings'],
} as const;

export const DASHBOARD_NOTICES = [
  { event: VIEW_STREAMS.dashboard.notice, key: QUERY_ROOTS.extensionPairings },
  { event: INSTANCES_EVENT, key: QUERY_ROOTS.settings },
] as const;
