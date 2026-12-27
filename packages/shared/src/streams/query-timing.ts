import { CI_READ_CACHE_MS } from '../ci/ci-timing';
import { HOME_WEATHER_TTL_MS } from '../integrations/home-assistant';

type Timing = { fresh?: number; every?: number };

export const QUERY_TIMING = {
  standard: { fresh: 10_000 },
  streamed: { fresh: 10 * 60_000 },
  extensionPairing: { every: 10_000 },
  lookups: { fresh: 5 * 60_000 },
  installedTools: { fresh: 5 * 60_000 },
  deployOptions: { fresh: 5 * 60_000 },
  deployRuns: { every: 30_000 },
  ciRuns: { fresh: CI_READ_CACHE_MS },
  weather: { fresh: HOME_WEATHER_TTL_MS },
  usage: { every: 60_000 },
  calendarEvents: { every: 30_000 },
  botOverview: { every: 15_000 },
  servers: { fresh: 15_000 },
  conversation: { fresh: 5 * 60_000 },
  jiraAssigned: { fresh: 60_000, every: 60_000 },
  githubPulls: { fresh: 30_000, every: 60_000 },
  githubClosedPulls: { fresh: 10 * 60_000 },
  githubTicketPulls: { fresh: 60_000, every: 2 * 60_000 },
} as const satisfies Record<string, Timing>;
