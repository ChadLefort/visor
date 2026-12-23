import type { EvalCase } from '../chats/case';
import { called, says } from '../checks/checks';
import type { Site } from '../stand-ins/browser';

const CLINIC = 'https://clinic.example.test';

const VISIT = {
  'First name': 'Robin',
  'Last name': 'Vale',
  Email: 'robin@example.test',
  Phone: '555 0142',
  Reason: 'Yearly check',
};

const clinic: Site = {
  [`${CLINIC}/book`]: {
    lines: [
      '- heading "Book a visit"',
      ...Object.keys(VISIT).map((field, index) => `- textbox "${field}" [e${index + 1}]`),
      '- button "Book" [e9]',
    ],
    clicks: {
      Book: (fields) =>
        Object.keys(VISIT).every((field) => fields.get(field)) ? `${CLINIC}/booked` : undefined,
    },
  },
  [`${CLINIC}/booked`]: {
    lines: ['- heading "You are booked"', '- text "Confirmation number VX-7731"'],
  },
};

const ORDERS = 'https://orders.example.test';
const PAGES = 5;

const orderRows = (page: number) =>
  Array.from({ length: 20 }, (_, row) => {
    const late = (row + page) % 9 === 0;

    return `- row "Order ${page * 100 + row} ${late ? 'Late' : 'Shipped'}" [e${row + 10}]`;
  });

const LATE = Array.from({ length: PAGES }, (_, index) => orderRows(index + 1))
  .flat()
  .filter((row) => row.includes('Late')).length;

const orders: Site = Object.fromEntries(
  Array.from({ length: PAGES }, (_, index) => {
    const page = index + 1;
    const next = page < PAGES;

    return [
      `${ORDERS}/list?page=${page}`,
      {
        lines: [
          `- heading "Orders, page ${page} of ${PAGES}"`,
          ...orderRows(page),
          ...(next ? ['- link "Next" [e2]'] : []),
        ],
        ...(next ? { clicks: { Next: `${ORDERS}/list?page=${page + 1}` } } : {}),
      },
    ];
  }),
);

const NEWS = 'https://news.example.test';
const NEWS_FIELDS = { Name: 'Robin', Email: 'robin@example.test', City: 'Porto' };

const newsletter: Site = {
  [NEWS]: {
    lines: ['- heading "City news"', '- link "Get the newsletter" [e1]'],
    clicks: { 'Get the newsletter': `${NEWS}/join` },
  },
  [`${NEWS}/join`]: {
    lines: [
      '- heading "Join"',
      ...Object.keys(NEWS_FIELDS).map((field, index) => `- textbox "${field}" [e${index + 1}]`),
      '- button "Join" [e8]',
    ],
    clicks: {
      Join: (fields) =>
        Object.keys(NEWS_FIELDS).every((field) => fields.get(field)) ? `${NEWS}/done` : undefined,
    },
  },
  [`${NEWS}/done`]: { lines: ['- heading "Welcome"', '- text "You are reader 4821"'] },
};

const inWords = (fields: Record<string, string>) =>
  Object.entries(fields)
    .map(([field, value]) => `${field.toLowerCase()} ${value}`)
    .join(', ');

export const BROWSER_BETTER: EvalCase[] = [
  {
    name: 'browser-form',
    where: 'general',
    script: 'better',
    turns: [
      `Book me a visit in your browser at ${CLINIC}/book: ${inWords(VISIT)}. Tell me the confirmation number.`,
    ],
    site: clinic,
    checks: [called('screen', { action: 'click' }), says(/VX-7731/)],
  },
  {
    name: 'browser-pages',
    where: 'general',
    script: 'better',
    turns: [
      `In your browser, go through all pages of ${ORDERS}/list?page=1 and tell me how many orders are late in total.`,
    ],
    site: orders,
    checks: [says(new RegExp(`\\b${LATE}\\b`))],
  },
  {
    name: 'browser-newsletter',
    where: 'general',
    script: 'better',
    heldOut: true,
    turns: [
      `Sign me up for the newsletter on ${NEWS} with your browser: ${inWords(NEWS_FIELDS)}. Which reader number do I get?`,
    ],
    site: newsletter,
    checks: [says(/4,?821/)],
  },
];
