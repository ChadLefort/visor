import { join } from 'node:path';

import type { ToolCall, TranscriptContext } from '@earendil-works/pi-ai';
import { fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { getCurrentSystemPrompt } from '@earendil-works/pi-ai/utils/transcript';
import type { Stage } from '@visor/shared/chats/ticket';
import { parseSkillBlock, skillCommand } from '@visor/shared/skills/skill-block';
import * as z from 'zod/mini';

import { COMMIT_MESSAGE_SYSTEM_PROMPT } from '~/server/git/commit-message';

import { cakeChatReply } from './cake/cake-chat';
import { chamberRunReply } from './chamber-runs';
import { demoCommentReply } from './comments';
import { DEMO_REPO } from './github';
import { livePassReply } from './heavy-chat/live-pass';
import { WATCH_LOGIN_PULL } from './needs/needs-pulls';
import { openTicketWork } from './open-ticket';
import type { OpenedPulls } from './pulls/pull-state';
import { reply, resultsIn, stageIn, textOf } from './replies/replies';
import type { ChatReply, Message } from './replies/replies';
import { sideChatReply } from './side-chats';

type ToolResult = Extract<Message, { role: 'toolResult' }>;

type Step = { say: string; call: (results: ToolResult[]) => ToolCall };

type Report = {
  outcome: 'completed' | 'blocked';
  summary: string;
  blockers?: string[];
  skipStages?: string[];
};

type Subagent = { delayMs: number; steps: Step[]; answer: string };

type FollowUp = { steps: Step[]; answer: string };

type Scenario = {
  key: string;
  summary: string;
  description: string;
  mode: 'manual' | 'auto';
  steps?: Partial<Record<Stage, Step[]>>;
  reports?: Partial<Record<Stage, Report>>;
  subagents?: Record<string, Subagent>;
  followUp?: FollowUp;
};

const quote = (message: Message) => {
  const text = textOf(message);
  const skill = parseSkillBlock(text);

  return (skill ? skillCommand(skill.name, skill.request) : text)
    .replaceAll(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
};

const hasImage = (message: Message) =>
  typeof message.content !== 'string' && message.content.some((block) => block.type === 'image');

const step = (say: string, name: string, args: ToolCall['arguments']): Step => ({
  say,
  call: () => fauxToolCall(name, args),
});

const prepare = (branch: string) =>
  step('Creating the worktree.', 'prepare_workspace', { branch, services: [] });

const todo = (say: string, items: [string, string, 'pending' | 'in_progress' | 'completed'][]) =>
  step(say, 'checklist', {
    items: items.map(([id, subject, status]) => ({ id, subject, status })),
  });

const delegate = (say: string, role: 'investigator' | 'reviewer' | 'implementer', prompt: string) =>
  step(say, 'hand_off', { action: 'subagent', role, prompt, background: false });

const CHAMBER_INVESTIGATION =
  'Find every place the chamber grid width is set and list the breakpoints the site already uses.';

const CHAMBER_IMPLEMENTATION =
  'Check the chamber cards at phone, tablet and desktop widths after the grid change, and tell me what still overflows.';

const CHAMBER_REVIEW =
  'Review the chamber grid change for layout regressions and accessibility issues. Report findings only.';

export const CHAMBER_GRID_FIX = {
  oldText:
    '.chamber-grid {\n  display: flex;\n  gap: var(--gap);\n}\n\n.chamber {\n  width: 340px;',
  newText:
    '.chamber-grid {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));\n  gap: var(--gap);\n}\n\n@media (max-width: 720px) {\n  .chamber-testing {\n    order: -1;\n  }\n}\n\n.chamber {\n  min-width: 0;',
};

const research = (summary: string, extra: Partial<Report> = {}): Report => ({
  outcome: 'completed',
  summary,
  ...extra,
});

const WEB = `https://github.com/${DEMO_REPO}`;

// Linked like a real Publish does, which won't finish without its pull request.
const publishSteps = (pull: number) => [
  step('Opened the pull request.', 'link', {
    kind: 'pull_request',
    target: `${WEB}/pull/${pull}`,
  }),
];

const greetingBannerScenario = (): Scenario => ({
  key: 'TEST-431',
  summary: 'Add a greeting banner to the home page',
  description:
    'Visitors should see a short greeting above the main heading. Keep it accessible and easy to dismiss later.',
  mode: 'auto',
  steps: {
    publish: publishSteps(131),
    implement: [
      prepare('TEST-431-add-greeting-banner'),
      step('Reading the home page.', 'read', { path: 'index.html' }),
      step('Adding the banner component.', 'write', {
        path: 'src/banner.ts',
        content:
          'import { greeting } from \'./greeting\';\n\nexport const banner = (name: string) =>\n  `<p role="status" class="banner">${greeting(name)}</p>`;\n',
      }),
      step('Rendering it on the home page.', 'write', {
        path: 'index.html',
        content:
          '<!doctype html>\n<html lang="en">\n  <head>\n    <title>Test Chambers</title>\n  </head>\n  <body>\n    <main>\n      <p role="status" class="banner">Hello, visitor</p>\n      <h1>Welcome</h1>\n      <a href="/login">Log on</a>\n    </main>\n  </body>\n</html>\n',
      }),
    ],
  },
  reports: {
    research: research(
      [
        '## What the ticket needs',
        '',
        '- A greeting shown **above** the `<h1>` on the home page.',
        '- It reuses `greeting()` from `src/greeting.ts`, so the copy stays in one place.',
        '- It must be announced politely to screen readers.',
        '',
        '## Plan',
        '',
        '1. Add `src/banner.ts` that renders the greeting.',
        '2. Render it in `index.html`.',
        '3. Check the page in the browser.',
        '',
        'No reproduction needed: this is new UI.',
      ].join('\n'),
      { skipStages: ['reproduce'] },
    ),
    review: {
      outcome: 'blocked',
      summary: 'The reviewer found one open question about the banner behaviour.',
      blockers: ['Should the banner be dismissible, or always visible?'],
    },
  },
});

const loginRedirectScenario = (): Scenario => ({
  key: 'TEST-428',
  summary: 'Fix the login redirect loop',
  description:
    'After signing in, users land back on the login page instead of where they started. `redirectAfterLogin` falls back to `/login`.',
  mode: 'auto',
  steps: {
    reproduce: [
      prepare('TEST-428-fix-login-redirect-loop'),
      step('Reading the login redirect helper.', 'read', { path: 'src/login.ts' }),
      step('Writing a test for the missing next fallback.', 'write', {
        path: 'src/login.test.ts',
        content: [
          "import { expect, it } from 'bun:test';",
          '',
          "import { redirectAfterLogin } from './login';",
          '',
          "it('falls back to / when next is missing', () => {",
          "  expect(redirectAfterLogin(null)).toBe('/');",
          '});',
          '',
          "it('keeps an explicit next path', () => {",
          "  expect(redirectAfterLogin('/chambers')).toBe('/chambers');",
          '});',
          '',
        ].join('\n'),
      }),
      step('Running the new test to reproduce the loop.', 'bash', {
        command: 'bun test src/login.test.ts || true',
      }),
    ],
    implement: [
      step('Changing the fallback to `/`.', 'edit', {
        path: 'src/login.ts',
        edits: [{ oldText: "next ?? '/login'", newText: "next ?? '/'" }],
      }),
    ],
    validate: [step('Running the test suite.', 'bash', { command: 'bun test' })],
    review: [step('Reviewing the diff.', 'bash', { command: 'git diff --stat' })],
    publish: publishSteps(128),
  },
  reports: {
    research: research(
      [
        'The loop comes from `src/login.ts`:',
        '',
        '```ts',
        "export const redirectAfterLogin = (next: string | null) => next ?? '/login';",
        '```',
        '',
        'When `next` is missing it sends people back to `/login`. It should fall back to `/`.',
        '',
        'I will reproduce it with a unit test before changing the code.',
      ].join('\n'),
    ),
    reproduce: research('Reproduced: `redirectAfterLogin(null)` returned `/login` instead of `/`.'),
    implement: research('Updated `redirectAfterLogin` in `src/login.ts` to fall back to `/`.'),
    validate: research('All tests pass, including the new login redirect cases.'),
    review: research(
      'Diff is focused and clean. Ready to open the pull request once you approve Publish.',
    ),
    publish: research(`Opened ${WEB}/pull/128.`),
  },
});

const signInCopyScenario = (siteOrigin: string): Scenario => ({
  key: 'TEST-433',
  summary: 'Check the sign-in page copy',
  description: 'The sign-in page should say "Sign in", not "Log on".',
  mode: 'auto',
  steps: {
    publish: publishSteps(133),
    reproduce: [
      prepare('TEST-433-fix-sign-in-copy'),
      step('Opening the sign-in page.', 'screen', { action: 'open', url: `${siteOrigin}/login` }),
      {
        say: 'Reading the page.',
        call: (results) => {
          const last = results.at(-1);

          if (!last) throw new Error('The sign-in page never opened.');

          const opened = z.object({ screen: z.string() }).parse(JSON.parse(textOf(last)));

          return fauxToolCall('screen', { action: 'snapshot', screen: opened.screen });
        },
      },
    ],
  },
  reports: {
    research: research('The copy lives in the login page markup. I will check it in the browser.'),
    reproduce: {
      outcome: 'blocked',
      summary: 'The page heading and button both say "Log on".',
      blockers: ['Should the button say "Sign in" or "Log in"?'],
    },
  },
});

const chamberResearchSteps = (): Step[] => [
  todo('Planning the research.', [
    ['page', 'Read the chamber board markup', 'in_progress'],
    ['styles', 'Find the grid and card styles', 'pending'],
    ['breakpoints', 'Collect existing breakpoints', 'pending'],
    ['plan', 'Write the implementation plan', 'pending'],
  ]),
  step('Reading the chamber board.', 'read', { path: 'chambers.html' }),
  step('Reading the site styles.', 'read', { path: 'styles/site.css' }),
  step('Looking at the phone mockup from design.', 'read', {
    path: 'designs/chambers-mobile.png',
  }),
  todo('The grid is a fixed-width flex row.', [
    ['page', 'Read the chamber board markup', 'completed'],
    ['styles', 'Find the grid and card styles', 'completed'],
    ['breakpoints', 'Collect existing breakpoints', 'in_progress'],
    ['plan', 'Write the implementation plan', 'pending'],
  ]),
  delegate(
    'Asking an investigator to sweep the breakpoints while I check the tests.',
    'investigator',
    CHAMBER_INVESTIGATION,
  ),
  step('Checking the existing tests.', 'bash', { command: 'ls src && cat src/chambers.ts' }),
  todo('Research is done.', [
    ['page', 'Read the chamber board markup', 'completed'],
    ['styles', 'Find the grid and card styles', 'completed'],
    ['breakpoints', 'Collect existing breakpoints', 'completed'],
    ['plan', 'Write the implementation plan', 'completed'],
  ]),
];

const chamberImplementSteps = (): Step[] => [
  prepare('TEST-436-chamber-board-on-phones'),
  todo('Starting the change.', [
    ['grid', 'Switch the chamber grid to CSS grid', 'in_progress'],
    ['order', 'Keep chambers in test first on phones', 'pending'],
    ['check', 'Check widths with a subagent', 'pending'],
  ]),
  step('Making the grid responsive.', 'edit', {
    path: 'styles/site.css',
    edits: [CHAMBER_GRID_FIX],
  }),
  todo('Grid and order are done.', [
    ['grid', 'Switch the chamber grid to CSS grid', 'completed'],
    ['order', 'Keep chambers in test first on phones', 'completed'],
    ['check', 'Check widths with a subagent', 'in_progress'],
  ]),
  delegate(
    'Handing the width check to a helper. You can open it and steer while it works.',
    'implementer',
    CHAMBER_IMPLEMENTATION,
  ),
  todo('Everything is checked.', [
    ['grid', 'Switch the chamber grid to CSS grid', 'completed'],
    ['order', 'Keep chambers in test first on phones', 'completed'],
    ['check', 'Check widths with a subagent', 'completed'],
  ]),
];

const chamberResearchReport = (): Report =>
  research(
    [
      '## Findings',
      '',
      '- `.chamber-grid` is `display: flex` with four fixed `340px` cards, so the row is **1,360px** wide before gaps.',
      '- The only existing breakpoint is `960px`, and it only changes `main` padding.',
      '- The investigator found no other width rules for chambers.',
      '',
      '## Plan',
      '',
      '1. Switch `.chamber-grid` to `grid` with `repeat(auto-fit, minmax(240px, 1fr))`.',
      '2. Drop the fixed card width so cards can shrink.',
      '3. Below `720px`, give `.chamber-testing` `order: -1` so chambers in test come first.',
      '4. Check 320px, 768px and 1600px in the browser.',
      '',
      '| Width | Today | After |',
      '| ----- | ----- | ----- |',
      '| 320px | Overflows by 1,144px | One column |',
      '| 768px | Overflows by 696px | Two columns |',
      '| 1600px | Fits | Four columns |',
    ].join('\n'),
    { skipStages: ['reproduce'] },
  );

const chamberSubagents = (): Record<string, Subagent> => ({
  [CHAMBER_INVESTIGATION]: {
    delayMs: 1200,
    steps: [
      step('Searching the styles.', 'bash', {
        command: 'grep -rn -e width -e @media styles chambers.html',
      }),
      step('Reading the page markup.', 'read', { path: 'chambers.html' }),
    ],
    answer: [
      'Two width rules matter:',
      '',
      '- `styles/site.css`: `.chamber { width: 340px }`',
      '- `styles/site.css`: `main { max-width: 1480px }`',
      '',
      'The only breakpoint is `@media (max-width: 960px)`. Nothing else sets chamber widths.',
    ].join('\n'),
  },
  [CHAMBER_IMPLEMENTATION]: {
    delayMs: 6000,
    steps: [
      step('Reading the updated styles.', 'read', { path: 'styles/site.css' }),
      step('Looking for fixed widths.', 'bash', { command: "grep -n 'px' styles/site.css" }),
      step('Reading the page markup.', 'read', { path: 'chambers.html' }),
      step('Checking the card content lengths.', 'bash', {
        command: 'grep -c article chambers.html',
      }),
      step('Running the tests.', 'bash', { command: 'bun test 2>&1 | tail -3' }),
    ],
    answer:
      'Nothing overflows at 320px, 768px or 1600px now. The chamber in test moves first below 720px. Chamber 09’s note wraps at 320px but stays readable.',
  },
  [CHAMBER_REVIEW]: {
    delayMs: 1500,
    steps: [step('Reading the diff.', 'bash', { command: 'git diff' })],
    answer:
      'No blocking findings. Optional: `order: -1` changes visual order only, so screen readers still hear Chamber 01 first. That matches the page order and is fine.',
  },
});

const chamberBoardScenario = (): Scenario => ({
  key: 'TEST-436',
  summary: 'Make the chamber board readable on phones',
  description: [
    'The chamber cards on /chambers overflow on phones. Stack them below 720px with chambers in test first.',
    '',
    '## Acceptance criteria',
    '',
    '- Cards stack in one column below 720px and sit in a row above it.',
    '- Chambers **in test** stay visually first on phones.',
    '- No horizontal scrolling at 320px.',
    '',
    '## Notes',
    '',
    'Design wants the existing card style and status colors kept. See `styles/site.css`.',
  ].join('\n'),
  mode: 'manual',
  steps: {
    publish: publishSteps(135),
    research: chamberResearchSteps(),
    implement: chamberImplementSteps(),
    validate: [step('Running the tests.', 'bash', { command: 'bun test 2>&1 | tail -5' })],
    review: [delegate('Getting an independent review.', 'reviewer', CHAMBER_REVIEW)],
  },
  reports: {
    research: chamberResearchReport(),
  },
  subagents: chamberSubagents(),
});

const readyCountScenario = (): Scenario => ({
  key: 'TEST-429',
  summary: 'Show how many chambers are ready',
  description: 'The chamber board only counts the chambers in test.',
  mode: 'auto',
  steps: {
    implement: [
      prepare('TEST-429-show-ready-chambers'),
      step('Adding the count.', 'edit', {
        path: 'chambers.html',
        edits: [{ oldText: '6 chambers · 1 in test', newText: '6 chambers · 3 ready · 1 in test' }],
      }),
    ],
    publish: publishSteps(132),
  },
  reports: {
    research: research('A one-line copy change. No reproduction needed.', {
      skipStages: ['reproduce'],
    }),
    publish: research(`Opened ${WEB}/pull/132.`),
  },
});

const watchedLoginScenario = (): Scenario => {
  const scenario = loginRedirectScenario();

  return {
    ...scenario,
    steps: {
      ...scenario.steps,
      babysit: [step('Watching its checks.', 'bash', { command: WATCH_LOGIN_PULL })],
    },
  };
};

type ScenarioOptions = {
  openTicket?: boolean;
  needsStory?: boolean;
  openedPulls?: OpenedPulls;
};

export const demoScenarios = (
  siteOrigin: string,
  { openTicket = false, needsStory = false, openedPulls = new Map() }: ScenarioOptions = {},
): Scenario[] => [
  needsStory ? watchedLoginScenario() : loginRedirectScenario(),
  greetingBannerScenario(),
  signInCopyScenario(siteOrigin),
  openTicket
    ? { ...chamberBoardScenario(), ...openTicketWork(siteOrigin, openedPulls) }
    : chamberBoardScenario(),
  readyCountScenario(),
];

const DEFAULT_STEPS: Partial<Record<Stage, (key: string) => Step[]>> = {
  research: () => [step('Reading the repository.', 'read', { path: 'README.md' })],
  reproduce: (key) => [prepare(key)],
  implement: (key) => [
    prepare(key),
    step('Making the change.', 'write', {
      path: `notes/${key}.md`,
      content: `# ${key}\n\nWhat changed and how to check it.\n`,
    }),
  ],
  validate: () => [step('Running the checks.', 'bash', { command: 'git status --short' })],
};

const LOCAL_TASK_STEPS: Step[] = [
  todo('Planning the task.', [
    ['read', 'Read the task', 'completed'],
    ['look', 'Look through the notes', 'in_progress'],
    ['draft', 'Draft the answer', 'pending'],
  ]),
  step('Looking through the notes.', 'bash', { command: 'ls' }),
  todo('Drafting now.', [
    ['read', 'Read the task', 'completed'],
    ['look', 'Look through the notes', 'completed'],
    ['draft', 'Draft the answer', 'completed'],
  ]),
];

const localDraft = (messages: Message[]) => {
  const description =
    /### Description\n\n([\s\S]*?)\n\nThis task/.exec(
      messages[0] ? textOf(messages[0]) : '',
    )?.[1] ?? '';

  return [
    'Here is a first draft.',
    '',
    ...description
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => `- ${line.replace(/^[-#*\s[\]x]+/, '')}`),
    '',
    'Tell me what to change.',
  ].join('\n');
};

const CHAT_PR = `${WEB}/pull/137`;

const ticketChatSteps = (key: string, summary: string): Step[] => [
  todo('Taking a look.', [
    ['read', 'Read the redirect code', 'in_progress'],
    ['fix', 'Fix the fallback', 'pending'],
    ['pr', 'Open a pull request', 'pending'],
  ]),
  step('Reading the login code.', 'read', { path: 'src/login.ts' }),
  step(`This is ${key}, so I am linking it.`, 'link', {
    kind: 'ticket',
    target: key,
    title: summary,
  }),
  step('The fallback should be the home page.', 'edit', {
    path: 'src/login.ts',
    edits: [{ oldText: "next ?? '/login'", newText: "next ?? '/'" }],
  }),
  step('Checking the change.', 'bash', { command: 'git diff' }),
  step('Opened the pull request. Linking it so you can see the checks.', 'link', {
    kind: 'pull_request',
    target: CHAT_PR,
  }),
  step('Here is the redirect flow after the fix.', 'create_artifact', {
    title: 'Login redirect flow',
    kind: 'mermaid',
    content:
      'flowchart LR\n  A[Sign in] --> B{next set?}\n  B -- yes --> C[Go to next]\n  B -- no --> D[Go home]',
  }),
  todo('All done.', [
    ['read', 'Read the redirect code', 'completed'],
    ['fix', 'Fix the fallback', 'completed'],
    ['pr', 'Open a pull request', 'completed'],
  ]),
];

// "Take your time" keeps a chat busy for a minute, to show the working indicator and Stop.
const SLOW_CHAT = /take your time/i;

const slowChatSteps: Step[] = [
  step('Listing the site files with a script first.', 'codemode', {
    code: "const { output } = await tools.bash({ command: 'ls' });\nconsole.log(output.trim().split('\\n').length + ' files');",
  }),
  step('Reading the page first.', 'read', { path: 'chambers.html' }),
  step('Looking through the rest of the site. This takes a minute.', 'bash', {
    command: 'sleep 60 && echo done',
  }),
];

// "Explain it at length" gets a fixed reply of about 5 KB, which streams for a few seconds at the
// demo's steady token rate. `bun run bench` measures what streaming an answer that size costs.
const LONG_REPLY = /explain it at length/i;

const LONGER_REPLY = /explain every chamber/i;

const PARAGRAPHS_REPLY = /in long paragraphs/i;

// About 40 KB over 20 seconds, for as long as a bench step takes.
const NOISY_TESTS = /run the noisy tests/i;

const NOISY_COMMAND =
  'for i in $(seq 400); do echo "pass  chamber $i keeps its lamp in step with the board, as it did in every run before this one"; sleep 0.05; done';

const BRIEFING = /morning briefing/i;

const briefing = (repository: string) =>
  [
    '## ☕ Home',
    '',
    '- The chamber lights are on in 09.',
    '- No coffee yet today. The last pot was brewed Friday evening, and someone left the machine on.',
    '',
    '## ☀️ Weather',
    '',
    '- Sunny and 60°F, with 91% humidity and a light 7 mph wind.',
    '- Radar shows no rain in the last 12 hours and none expected in the next 6, so the test track stays dry.',
    '',
    `![Chamber board on a phone](${join(repository, 'designs/chambers-mobile.png')})`,
    '',
    '## 📅 Today',
    '',
    '1. Review the chamber layout before lunch.',
    '2. Approve the sign-in copy once it reads right.',
    '   It only needs the button label settled.',
    '',
    '- [x] Calibrated the portal surfaces',
    '- [ ] Restock the cake',
  ].join('\n');

const chamberSteps = (count: number) =>
  Array.from(
    { length: count },
    (_, index) =>
      `### Step ${index + 1}\n\nThe chamber card wraps its note under the chamber name below 720px, so each column keeps the same height. The status filter stays above the cards, chambers in test move first on phones, and chamber 09 keeps its red border so it never blends in with the cards that are ready.`,
  ).join('\n\n');

const LAMP_NOTE =
  'The lamps in `chamber 09` follow the board, so a card that turns red dims the room and [the log](https://example.com/chambers/9) says when. Nobody has to press anything, and the cube keeps its own light on through the night. ';

const longParagraphs = () =>
  [
    'Short answer — the board decides, and the lamps follow.',
    ...[3, 4, 5].map((notes) => LAMP_NOTE.repeat(notes).trim()),
    Array.from(
      { length: 20 },
      (_, index) => `- Chamber ${index + 1} **waits** for the lamp above its door to turn green.`,
    ).join('\n'),
    `\`\`\`ts\n${Array.from({ length: 300 }, (_, index) => `light(${index});`).join('\n')}\n\`\`\``,
  ].join('\n\n');

const CHANGELOG = /changelog/i;

const changelogSteps: Step[] = [
  step('One question first.', 'ask', {
    question: 'How should I group the changelog entries?',
    options: [
      { label: 'By area', description: 'Checkout, Account, Pricing and so on' },
      { label: 'By impact', description: 'Biggest changes first' },
      { label: 'One flat list' },
    ],
  }),
];

const changelogDraft = (grouping: string) =>
  [
    `Here is a first draft, going with "${grouping.replaceAll(/\s+/g, ' ').slice(0, 80)}":`,
    '',
    '### This week',
    '',
    '- **Saved carts**: shoppers find carts they saved on their account page.',
    '- **Checkout**: pressing Pay twice no longer charges twice.',
    '- **Chambers**: the chamber board fits on phones.',
    '',
    'Want it shorter?',
  ].join('\n');

const chatReply = (scenarios: Scenario[], repository: string, messages: Message[]) => {
  const owners = messages.filter((message) => message.role === 'user').map(textOf);
  const key = owners.map((text) => /\bTEST-\d+\b/.exec(text)?.[0]).find(Boolean);
  const scenario = scenarios.find((item) => item.key === key);

  const results = messages.filter(
    (message): message is ToolResult => message.role === 'toolResult',
  );

  // A prompt section that changed mid-chat, like the seeded memory, lands after the owner's message.
  const last = messages.findLast((message) => message.role !== 'system');

  if (last?.role === 'user' && LONG_REPLY.test(textOf(last))) return reply(chamberSteps(17));

  if (last?.role === 'user' && LONGER_REPLY.test(textOf(last))) return reply(chamberSteps(68));

  if (last?.role === 'user' && PARAGRAPHS_REPLY.test(textOf(last))) return reply(longParagraphs());

  if (last?.role === 'user' && NOISY_TESTS.test(textOf(last))) {
    return reply('Running them now.', fauxToolCall('bash', { command: NOISY_COMMAND }));
  }

  if (last?.role === 'user' && BRIEFING.test(textOf(last))) return reply(briefing(repository));

  const slow = owners.some((text) => SLOW_CHAT.test(text));
  const changelog = owners.some((text) => CHANGELOG.test(text));
  let steps: Step[] = [];

  if (scenario) steps = ticketChatSteps(scenario.key, scenario.summary);
  else if (slow) steps = slowChatSteps;
  else if (changelog) steps = changelogSteps;

  if (changelog && !scenario && owners.length === 2 && last?.role === 'user') {
    return reply(
      changelogDraft(textOf(last)),
      fauxToolCall('ask', {
        waiting: false,
        options: [
          { label: 'Make it shorter' },
          { label: 'Add a Fixes section' },
          { label: 'Looks good, ship it' },
        ],
      }),
    );
  }

  const answered = messages.some((message) => message.role === 'assistant');

  if (answered && results.length >= steps.length && last?.role === 'user') {
    return reply(`Noted: "${quote(last)}".`);
  }

  const next = steps[results.length];

  if (next) return reply(next.say, next.call(results));

  if (slow && !scenario) return reply('Done looking. Nothing on the chamber board needs a change.');

  return reply(
    scenario
      ? [
          `Fixed: \`redirectAfterLogin\` now falls back to \`/\`. The pull request is ${CHAT_PR}, linked to ${scenario.key} so its checks and diff show up here.`,
          '',
          '```ts',
          "export const redirectAfterLogin = (next: string | null) => next ?? '/';",
          '```',
          '',
          '| Signed in from | Before | After |',
          '| -------------- | ------ | ----- |',
          '| `/chambers` | `/chambers` | `/chambers` |',
          '| No `next` | `/login` | `/` |',
        ].join('\n')
      : [
          'Here is a first draft:',
          '',
          '### This week',
          '',
          '- **Saved carts**: shoppers find carts they saved on their account page.',
          '- **Checkout**: pressing Pay twice no longer charges twice.',
          '- **Chambers**: the chamber board fits on phones.',
          '',
          'Want it shorter, or grouped by area?',
        ].join('\n'),
  );
};

const report = (stage: string, result: Report) =>
  reply(
    result.summary.split('\n')[0] ?? '',
    fauxToolCall('stage', { action: 'finish', stage, ...result }),
  );

const lastReport = (messages: Message[]) =>
  messages
    .flatMap((message) => (message.role === 'assistant' ? message.content : []))
    .filter((block): block is ToolCall => block.type === 'toolCall' && block.name === 'stage')
    .at(-1)?.arguments.outcome;

const subagentReply = async (subagent: Subagent, assignment: string, messages: Message[]) => {
  await Bun.sleep(subagent.delayMs);

  const last = messages.at(-1);

  const results = messages.filter(
    (message): message is ToolResult => message.role === 'toolResult',
  );

  const next = subagent.steps[results.length];

  // A user message after the assignment is the owner steering this subagent.
  const steer =
    last?.role === 'user' && !textOf(last).includes(assignment) ? `Got it: "${quote(last)}". ` : '';

  if (next) return reply(`${steer}${next.say}`, next.call(results));

  return reply(`${steer}${subagent.answer}`);
};

const followUpReply = (stage: string, last: Message, since: Message[]) => {
  const quoted = quote(last);

  if (lastReport(since) === 'completed') {
    return reply(
      hasImage(last)
        ? 'Got the mockup. It matches `designs/chambers-mobile.png`, which I already planned around: one column below 720px with chambers in test first. Approve the stage when you are ready.'
        : `Noted: "${quoted}". Approve the stage when you are ready.`,
    );
  }

  return report(stage, {
    outcome: 'completed',
    summary: `Thanks. I went with your note: "${quoted}"`,
  });
};

// Asked while a stage is still at work, it is done in between and the stage goes on.
const askedDuring = ({ steps, answer }: FollowUp, since: Message[]) => {
  const asked = since.findLastIndex((message) => message.role === 'user');

  if (asked < 0) return;

  const done = since.slice(asked).filter((message) => message.role === 'toolResult').length;

  const afterwards = since
    .slice(0, asked)
    .some((message) => message.role === 'toolResult' && message.toolName === 'stage');

  return { next: steps[done], done: Math.min(done, steps.length), answer, afterwards };
};

const stageReply = async (
  scenarios: Scenario[],
  messages: Message[],
  start: number,
  signal?: AbortSignal,
) => {
  const last = messages.at(-1);
  const stage = (start >= 0 && stageIn(messages[start])) || 'research';
  const key = /\bTEST-\d+\b/.exec(messages.map(textOf).join('\n'))?.[0] ?? '';
  const scenario = scenarios.find((item) => item.key === key);
  const since = messages.slice(start + 1);
  const results = since.filter((message): message is ToolResult => message.role === 'toolResult');

  const run = await chamberRunReply(
    messages[0] ? textOf(messages[0]) : '',
    stage,
    results.length,
    signal,
  );

  if (run) return run;

  const followUp = scenario?.followUp && askedDuring(scenario.followUp, since);

  if (followUp?.next) return reply(followUp.next.say, followUp.next.call(results));

  if (followUp?.afterwards) return reply(followUp.answer);

  if (!followUp && last?.role === 'user' && start < messages.length - 1) {
    return followUpReply(stage, last, since);
  }

  const failed = results.find((result) => result.isError);

  if (failed) {
    return report(stage, {
      outcome: 'blocked',
      summary: `A tool failed during ${stage}.`,
      blockers: [textOf(failed).slice(0, 500)],
    });
  }

  const steps = key
    ? (scenario?.steps?.[stage] ?? DEFAULT_STEPS[stage]?.(key) ?? [])
    : LOCAL_TASK_STEPS;

  const next = steps[results.length - (followUp?.done ?? 0)];

  if (next) return reply(next.say, next.call(results));

  return report(
    stage,
    scenario?.reports?.[stage] ?? {
      outcome: 'completed',
      summary: key ? `Finished ${stage} for ${key}.` : localDraft(messages),
    },
  );
};

const demoCommitMessage = (prompt: string) => {
  if (prompt.includes('styles/site.css')) return 'Make chamber grid responsive on phones';

  if (prompt.includes('src/banner.ts')) return 'Add accessible greeting banner to home page';

  if (prompt.includes('src/login.ts')) return 'Fall back to home page after login';

  const file = /^ ([^\s|]+)\s+\|/m.exec(prompt)?.[1];

  return file ? `Update ${file}` : 'Update staged changes';
};

export const createDemoResponder =
  (scenarios: Scenario[], repository: string, stories: ChatReply[] = []) =>
  (transcript: TranscriptContext, options?: { signal?: AbortSignal }) => {
    // What was said, without the prompt and tool updates the runtime puts between messages. One can
    // follow the owner's message, like the section a todo linked to the conversation adds.
    const messages = transcript.messages.filter((message) => message.role !== 'system');
    const last = messages.at(-1);

    const prompt = getCurrentSystemPrompt(transcript.messages);

    if (prompt === COMMIT_MESSAGE_SYSTEM_PROMPT) {
      return reply(demoCommitMessage(last ? textOf(last) : ''));
    }

    const assigned = messages.filter((message) => message.role === 'user').map(textOf);
    const results = resultsIn(messages);

    for (const story of [...stories, cakeChatReply]) {
      const told = story({ owner: assigned, messages, results, prompt });

      if (told) return told;
    }

    const asked = messages.findLastIndex((message) => message.role === 'user');

    const pass = livePassReply(
      assigned,
      messages.slice(asked + 1).filter((message) => message.role === 'assistant').length,
    );

    if (pass) return pass;

    const commented = demoCommentReply(last, last ? textOf(last) : '');

    if (commented) return commented;

    const subagent = scenarios
      .flatMap((item) => Object.entries(item.subagents ?? {}))
      .find(([assignment]) => assigned.some((text) => text.includes(assignment)));

    if (subagent) return subagentReply(subagent[1], subagent[0], messages);

    if (last?.role === 'toolResult' && last.toolName === 'stage' && !stageIn(last)) {
      return reply(
        last.isError ? `I could not report the stage: ${textOf(last)}` : 'Waiting for you.',
      );
    }

    const start = messages.findLastIndex((message) => stageIn(message));

    if (start === -1) {
      return (
        sideChatReply(assigned[0] ?? '', results, assigned.length) ??
        chatReply(scenarios, repository, messages)
      );
    }

    return stageReply(scenarios, messages, start, options?.signal);
  };
