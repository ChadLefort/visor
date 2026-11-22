/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { renderComponent } from '@visor/testing/render.fixture';

import { InstanceMark, InstanceName } from './InstanceMark';

it('shows the badge alone, named for the instance it is on, its full name the tooltip', () => {
  const { getByRole } = renderComponent(
    <InstanceMark name="Lab Mac" color="#000000" icon="apple" />,
  );

  const mark = getByRole('img', { name: 'On Lab Mac' });

  expect(mark.getAttribute('title')).toBe('Lab Mac');
  expect(mark.textContent).toBe('');
  expect(mark.querySelector('.instance-badge svg')).not.toBeNull();
});

it('takes the words around it for what a screen reader hears', () => {
  const { getByRole } = renderComponent(<InstanceMark name="Studio" label="from Studio" />);

  expect(getByRole('img', { name: 'from Studio' }).textContent).toBe('S');
});

it('shows the full name beside the badge where there is room', () => {
  const { container } = renderComponent(<InstanceName name="Lab Mac" icon="apple" />);

  expect(container.textContent).toBe('Lab Mac');
  expect(container.querySelector('.instance-badge')?.getAttribute('aria-hidden')).toBe('true');
});
