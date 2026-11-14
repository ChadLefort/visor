import { expect, test } from 'bun:test';

import { githubImageSources } from './image-sources';

const ID = '12345678-1234-1234-1234-123456789abc';
const ORIGINAL = `https://github.com/user-attachments/assets/${ID}`;
const SIGNED = `https://private-user-images.githubusercontent.com/123/456-${ID}.png?jwt=fixture`;
const OTHER = 'https://user-images.githubusercontent.com/123/456-other.png';

test('associates API-signed images by attachment UUID, not alt text or image order', () => {
  const images = githubImageSources(
    `![First](${ORIGINAL})\n\n![Same alt](${OTHER})`,
    `<img alt="Same alt" src="${OTHER}"><img alt="First" src="${SIGNED}">`,
  );

  expect([...images]).toEqual([
    [OTHER, OTHER],
    [ORIGINAL, SIGNED],
  ]);
});

test('uses explicit canonical sources, decodes HTML attributes and supports reference Markdown and HTML images', () => {
  const canonical = `${OTHER}?x=1&y=2`;
  const source = 'https://camo.githubusercontent.com/' + 'a'.repeat(40) + '/123abc?x=1&y=2';
  const body = `![Reference][shot]\n\n[shot]: ${ORIGINAL}\n\n<img SRC="${canonical.replace('&', '&amp;')}" alt="HTML">`;
  const html = `<img src="${SIGNED}"><img src="${source.replace('&', '&#38;')}" data-canonical-src="${canonical.replace('&', '&amp;')}">`;

  expect([...githubImageSources(body, html)]).toEqual([
    [ORIGINAL, SIGNED],
    [canonical, source],
  ]);
});

test('legacy repository attachment URLs and nested reference definitions keep their source identity', () => {
  const original = ORIGINAL.replace('/user-attachments/assets/', '/example/site/assets/123/');
  const body = `> ![Screenshot][shot]\n>\n> [shot]: ${original}\n\n[shot]: ${OTHER}`;

  expect(githubImageSources(body, `<img src="${SIGNED}">`).get(original)).toBe(SIGNED);
});

test('legacy CDN sources associate only with their exact path on the private CDN', () => {
  const source = 'https://user-images.githubusercontent.com/123/456-screen.png';
  const signed = 'https://private-user-images.githubusercontent.com/123/456-screen.png?jwt=fixture';

  expect(githubImageSources(`![](${source})`, `<img src="${signed}">`).get(source)).toBe(signed);
  expect(
    githubImageSources(`![](${source})`, `<img src="${signed.replace('/123/', '/999/')}">`).size,
  ).toBe(0);
});

test('fails closed for association mismatches, unsafe sources and ambiguous canonical mappings', () => {
  for (const html of [
    `<img alt="Same" src="${SIGNED.replace(ID, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')}">`,
    `<img src="${SIGNED}" data-canonical-src="${OTHER}">`,
    `<img src="${SIGNED}" data-canonical-src="">`,
    `<img src="${SIGNED}" data-canonical-src="${ORIGINAL}\n\nother">`,
    `<img src="https://evil.test/private.png" data-canonical-src="${ORIGINAL}">`,
    `<img src="http://127.0.0.1/private.png" data-canonical-src="${ORIGINAL}">`,
    `<img src="${SIGNED}" data-canonical-src="${ORIGINAL}"><img src="${OTHER}" data-canonical-src="${ORIGINAL}">`,
  ]) {
    expect(githubImageSources(`![Same](${ORIGINAL})`, html).size).toBe(0);
  }
});

test('links, code, script content and another body cannot authorize an image', () => {
  for (const body of [
    `[link](${ORIGINAL})`,
    `\`![code](${ORIGINAL})\``,
    `<script><img src="${ORIGINAL}"></script>`,
    'No attachment here.',
  ]) {
    expect(
      githubImageSources(body, `<img src="${SIGNED}" data-canonical-src="${ORIGINAL}">`).size,
    ).toBe(0);
  }

  expect(githubImageSources('x'.repeat(65_537), `<img src="${SIGNED}">`).size).toBe(0);
});
