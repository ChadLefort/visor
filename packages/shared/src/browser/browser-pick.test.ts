import { describe, expect, test } from 'bun:test';

import { messagePicks, pickMessage } from './browser-pick';
import type { BrowserPick } from './browser-pick';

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
});
