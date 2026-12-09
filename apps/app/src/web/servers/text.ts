import type { ServerRange } from '@visor/shared/integrations/beszel';

export const RANGE_LABELS: Record<ServerRange, string> = {
  '1h': '1 hour',
  '12h': '12 hours',
  '24h': '24 hours',
  '1w': '1 week',
  '30d': '30 days',
};

export const RANGE_SPANS: Record<ServerRange, string> = {
  '1h': 'last hour',
  '12h': 'last 12 hours',
  '24h': 'last 24 hours',
  '1w': 'last week',
  '30d': 'last 30 days',
};
