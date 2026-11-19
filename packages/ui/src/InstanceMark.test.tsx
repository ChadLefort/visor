/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { renderComponent } from '@visor/testing/render.fixture';

import { InstanceMark, InstanceName } from './InstanceMark';

it('shows the badge alone, named for the instance it is on, its full name the tooltip', () => {
  const { getByRole } = renderComponent(
    <InstanceMark name="Mac M3" color="#000000" icon="apple" />,
  );

  const mark = getByRole('img', { name: 'On Mac M3' });

  expect(mark.getAttribute('title')).toBe('Mac M3');
  expect(mark.textContent).toBe('');
  expect(mark.querySelector('.instance-badge svg')).not.toBeNull();
});

it('takes the words around it for what a screen reader hears', () => {
  const { getByRole } = renderComponent(<InstanceMark name="Cake" label="from Cake" />);

  expect(getByRole('img', { name: 'from Cake' }).textContent).toBe('C');
});

it('shows the full name beside the badge where there is room', () => {
  const { container } = renderComponent(<InstanceName name="Mac M3" icon="apple" />);

  expect(container.textContent).toBe('Mac M3');
  expect(container.querySelector('.instance-badge')?.getAttribute('aria-hidden')).toBe('true');
});
