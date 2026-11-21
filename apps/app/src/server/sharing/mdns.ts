import { capture } from '@/server/processes/capture';
import { searchPath } from '@/server/setup/search-path';

/** Runs a short-lived command and gives back what it printed, stopping it after `timeoutMs`. */
export type Run = (command: string[], timeoutMs: number) => Promise<string>;

const runForOutput: Run = async (command, timeoutMs) =>
  (
    await capture(command, {
      env: { PATH: `/usr/bin:/bin:${searchPath()}`, LC_ALL: 'C' },
      timeout: timeoutMs,
      maxBuffer: 65_536,
    })
  ).stdout;

export type MdnsTools = { platform: string; run: Run; which: (name: string) => string | undefined };

export const systemTools = (): MdnsTools => ({
  platform: process.platform,
  run: runForOutput,
  which: (name) => Bun.which(name, { PATH: searchPath() }) ?? undefined,
});

const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;

// dns-sd -G prints one row per answer, like "12:00:00.456  Add  40000002  6  visor-m3.local.  10.0.1.20  120".
const dnsSdAddresses = (output: string, hostname: string) =>
  output.split('\n').flatMap((line) => {
    const fields = line.trim().split(/\s+/);
    const at = fields.indexOf(`${hostname}.`);
    const address = at === -1 ? undefined : fields[at + 1];

    return fields[1] === 'Add' && address && IPV4.test(address) && address !== '0.0.0.0'
      ? [address]
      : [];
  });

// avahi-resolve prints "visor-m3.local	10.0.1.20".
const avahiAddresses = (output: string, hostname: string) =>
  output.split('\n').flatMap((line) => {
    const [name, address] = line.trim().split(/\s+/);

    return name === hostname && address && IPV4.test(address) ? [address] : [];
  });

/** The IPv4 addresses answering for a `.local` name on this network right now, asked briefly. */
export const resolveName = async (hostname: string, tools: MdnsTools) => {
  if (tools.platform === 'darwin')
    return dnsSdAddresses(
      await tools.run(['/usr/bin/dns-sd', '-G', 'v4', hostname], 1500),
      hostname,
    );

  const avahi = tools.which('avahi-resolve');

  return avahi
    ? avahiAddresses(await tools.run([avahi, '-4', '-n', hostname], 2000), hostname)
    : [];
};

/** How this machine can advertise its name: Bonjour on macOS, Avahi on Linux when it's there. */
export const publishing = (tools: MdnsTools) => {
  if (tools.platform === 'darwin') return 'bonjour' as const;

  return tools.platform === 'linux' && tools.which('avahi-publish')
    ? ('avahi' as const)
    : ('none' as const);
};
