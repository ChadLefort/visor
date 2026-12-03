import { afterEach, expect, test } from 'bun:test';

import { copilotProblem, copilotStatus, noteCopilotStatus } from './status';

afterEach(() => copilotStatus.setState({ folders: {} }));

test('keeps each directory’s server status and only reports an error as a problem', () => {
  noteCopilotStatus('/one', { kind: 'Error', message: 'Sign in' });
  noteCopilotStatus('/two', { kind: 'Normal', message: 'Ready' });

  expect(copilotProblem(copilotStatus.getState().folders['/one'])).toBe('Copilot: Sign in');
  expect(copilotProblem(copilotStatus.getState().folders['/two'])).toBeUndefined();
  noteCopilotStatus('/one', { kind: 'Normal' });
  expect(copilotProblem(copilotStatus.getState().folders['/one'])).toBeUndefined();
});
