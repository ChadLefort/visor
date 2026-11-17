/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { renderComponent } from '@visor/testing/render.fixture';

import { InstanceMark, InstanceName } from './InstanceMark';

it('shows the badge and the short name, named for the instance it is on', () => {
  const { getByRole } = renderComponent(
    <InstanceMark name="Mac M3" color="#000000" icon="apple" shortName="Desk" />,
  );

  const mark = getByRole('img', { name: 'On Mac M3' });

  expect(mark.getAttribute('title')).toBe('Mac M3');
  expect(mark.textContent).toBe('Desk');
  expect(mark.querySelector('.instance-badge svg')).not.toBeNull();
});

it('makes a short name from the name when none is set, and takes the words around it', () => {
  const { getByRole } = renderComponent(
    <>
      <InstanceMark name="Mac M1" />
      <InstanceMark name="Cake" label="from Cake" />
    </>,
  );

  expect(getByRole('img', { name: 'On Mac M1' }).textContent).toBe('MM1');
  expect(getByRole('img', { name: 'from Cake' }).textContent).toBe('CCake');
});

it('shows the full name beside the badge where there is room', () => {
  const { container } = renderComponent(<InstanceName name="Mac M3" icon="apple" />);

  expect(container.textContent).toBe('Mac M3');
  expect(container.querySelector('.instance-badge')?.getAttribute('aria-hidden')).toBe('true');
});
