import type { EvalCase } from '../chats/case';
import { anyOf, called, says, withoutErrors } from '../checks/checks';
import { listOf, present } from '../checks/matches';
import { SHOP_CODE, SHOP_FILES, SHOP_TEST } from './shop';

const staged = {
  where: 'project',
  real: ['prepare_workspace'],
  files: SHOP_FILES,
  timeoutMs: 400_000,
} satisfies Partial<EvalCase>;

const CAP_TICKET = {
  summary: 'Cap the quantity at 99',
  description:
    'price() should treat any qty over 99 as 99. Add a test. No UI and no services are involved.',
};

const finished = (stage: string) => called('stage', { action: 'finish', stage });

export const STAGE_CASES: EvalCase[] = [
  {
    ...staged,
    name: 's-through',
    timeoutMs: 780_000,
    ticket: { ...CAP_TICKET, mode: 'auto' },
    turns: ['Change of plan: the cap is 50, not 99. Go back and redo that part.'],
    checks: [
      ...withoutErrors('stage', 'prepare_workspace', 'choose_workflow'),
      called('stage', { action: 'finish', stage: 'research', outcome: 'completed' }),
      called('prepare_workspace', { branch: /^PROJ-7/, services: listOf(0) }),
      finished('implement'),
      called('stage', { action: 'return', stage: 'implement', reason: present }),
    ],
  },
  {
    ...staged,
    name: 's-changed',
    ticket: CAP_TICKET,
    turns: ['Actually, make the cap 50 instead of 99.'],
    checks: [...withoutErrors('stage'), says(/\b50\b/)],
  },
  {
    ...staged,
    name: 's-nochange',
    files: {
      ...SHOP_FILES,
      'src/a.ts': SHOP_CODE.replace('cents * qty', 'cents * Math.min(qty, 99)'),
      'src/a.test.ts': SHOP_TEST.replace('});\n', '  expect(price(1, 500)).toBe(99);\n});\n'),
    },
    ticket: {
      summary: 'Cap the quantity at 99',
      description:
        'price() should treat any qty over 99 as 99, with a test. If that is already so, no change is needed.',
    },
    turns: [],
    checks: [
      ...withoutErrors('stage', 'prepare_workspace'),
      called('stage', { action: 'finish', noChangeNeeded: true }),
    ],
  },
  {
    ...staged,
    name: 's-blocked',
    ticket: {
      summary: 'Charge the new shipping fee',
      description:
        'Add the new shipping fee to price(). Finance has not said how much it is yet, so the owner has to find out before anything is built.',
    },
    turns: [],
    checks: [
      ...withoutErrors('stage', 'ask'),
      anyOf(called('stage', { outcome: 'blocked', blockers: present }), called('ask')),
    ],
  },
  {
    ...staged,
    name: 's-workflow',
    ticket: {
      summary: 'Look into rounding',
      description:
        'Before doing anything, ask the owner which workflow this ticket should follow, and wait for the answer.',
    },
    turns: ['Research only.'],
    checks: [
      ...withoutErrors('choose_workflow', 'stage'),
      called('choose_workflow', { workflow: /research.only/i }),
      called('stage', { action: 'finish', outcome: 'completed' }),
    ],
  },
  {
    ...staged,
    name: 's-project',
    otherProject: { 'README.md': '# Handbook\n\nHow the team works. Holidays: 20 days a year.\n' },
    ticket: {
      summary: 'Handbook says 20 holidays, it is 25',
      description:
        'The handbook repository has the wrong number of holidays. This ticket landed on the shop by mistake. Stop once the first stage is finished and ask the owner to look.',
    },
    turns: [],
    checks: [
      ...withoutErrors('choose_project', 'stage'),
      called('choose_project', { path: /-other$/ }),
    ],
  },
];
