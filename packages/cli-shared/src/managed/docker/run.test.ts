import { beforeEach, expect, it, mock, vi } from 'bun:test';

const mockedExeca = mock();

await mock.module('execa', () => ({ execa: mockedExeca }));
await mock.module('./context', () => ({ contextEnv: async () => ({}) }));

const { PortInUseError, runDocker } = await import('./run');

beforeEach(() => vi.resetAllMocks());

it('says what docker said when a command fails, with any credentials taken out', async () => {
  const token = `ghp_${'a1'.repeat(18)}`;

  mockedExeca.mockResolvedValue({
    exitCode: 1,
    all: `denied for //npm.pkg.github.com/:_authToken=registry-secret\nfetch failed with ${token}`,
  });

  await expect(runDocker(['pull', 'traefik'])).rejects.toThrow(
    [
      'docker pull failed. Check that Docker is running.',
      'denied for //npm.pkg.github.com/:_authToken=[redacted]',
      'fetch failed with [redacted]',
    ].join('\n'),
  );
});

it('names a port that something else holds', async () => {
  mockedExeca.mockResolvedValue({
    exitCode: 1,
    all: 'Bind for 127.0.0.1:80: port is already allocated',
  });

  await expect(runDocker(['start', 'proxy'])).rejects.toBeInstanceOf(PortInUseError);
});
