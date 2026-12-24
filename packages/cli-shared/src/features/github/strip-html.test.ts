import { describe, expect, it } from 'bun:test';

import { stripHtml } from '@visor/cli-shared/features/github/strip-html';
import { quickly } from '@visor/shared/time/quickly.fixture';

describe('stripHtml', () => {
  it('returns empty string unchanged', () => {
    expect(stripHtml('')).toBe('');
  });

  it('leaves plain text alone', () => {
    expect(stripHtml('just some prose')).toBe('just some prose');
  });

  it('strips a simple block tag', () => {
    expect(stripHtml('<details><summary>Log</summary>content</details>')).toBe('Logcontent');
  });

  it('strips inline tags like <br> and <img>', () => {
    expect(stripHtml('line one<br>line two<img src="x" alt="y">')).toBe('line oneline two');
  });

  it('strips self-closing and attributed tags', () => {
    expect(stripHtml('<a href="https://example.com" title="x">link</a>')).toBe('link');
  });

  it('does not strip comparison operators that are not HTML', () => {
    expect(stripHtml('if a < b and b > c, then a < c')).toBe('if a < b and b > c, then a < c');
  });

  it('does not strip `<3` heart shorthand', () => {
    expect(stripHtml('i <3 open source')).toBe('i <3 open source');
  });

  it('preserves HTML inside fenced code blocks', () => {
    const input = [
      'before',
      '```html',
      '<div class="x">stays</div>',
      '```',
      'after <b>gone</b>',
    ].join('\n');

    const expected = ['before', '```html', '<div class="x">stays</div>', '```', 'after gone'].join(
      '\n',
    );

    expect(stripHtml(input)).toBe(expected);
  });

  it('preserves HTML inside inline code spans', () => {
    expect(stripHtml('use `<div>` for blocks and <span>strip</span> inline')).toBe(
      'use `<div>` for blocks and strip inline',
    );
  });

  it('collapses runs of blank lines left by stripped block tags', () => {
    const input = 'para 1\n<details>\n\n</details>\n\n\n\npara 2';

    expect(stripHtml(input)).toBe('para 1\n\npara 2');
  });

  it('strips HTML comments including sticky bot metadata', () => {
    const input = '<!-- Sticky Pull Request Commentjira_issue_keys -->\nreal content';

    expect(stripHtml(input)).toBe('\nreal content');
  });

  it('strips multi-line HTML comments', () => {
    const input = 'before\n<!--\nline1\nline2\n-->\nafter';

    expect(stripHtml(input)).toBe('before\n\nafter');
  });

  it.each(['<a', '<!--'])('leaves %s that never closes as text, however often it comes', (open) => {
    const input = open.repeat(120_000 / open.length);

    expect(quickly(() => stripHtml(`<b>bold</b> <!-- gone -->${input}`))).toBe(`bold ${input}`);
  });

  it('preserves HTML comments inside fenced code blocks', () => {
    const input = ['```html', '<!-- keep me -->', '```', '<!-- strip me -->'].join('\n');
    const expected = ['```html', '<!-- keep me -->', '```', ''].join('\n');

    expect(stripHtml(input)).toBe(expected);
  });
});
