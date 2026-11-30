/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { render } from '@testing-library/react';

import { ProjectIcon } from './ProjectIcon';

it("asks for a project's favicon only when the dashboard says it has one", () => {
  const project = { path: '/repos/site', name: 'Site', icon: 'auto' } as const;
  const { container, rerender } = render(<ProjectIcon project={project} />);

  expect(container.querySelector('img')).toBeNull();

  rerender(<ProjectIcon project={{ ...project, iconVersion: 'abc' }} />);

  const src = new URL(container.querySelector('img')?.getAttribute('src') ?? '', 'http://visor');

  expect(src.pathname).toBe('/api/projects/icon');
  expect(src.searchParams.get('project')).toBe('/repos/site');
  expect(src.searchParams.get('v')).toBe('abc');
});
