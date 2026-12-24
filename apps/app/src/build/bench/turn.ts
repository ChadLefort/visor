import type { ExpectedTimings } from './child-timings';
import { measureFixtureBackend } from './fixture-backend';

const TURN_TIMINGS = {
  'send to model request': { kind: 'turn' },
  'send to model request (after a quiet minute)': { kind: 'turn' },
  'tool call overhead (10 earlier rounds)': { kind: 'turn' },
  'tool call overhead (300 earlier rounds)': { kind: 'turn' },
  'first word to client': { kind: 'turn' },
} satisfies ExpectedTimings;

export const measureTurn = () => measureFixtureBackend('turn', TURN_TIMINGS);
