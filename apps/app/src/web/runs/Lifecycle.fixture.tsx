import { type Stage, type Ticket } from '@visor/shared/types';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow-config';
import { createRoot } from 'react-dom/client';

import { generalTicket } from '@/web/local-tasks/test-fixtures';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { Lifecycle } from './Lifecycle';

const result = (stage: Stage, outcome: 'completed' | 'skipped') => ({
  stage,
  outcome,
  summary: `${stage} ${outcome}`,
  recordedAt: '2026-11-01T00:00:00.000Z',
});

const params = new URLSearchParams(location.search);

const DEFAULT_STAGES = DEFAULT_WORKFLOW.stages.map(({ id, name }) => ({ id, name }));
const IDS = DEFAULT_STAGES.map((each) => each.id);

const ticketAt = (stage: Stage, skipped: Stage[]): Ticket => ({
  ...generalTicket,
  kind: 'coding',
  source: 'jira',
  key: 'TEST-436',
  summary: 'Make the chamber board readable on phones',
  stage,
  stages: DEFAULT_STAGES,
  // The other status with a long badge, "Waiting for you".
  status: params.get('status') === 'waiting' ? 'waiting' : 'approval',
  results: IDS.slice(0, IDS.indexOf(stage)).map((done) =>
    result(done, skipped.includes(done) ? 'skipped' : 'completed'),
  ),
});

/**
 * Waiting for approval at Implement after Reproduce was skipped, or with `?at=babysit` at the last
 * stage right after Publish was skipped: two badges side by side either way.
 */
const ticket =
  params.get('at') === 'babysit'
    ? ticketAt('babysit', ['reproduce', 'publish'])
    : ticketAt('implement', ['reproduce']);

// A stand-in for the open navigation sidebar, `?sidebar=` pixels wide, beside the run's card.
const sidebar = Number(params.get('sidebar') ?? 320);

const element = document.getElementById('root');

if (element)
  createRoot(element).render(
    <div style={{ display: 'flex', minHeight: '100vh' }}>
      <aside aria-label="Sidebar" style={{ flex: `0 0 ${sidebar}px` }} />
      <main style={{ flex: 1, minWidth: 0, padding: 20 }}>
        <Lifecycle ticket={ticket} />
      </main>
    </div>,
  );
