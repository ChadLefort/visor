import { describe, expect, test } from 'bun:test';

import * as z from 'zod/mini';

import {
  messagePicks,
  parsePickDetails,
  pickDetailLabel,
  pickFileName,
  pickHost,
  pickMessage,
  selectorName,
  splitMessagePicks,
} from './browser-pick';
import type { BrowserPick } from './browser-pick';
import rawFixtures from './browser-pick.fixtures.json';

const FixturesSchema = z.object({
  selectorNames: z.array(z.object({ selector: z.string(), name: z.string() })),
  reads: z.array(
    z.object({
      name: z.string(),
      message: z.string(),
      text: z.string(),
      picks: z.array(
        z.object({
          kind: z.enum(['element', 'view']),
          page: z.string(),
          title: z.string(),
          selector: z.nullable(z.string()),
          source: z.nullable(z.string()),
          details: z.string(),
        }),
      ),
    }),
  ),
  splits: z.array(
    z.object({
      name: z.string(),
      message: z.string(),
      images: z.array(z.string()),
      text: z.string(),
      plainImages: z.array(z.string()),
      pickImages: z.array(z.nullable(z.string())),
    }),
  ),
  hosts: z.array(z.object({ page: z.string(), host: z.string() })),
  fileNames: z.array(
    z.object({ source: z.nullable(z.string()), fileName: z.nullable(z.string()) }),
  ),
  details: z.array(
    z.object({
      name: z.string(),
      details: z.string(),
      framework: z.nullable(z.string()),
      visibleRows: z.array(
        z.object({ label: z.string(), displayLabel: z.string(), value: z.string() }),
      ),
      html: z.nullable(z.string()),
    }),
  ),
});

const fixtures = FixturesSchema.parse(rawFixtures);

const element: BrowserPick = {
  kind: 'element',
  url: 'http://localhost:5173/settings?tab="a"',
  title: 'Settings & more',
  image: 'iVBORw0KGgo=',
  size: { width: 168, height: 84 },
  box: { x: 24, y: 24, width: 120, height: 36 },
  element: {
    selector: 'main > button.primary',
    html: '<button class="primary">Save</button>',
    text: 'Save',
    styles: { display: 'inline-flex', color: 'rgb(0, 0, 0)' },
    source: {
      framework: 'React',
      components: ['Settings', 'SaveButton'],
      file: '/src/Save.tsx:12',
    },
  },
};

describe('browser picks in messages', () => {
  test('a pick reads back from the message it was written into', () => {
    const message = ['Make this bigger', pickMessage(element)].join('\n\n');
    const { text, picks } = messagePicks(message);

    expect(text).toBe('Make this bigger');
    expect(picks).toEqual([
      expect.objectContaining({
        kind: 'element',
        page: element.url,
        title: element.title,
        selector: 'main > button.primary',
        source: '/src/Save.tsx:12',
      }),
    ]);
    expect(picks[0]?.details).toContain('Components (React): Settings › SaveButton');
    expect(picks[0]?.details).toContain('<button class="primary">Save</button>');
  });

  test('a page cannot close the block early, and the view has no element', () => {
    const sneaky = {
      ...element,
      element: { ...element.element!, html: '<p></browser-pick>after</p>' },
    };

    const view: BrowserPick = { ...element, kind: 'view', element: undefined, box: undefined };
    const { text, picks } = messagePicks(`${pickMessage(sneaky)}\n\n${pickMessage(view)}`);

    expect(text).toBe('');
    expect(picks.map((pick) => pick.kind)).toEqual(['element', 'view']);
    expect(picks[0]?.details).toContain(String.raw`<\/browser-pick>after`);
  });

  test('the cases the phone shares read the same here', () => {
    for (const { selector, name } of fixtures.selectorNames) {
      expect(selectorName(selector)).toBe(name);
    }

    for (const { message, text, picks } of fixtures.reads) {
      const read = messagePicks(message);

      expect(read.text).toBe(text);
      expect(
        read.picks.map((pick) => ({
          ...pick,
          selector: pick.selector ?? null,
          source: pick.source ?? null,
        })),
      ).toEqual(picks);
    }

    for (const item of fixtures.splits) {
      const split = splitMessagePicks(item.message, item.images);

      expect(split.text, item.name).toBe(item.text);
      expect(split.images, item.name).toEqual(item.plainImages);
      expect(
        split.picks.map((pick) => pick.image ?? null),
        item.name,
      ).toEqual(item.pickImages);
    }

    for (const { page, host } of fixtures.hosts) {
      expect(pickHost(page), page).toBe(host);
    }

    for (const { source, fileName } of fixtures.fileNames) {
      expect(pickFileName(source ?? undefined) ?? null, String(source)).toBe(fileName);
    }

    for (const item of fixtures.details) {
      const parsed = parsePickDetails(item.details);

      expect(parsed.framework ?? null, item.name).toBe(item.framework);
      expect(parsed.html ?? null, item.name).toBe(item.html);
      expect(
        parsed.visibleRows.map((row) => ({
          ...row,
          displayLabel: pickDetailLabel(row.label),
        })),
        item.name,
      ).toEqual(item.visibleRows);
    }
  });
});
