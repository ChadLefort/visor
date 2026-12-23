import { expect, it } from 'bun:test';

import { COMPACT_HEIGHT, COMPACT_WIDTH, layoutFor } from '@visor/cli-shared/app/layout';
import { homeSection, rootView, sectionFor, sharedSections } from '@visor/cli-shared/app/sections';
import { sharedViews } from '@visor/cli-shared/app/views';

it('turns the rail into a status line once the terminal is narrower or shorter than the breakpoint', () => {
  expect(layoutFor(COMPACT_WIDTH, COMPACT_HEIGHT)).toBe('rail');
  expect(layoutFor(120, 36)).toBe('rail');
  expect(layoutFor(90, 30)).toBe('rail');
  expect(layoutFor(COMPACT_WIDTH - 1, 36)).toBe('statusline');
  expect(layoutFor(120, COMPACT_HEIGHT - 1)).toBe('statusline');
  expect(layoutFor(60, 24)).toBe('statusline');
});

it('opens a view in the section that holds it, and anything else on Home', () => {
  const sections = [homeSection, ...Object.values(sharedSections)];

  expect(
    sectionFor(sections, sharedViews, {
      name: 'github-pr-detail',
      repo: 'example/app',
      prNumber: 1,
    }).id,
  ).toBe('github');
  expect(sectionFor(sections, sharedViews, { name: 'worktrees', at: '/w/box' }).id).toBe(
    'worktrees',
  );
  expect(sectionFor(sections, sharedViews, { name: 'tools' }).id).toBe('tools');
  expect(sectionFor(sections, sharedViews, { name: 'section-menu', section: 'tools' }).id).toBe(
    'tools',
  );
  expect(
    sectionFor(sections, {}, { name: 'github-pr-detail', repo: 'example/app', prNumber: 1 }).id,
  ).toBe('home');
  expect(rootView({ ...homeSection, id: 'start', view: undefined })).toEqual({
    name: 'section-menu',
    section: 'start',
  });
  expect(rootView(sharedSections.worktrees)).toEqual({ name: 'worktrees' });
});
