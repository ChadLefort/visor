import type { Need } from '@visor/shared/needs-you/listed-needs';
import { isRemote } from '@visor/shared/needs-you/listed-needs';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import type { Needs } from '@visor/shared/needs-you/needs-you-rows';
import type { RemoteItem } from '@visor/shared/needs-you/priority';

export const TOWER = { url: 'https://tower.example.test', name: 'Tower' };

export const linkedChat: RemoteItem = {
  key: 'chat-9',
  kind: 'chat',
  summary: 'Run the audit',
  status: 'waiting',
  question: 'Which folder?',
  updatedAt: '2026-12-01T10:00:00.000Z',
  instance: TOWER,
};

export const dueTodo: NeedsYouItem = {
  id: 'todo:due',
  kind: 'todo',
  state: 'due',
  label: 'Todo',
  title: 'Send the invoice',
  action: 'Due today',
  reason: 'Todo',
  detail: 'Today',
  target: { kind: 'todo', id: 'todo-11111111-1111-4111-8111-111111111111' },
  pulls: [],
};

export const mergeNeed = (number: number): NeedsYouItem => ({
  id: `pull:shop#${number}:ready-to-merge`,
  kind: 'pull',
  state: 'ready-to-merge',
  label: `shop#${number}`,
  title: `Change ${number}`,
  action: 'Merge PR',
  reason: `shop#${number} approved and passing`,
  target: { kind: 'pull', repository: 'work/shop', number },
  pulls: [`work/shop#${number}`],
});

const sourceOf = (need: Need): Needs['rows'][number]['source'] => {
  if (need.kind === 'need') return { kind: 'need', need: need.need };

  return isRemote(need.item)
    ? { kind: 'linked', item: need.item }
    : { kind: 'item', item: need.item };
};

export const needsFixture = (needs: readonly Need[]): Needs => ({
  rows: needs.map((need) => ({
    id: need.id,
    kind: 'other',
    title: '',
    detail: '',
    actions: [],
    source: sourceOf(need),
  })),
  dismissed: [],
  loading: false,
  revision: '1',
});
