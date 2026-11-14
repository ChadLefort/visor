import { expect } from 'bun:test';

export type CommandResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

type AsyncCommandMock = {
  mockResolvedValue: (result: CommandResult) => unknown;
};

export const mockCommandResult = (mock: AsyncCommandMock, result: CommandResult) => {
  mock.mockResolvedValue(result);
};

export const expectOkResult = <T>(
  result: { ok: true; data: T } | { ok: false; error: string },
): T => {
  expect(result.ok).toBe(true);

  if (!result.ok) throw new Error(result.error);

  return result.data;
};
