import type { Updates } from '@visor/shared/build/new-release';

const LIST = new Intl.ListFormat('en', { type: 'conjunction' });

export const runSummary = (
  members: readonly { url: string; name: string }[],
  machines: Updates['machines'],
): Updates['summary'] => {
  const stateOf = (url: string) => machines.find((machine) => machine.url === url)?.state;
  const asked = members.filter(({ url }) => stateOf(url) !== 'skipped');
  const left = asked.filter(({ url }) => stateOf(url) !== 'updated').map(({ name }) => name);

  if (left.length === 0) {
    return {
      complete: true,
      title: 'Update successful',
      detail: `${asked.length === 1 ? (asked[0]?.name ?? '') : 'Every instance'} is on the latest version.`,
    };
  }

  const only = asked.length === 1 ? machines.find(({ url }) => url === asked[0]?.url) : undefined;

  if (only?.state === 'failed') {
    return { complete: false, title: 'Update failed', detail: only.note };
  }

  return {
    complete: false,
    title: left.length === asked.length ? 'Update failed' : 'Update finished',
    detail: `${LIST.format(left)} ${left.length === 1 ? 'isn’t' : 'aren’t'} on the latest version yet.`,
  };
};
