import { BUSY_CHATS } from './busy-chats/busy-chats';
import { CHAMBER_SPLIT } from './chamber-runs';
import { DEMO_REPO } from './github';
import { INLINE_USAGE } from './inline-usage';
import { callTool, reply } from './replies/replies';
import type { Call } from './replies/replies';
import { USAGE_TAKES } from './usage-takes';

type SideChat = {
  first: RegExp;
  calls?: Call[];
  answer: string;
  replies?: string[];
  followUpCalls?: Call[];
  followUp?: string;
};

const PULL = `https://github.com/${DEMO_REPO}/pull/124`;
const FILES = `/github/${DEMO_REPO}/pull/124?tab=files&file=`;

const take = (letter: string, title: string, note: string, body: string, pick = false) => `
<section class="take${pick ? ' pick' : ''}"><header><b>${letter}</b><h2>${title}</h2>${pick ? '<em>Visor’s pick</em>' : ''}</header><p>${note}</p><div class="phone">${body}</div></section>`;

const chamber = (number: string, state: string, note: string, tone = 'ready') =>
  `<div class="chamber ${tone}"><strong><small>Chamber</small>${number}</strong><span>${state}</span><p>${note}</p></div>`;

const IN_TEST = chamber('04', 'In test', 'Subject: Chell, 12 min in', 'testing');
const READY = chamber('01', 'Ready', 'Floor panels calibrated');
const CLEANING = chamber('07', 'Being cleaned', 'Back in 20 min', 'cleaning');
const MISSING = chamber('09', 'Cake missing', 'Closed until it’s found', 'missing');

const TAKES = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
body{margin:0;padding:24px 28px;background:#1d2128;color:#e6e9ef;font:14px/1.45 system-ui,sans-serif}
small{color:#4ec9b0;font-weight:600}h1{margin:4px 0 2px;font-size:26px}body>p{margin:0 0 18px;color:#9aa3b2}
main{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.take{padding:16px;border:1px solid #333a46;border-radius:12px;background:#232832}.take.pick{border-color:#4ec9b0;box-shadow:0 0 24px #4ec9b033}
.take header{display:flex;gap:10px;align-items:center}.take b{display:grid;place-items:center;width:24px;height:24px;border-radius:6px;background:#333a46}.pick b{background:#4ec9b0;color:#14171c}
.take h2{margin:0;font-size:16px;flex:1}.take em{font-style:normal;font-size:11px;font-weight:700;padding:2px 8px;border-radius:99px;background:#4ec9b0;color:#14171c}
.take p{margin:6px 0 12px;color:#9aa3b2}
.phone{height:330px;overflow:hidden;padding:12px;border:1px solid #333a46;border-radius:20px;background:#0b0e12;display:flex;flex-direction:column;gap:8px}
.chamber{--tone:#56d794;position:relative;flex:none;display:grid;align-content:end;height:98px;padding:10px 12px;overflow:hidden;border:1px solid #252d37;border-radius:12px;background:linear-gradient(to top,#12171d 30%,#12171d00),radial-gradient(circle at 82% 34%,color-mix(in srgb,var(--tone) 55%,#12171d) 0 13%,color-mix(in srgb,var(--tone) 16%,#232c36) 14% 26%,#1a212a 27%)}
.testing{--tone:#37b0ff;border-color:#37b0ff}.cleaning{--tone:#4fd3e0}.missing{--tone:#ff5d5d;border-color:#ff5d5d}
.chamber strong{position:absolute;top:9px;left:12px;font:700 28px/.9 'DIN Alternate','DIN Condensed',system-ui,sans-serif}.chamber small{display:block;margin-bottom:3px;color:#9ba8b6;font-size:8px;letter-spacing:.12em;text-transform:uppercase}
.chamber span{color:var(--tone);font-size:13px;font-weight:700}.take .chamber p{margin:0;font-size:11px;color:#9ba8b6}
.row{display:flex;gap:8px;overflow:hidden}.row .chamber{width:82%;height:230px}.dots{margin-top:8px;text-align:center;color:#9aa3b2;letter-spacing:4px}
.list{display:grid;gap:8px}.list .chamber{height:46px;align-content:center;background:#12171d}.list .chamber strong{top:10px}.list .chamber small,.list .chamber p{display:none}.list .chamber span{justify-self:end}
</style><title>Chamber cards: three takes</title></head><body><small>Chamber board · phones</small><h1>Chamber cards: three takes</h1><p>The same chambers at 390px wide.</p><main>${take(
  'A',
  'Stacked',
  'One column, chambers in test first. Nothing to discover.',
  IN_TEST + READY + CLEANING + MISSING,
  true,
)}${take(
  'B',
  'Swipe',
  'One card at a time, swipe for the rest.',
  `<div class="row">${IN_TEST}${READY}</div><div class="dots">● ○ ○ ○</div>`,
)}${take(
  'C',
  'Compact list',
  'Chambers as rows; tap one for its details.',
  `<div class="list">${IN_TEST}${READY}${CLEANING}${MISSING}</div>`,
)}</main></body></html>`;

const SIDE_CHATS: SideChat[] = [
  CHAMBER_SPLIT,
  ...BUSY_CHATS,
  {
    first: /^how do other status boards stack on phones/i,
    answer: [
      'Most stack the cards in one column and lead with what’s active, the way TEST-436 does.',
      '',
      'Many also pin a **status filter** above them so it stays in reach. None of them track cake, so keep chamber 09’s card.',
    ].join('\n'),
  },
  {
    first: /^Guided review of #124/,
    answer: [
      'Three spots worth your eyes, most important first:',
      '',
      `1. [src/cart/saved.ts:3-6](${FILES}src/cart/saved.ts): \`savedCarts\` is async now. Every caller has to \`await\` it, or the account page renders a pending promise. Check the two callers in checkout.`,
      `2. [src/cart/saved.ts:6](${FILES}src/cart/saved.ts): expired items are filtered here, so the badge count and this list can disagree for a day. Worth a test.`,
      `3. [src/account/AccountPage.tsx:13](${FILES}src/account/AccountPage.tsx): \`<SavedCarts />\` has no empty state yet.`,
      '',
      'The rest is mechanical; nothing else to check.',
    ].join('\n'),
  },
  {
    first: /^Why does chamber 09 return undefined here/,
    answer: [
      'Chamber 09 is decommissioned pending the cake investigation, so there’s no status to show. `undefined` tells the board to show **Under review**.',
      '',
      "If you want that in the type, return `{ status: 'review' }` and let the card render it.",
    ].join('\n'),
  },
  {
    first: /^Pick up TEST-412/,
    calls: [
      {
        say: 'It already has a pull request. Linking it so its checks show up here.',
        name: 'link',
        args: { kind: 'pull_request', target: PULL },
      },
    ],
    answer: [
      'On it. **TEST-412** is in review as **test-chambers#124**, approved by Doug with checks green.',
      '',
      'Cave asked whether `savedCarts` could read from the cart cache. It can: I’ll switch it to the cached `readCart`, push, and answer him on the PR once checks pass.',
    ].join('\n'),
  },
  {
    first: /^Give me three takes on the chamber cards/i,
    calls: [
      {
        say: 'Mocking up three takes.',
        name: 'create_artifact',
        args: { title: 'Chamber cards: three takes', kind: 'html', content: TAKES },
      },
    ],
    answer: [
      'Three takes on the chamber cards at phone width: **Chamber cards: three takes**.',
      '',
      '- **A, stacked**: one column with chambers in test first. My pick.',
      '- **B, swipe**: one card at a time; the other chambers are easy to miss.',
      '- **C, compact list**: the shortest page, but each chamber’s note hides behind a tap.',
    ].join('\n'),
    followUpCalls: [
      {
        say: 'Giving that card the full width.',
        name: 'edit',
        args: {
          path: 'styles/site.css',
          edits: [
            {
              oldText: '.chamber-testing {\n  border-color: var(--brand);\n}',
              newText:
                '.chamber-testing {\n  order: -1;\n  grid-column: 1 / -1;\n  border-color: var(--brand);\n}',
            },
          ],
        },
      },
    ],
    followUp: 'Done. Chamber 04 takes the full width now.',
  },
  {
    first: /^How should the chamber board look on phones/,
    answer: [
      'I’d stack the cards in one column below 720px, with chambers in test first. The status colors stay as they are.',
      '',
      '- **Below 720px**: one column, each card at full width.',
      '- **From 720px**: the grid as it is today.',
      '- **At 320px**: chamber 09’s note wraps, and everything still fits.',
    ].join('\n'),
    followUp:
      'Will do: chamber 09’s card stays red at every width, and on a phone it stacks last, under the chambers in test.',
  },
  {
    first: /^Give me three takes on the test chamber usage chart/,
    calls: [
      {
        say: 'Reading how the site looks today.',
        name: 'read',
        args: { path: 'chambers.html' },
      },
      {
        say: 'Mocking up three takes.',
        name: 'create_artifact',
        args: { title: 'Test chamber usage: three takes', kind: 'html', content: USAGE_TAKES },
      },
    ],
    answer: [
      'Three takes on the test chamber usage chart, all on the same twelve months of tests: **Test chamber usage: three takes**.',
      '',
      '- **A, bars**: easy to compare months, busy on a phone.',
      '- **B, area with the incinerator line**: shows the trend and the limit at a glance. My pick.',
      '- **C, stat tiles**: the numbers first, the shape second.',
    ].join('\n'),
    replies: ['Go with A', 'Go with B', 'Go with C'],
    followUp:
      'Going with B. Building the area chart with the incinerator line into the billing page now.',
  },
  {
    first: /^Show me the tests per chamber/i,
    calls: [
      {
        say: 'Here are this week and last week.',
        name: 'create_artifact',
        args: { title: 'Tests per chamber', kind: 'html', content: INLINE_USAGE, inline: true },
      },
    ],
    answer:
      'Chamber 04 is the busiest at 19 tests. Chamber 09 fell from 16 to 2, since it’s closed until the cake is found.',
  },
  {
    first: /run the migration audit on staging/,
    answer: 'Started it on GLaDOS. Its report lands here when it’s done.',
    followUp: 'The index drop is the one to fix first. Want me to open a ticket for it?',
  },
];

export const sideChatReply = (first: string, results: number, owners: number) => {
  const chat = SIDE_CHATS.find((item) => item.first.test(first));

  if (!chat) return undefined;

  const followUpCalls = owners > 1 ? (chat.followUpCalls ?? []) : [];
  const next = [...(chat.calls ?? []), ...followUpCalls][results];

  if (next) return callTool(next.say, next.name, next.args);

  if (owners > 1) {
    return reply(chat.followUp ?? 'Noted. Anything else about this one?');
  }

  if (chat.replies && results === (chat.calls ?? []).length) {
    return callTool(chat.answer, 'ask', {
      waiting: false,
      options: chat.replies.map((label) => ({ label })),
    });
  }

  return reply(chat.answer);
};
